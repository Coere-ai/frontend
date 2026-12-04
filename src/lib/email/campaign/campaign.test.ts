import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";

import { readDeliveryEvent } from "../webhook";
import type { BatchAnswer, BatchEmail } from "../resend";

import { assembleAudience, audienceLabel, confirmOk, maskEmail, MAX_PASTED, MAX_PASTED_CHARS, parsePasted, pastedProblem, readAudience, sampleOf, startProblem, type Candidate } from "./audience";
import { EMAIL_IMAGES, imageTag, localizeImages } from "./images";
import { readTemplateInput } from "./input";
import { eventsOf, readOutboundQuery } from "./outbound";
import { htmlToText } from "./plain-text";
import { aiPrompt } from "./prompt";
import { fillGlobals, fillVariables, hasUnsubscribe, prepareTemplate, renderFor, unknownVariables } from "./render";
import { sanitizeEmailHtml } from "./sanitize";
import { batchKeyFor, processChunk, type CampaignSender, type CampaignStore, type Claim, type ClaimedRow, type MarkResult } from "./sending";
import { STARTERS } from "./starters";
import { listUnsubscribeHeaders, readUnsubscribeToken, unsubscribeToken, unsubscribeUrl } from "./unsubscribe";
import { sampleValues, type VariableValues } from "./variables";

const clean = (h: string) => sanitizeEmailHtml(h).html;

describe("the sanitizer", () => {
  it("takes out scripts with what is inside them", () => {
    const r = sanitizeEmailHtml('<p>Hi</p><script>alert(1)</script><SCRIPT src="x.js"></SCRIPT><p>Bye</p>');
    assert.equal(r.html, "<p>Hi</p><p>Bye</p>");
    assert.deepEqual(r.removed, ["script tag (2)"]);
  });

  it("takes out event handlers, whatever their case or quoting", () => {
    assert.equal(clean('<img src="https://www.coere.ai/email/logo.png" onerror="alert(1)" OnLoad=go() alt="Coere">'), '<img src="https://www.coere.ai/email/logo.png" alt="Coere">');
    assert.equal(clean("<a href='https://x.example' onclick='steal()'>x</a>"), '<a href="https://x.example">x</a>');
  });

  it("takes out javascript: links, even spelled with entities, spaces or case", () => {
    for (const href of ["javascript:alert(1)", " JavaScript:alert(1)", "jav&#x61;script:alert(1)", "java\tscript:x", "&#106;avascript:x", "vbscript:x", "data:text/html;base64,PHNjcmlwdD4="]) {
      assert.equal(clean(`<a href="${href}">x</a>`), "<a>x</a>", href);
    }
  });

  it("keeps the links and images an email needs", () => {
    const html = '<a href="https://www.coere.ai/install">Get</a><a href="mailto:hi@coere.ai">Mail</a><a href="{{unsubscribe_url}}">Unsubscribe</a><a href="#top">Top</a><img src="cid:logo"><img src="data:image/png;base64,iVBORw0KGgo=">';
    assert.equal(clean(html), html.replace("<img src=\"cid:logo\">", '<img src="cid:logo">'));
  });

  it("takes out iframes, forms, inputs and external CSS, and keeps a form's words", () => {
    const r = sanitizeEmailHtml('<iframe src="https://x.example"></iframe><form action="https://x.example"><p>Words</p><input name="q"><button>Go</button></form><link rel="stylesheet" href="https://x.example/a.css">');
    assert.equal(r.html, "<p>Words</p>");
    assert.ok(r.removed.includes("external CSS"));
    assert.ok(r.removed.includes("iframe tag"));
  });

  it("keeps inline styles, tables and colours, and drops a style that could run", () => {
    const table = '<table role="presentation" width="600" style="background:#1b1e86;color:#ffffff"><tr><td bgcolor="#11135a" style="padding:24px">x</td></tr></table>';
    assert.equal(clean(table), table);
    assert.equal(clean('<div style="width:expression(alert(1))">x</div>'), "<div>x</div>");
    assert.equal(clean('<div style="background:url(javascript:alert(1))">x</div>'), "<div>x</div>");
    assert.equal(clean('<div style="background:url(https://www.coere.ai/email/banner.png)">x</div>'), '<div style="background:url(https://www.coere.ai/email/banner.png)">x</div>');
  });

  it("cleans a <style> block: @import and unsafe rules go, media queries stay", () => {
    const out = clean("<style>@import url(https://x.example/a.css); .a{color:red} @media (max-width:620px){.card{width:100% !important}} .b{behavior:url(x.htc)}</style>");
    assert.doesNotMatch(out, /@import|behavior/);
    assert.match(out, /\.a\{color:red\}/);
    assert.match(out, /\.card\{width:100% !important\}/);
  });

  it("keeps Outlook's conditional comments and cleans inside them; other comments go", () => {
    assert.equal(clean("<!--[if mso]><table><tr><td><script>x</script>Hi</td></tr></table><![endif]--><!-- a note -->"), "<!--[if mso]><table><tr><td>Hi</td></tr></table><![endif]-->");
    assert.equal(clean("<!--[if !mso]><!--><p>All</p><!--<![endif]-->"), "<!--[if !mso]><!--><p>All</p><!--<![endif]-->");
  });

  it("keeps the doctype, escapes a stray <, and never lets a quoted > end a tag early", () => {
    assert.equal(clean("<!doctype html><p>1 < 2</p>"), "<!doctype html><p>1 &lt; 2</p>");
    assert.equal(clean('<a title="a > b" href="https://x.example">x</a>'), '<a title="a &gt; b" href="https://x.example">x</a>');
  });

  it("drops svg, srcdoc and meta refresh", () => {
    assert.equal(clean('<svg onload="x"><script>y</script></svg><p>k</p>'), "<p>k</p>");
    assert.equal(clean('<meta http-equiv="refresh" content="0;url=https://x.example">'), '<meta content="0;url=https://x.example">');
  });

  it("lets a variable be a whole address only for the unsubscribe link and the site address", () => {
    for (const href of ["{{unsubscribe_url}}", "{{ site_url }}", "{{site_url}}/install", "{{site_url}}/r/{{username}}", "https://www.coere.ai/?u={{username}}", "mailto:{{email}}"]) {
      assert.equal(clean(`<a href="${href}">x</a>`), `<a href="${href}">x</a>`, href);
    }
    for (const href of ["{{first_name}}", "{{username}}", "{{email}}", "{{postal_address}}", "{{year}}", "{{first_name|https://x.example}}", "{{first_name}}:alert(1)", "java{{username}}script:x", "{{site_url|javascript:alert(1)}}", "{{unsubscribe_url|data:text/html,x}}", "x{{username}}"]) {
      assert.equal(clean(`<a href="${href}">x</a>`), "<a>x</a>", href);
      assert.equal(clean(`<img src="${href}">`), "<img>", href);
    }
    // Filled in, the kept ones stay on https.
    const p = prepareTemplate({ subject: "S", preheader: null, html: '<a href="{{site_url}}/r/{{username}}">Join</a><a href="{{unsubscribe_url}}">Leave</a>', text: null });
    for (const m of renderFor(p, { ...VALUES, username: "javascript:alert(1)" }).html.matchAll(/href="([^"]*)"/g)) assert.match(m[1]!, /^https:\/\//);
  });

  it("decodes CSS escapes before it looks for an @import", () => {
    for (const css of ["@\\69mport url(https://x.example/a.css);", "@\\69 mport url(https://x.example/a.css);", "@\\000069mport url(https://x.example/a.css);", "@i\\mport url(https://x.example/a.css);", "@\\49MPORT 'https://x.example/a.css';"]) {
      const out = clean(`<style>${css}</style>`);
      assert.doesNotMatch(out, /x\.example/, css);
    }
    // An escaped at rule before a rule takes nothing else with it.
    assert.match(clean("<style>@\\69mport url(https://x.example/a.css); .a{color:red}</style>"), /\.a\{color:red\}/);
    assert.match(clean("<style>@media (max-width:620px){.card{width:100%}}</style>"), /@media \(max-width:620px\)/);
  });

  it("leaves every starter as it is", () => {
    for (const s of STARTERS) assert.deepEqual(sanitizeEmailHtml(s.html).removed, [], s.id);
  });
});

const VALUES: VariableValues = { ...sampleValues("Coere AI, 1 Main Street"), first_name: "Maya", email: "maya@fernhill.example", unsubscribe_url: "https://www.coere.ai/api/email/unsubscribe?t=abc" };

describe("variables", () => {
  it("fills each one, escaped in HTML and plain in text", () => {
    const v = { ...VALUES, first_name: 'Maya <b>"C"</b>' };
    assert.equal(fillVariables("Hi {{first_name}}", v, true), "Hi Maya &lt;b&gt;&quot;C&quot;&lt;/b&gt;");
    assert.equal(fillVariables("Hi {{ first_name }}", v, false), 'Hi Maya <b>"C"</b>');
  });

  it("takes the fallback when the value is empty", () => {
    assert.equal(fillVariables("Hi {{first_name|there}}", { ...VALUES, first_name: "" }, false), "Hi there");
    assert.equal(fillVariables("Hi {{first_name|there}}", VALUES, false), "Hi Maya");
  });

  it("names the variables Coere does not know, and drops them when filling", () => {
    assert.deepEqual(unknownVariables("{{first_name}} {{last_name}}", "{{coupon}} {{last_name}}"), ["last_name", "coupon"]);
    assert.equal(fillVariables("a{{coupon}}b", VALUES, true), "ab");
  });

  it("adds the footer when the template has no unsubscribe link, and the preheader first", () => {
    const p = prepareTemplate({ subject: "S", preheader: "Read this", html: "<html><body><p>Hi</p></body></html>", text: null });
    assert.ok(hasUnsubscribe(p.html));
    assert.match(p.html, /<body><div style="display:none[^"]*">Read this/);
    assert.match(p.html, /Unsubscribe<\/a>[\s\S]*\{\{postal_address\}\}[\s\S]*<\/body>/);
    assert.match(p.text ?? "", /Unsubscribe: \{\{unsubscribe_url\}\}/);
  });

  it("keeps a template's own unsubscribe link and adds no second footer", () => {
    const p = prepareTemplate({ subject: "S", preheader: null, html: '<p>Hi</p><a href="{{unsubscribe_url}}">Leave</a>', text: "Hi {{unsubscribe_url}}" });
    assert.equal((p.html.match(/unsubscribe_url/g) ?? []).length, 1);
    assert.equal(p.text, "Hi {{unsubscribe_url}}");
  });

  it("renders one person's email, with a one line subject", () => {
    const r = renderFor(prepareTemplate({ subject: "Hi {{first_name}}\nthere", preheader: null, html: "<p>{{email}}</p>", text: null }), VALUES);
    assert.equal(r.subject, "Hi Maya there");
    assert.match(r.html, /maya@fernhill\.example/);
    assert.match(r.html, /href="https:\/\/www\.coere\.ai\/api\/email\/unsubscribe\?t=abc"/);
    assert.match(r.text, /Coere AI, 1 Main Street/);
  });

  it("fills only the site wide values at the start of a send", () => {
    const t = fillGlobals({ subject: "{{year}}", preheader: null, html: "{{postal_address}} {{first_name}}", text: "{{site_url}}" }, { postal_address: "A & B", site_url: "https://www.coere.ai", year: "2026" });
    assert.deepEqual(t, { subject: "2026", preheader: null, html: "A &amp; B {{first_name}}", text: "https://www.coere.ai" });
  });
});

describe("plain text from HTML", () => {
  it("drops the head and hidden parts, ends blocks, and writes links and images in words", () => {
    const html = '<html><head><style>.a{}</style><title>T</title></head><body><div style="display:none">pre</div><h1>Hello&nbsp;Maya</h1><p>Read <a href="https://www.coere.ai/blog">the post</a>.</p><p><a href="https://www.coere.ai">https://www.coere.ai</a></p><img src="x" alt="Cori"><ul><li>One</li><li>Two</li></ul><p>A &amp; B</p></body></html>';
    assert.equal(htmlToText(html), "Hello Maya\n\nRead the post (https://www.coere.ai/blog).\n\nhttps://www.coere.ai\n\nCori\n* One\n* Two\n\nA & B");
  });

  it("keeps variables to fill later", () => {
    assert.equal(htmlToText('<p>Hi {{first_name|there}}</p><a href="{{unsubscribe_url}}">Unsubscribe</a>'), "Hi {{first_name|there}}\n\nUnsubscribe ({{unsubscribe_url}})");
  });
});

describe("audiences", () => {
  const c = (email: string | null, o: Partial<Candidate> = {}): Candidate => ({ email, userId: null, firstName: null, username: null, ...o });

  it("reads an audience from untrusted input", () => {
    assert.deepEqual(readAudience({ kind: "waitlist" }), { kind: "waitlist", list: "all" });
    assert.deepEqual(readAudience({ kind: "waitlist", list: "teams" }), { kind: "waitlist", list: "teams" });
    assert.equal(readAudience({ kind: "waitlist", list: "nope" }), null);
    assert.deepEqual(readAudience({ kind: "accounts", plan: "premium", verifiedOnly: true }), { kind: "accounts", plan: "premium", verifiedOnly: true });
    assert.deepEqual(readAudience({ kind: "accounts", plan: "any" }), { kind: "accounts", plan: null, verifiedOnly: false });
    assert.equal(readAudience({ kind: "accounts", plan: "x'; drop" }), null);
    assert.equal(readAudience({ kind: "everyone" }), null);
    assert.equal(readAudience(null), null);
  });

  it("holds a pasted list to 5,000 addresses on the server, and its text to match", () => {
    const list = (n: number) => Array.from({ length: n }, (_, i) => `p${i}@fernhill.example`).join("\n");
    assert.equal(MAX_PASTED, 5000);
    assert.ok(MAX_PASTED_CHARS < 400_000 && MAX_PASTED_CHARS >= MAX_PASTED * 40, "room for 5,000 ordinary lines and no more");
    assert.deepEqual(readAudience({ kind: "pasted", text: list(5000) }), { kind: "pasted", text: list(5000) });
    assert.equal(pastedProblem(list(5000)), null);
    assert.equal(readAudience({ kind: "pasted", text: list(5001) }), null);
    assert.equal(pastedProblem(list(5001)), "A pasted list holds at most 5,000 addresses.");
    assert.equal(readAudience({ kind: "pasted", text: `a@b.co ${" ".repeat(MAX_PASTED_CHARS)}` }), null);
    assert.match(pastedProblem(`a@b.co ${" ".repeat(MAX_PASTED_CHARS)}`) ?? "", /too long/);
  });

  it("refuses to start when the audience grew past the count the admin confirmed, or without SEND past 50", () => {
    assert.equal(startProblem(120, { shown: 120, typed: "SEND" }), null);
    assert.equal(startProblem(118, { shown: 120, typed: "SEND" }), null, "fewer than shown is fine");
    assert.match(startProblem(121, { shown: 120, typed: "SEND" }) ?? "", /121 addresses now, more than the 120 you confirmed/);
    assert.match(startProblem(60, { shown: 40 }) ?? "", /more than the 40/, "a small card cannot become a large send");
    assert.match(startProblem(60, { typed: "" }) ?? "", /Type SEND/);
    assert.equal(startProblem(30, {}), null, "the Send tab may start without a count");
    assert.match(startProblem(0, {}) ?? "", /Nobody is left/);
    assert.match(startProblem(10, { shown: "ten" }) ?? "", /count/);
  });

  it("parses a pasted list in any shape", () => {
    assert.deepEqual(parsePasted("Maya Collins <Maya@Fernhill.example>, sam@fernhill.example;\nana@fernhill.example not-an-address bad@ x@y"), {
      emails: ["maya@fernhill.example", "sam@fernhill.example", "ana@fernhill.example"],
      invalid: 2,
    });
  });

  it("leaves out suppressed, duplicate, placeholder, missing and suspended addresses, and counts each", () => {
    const a = assembleAudience(
      [c("Maya@fernhill.example", { firstName: "Maya" }), c("maya@fernhill.example"), c("sam@fernhill.example"), c("old_user@users.coere.ai"), c(null), c("li@fernhill.example", { suspended: true }), c("ana@fernhill.example")],
      new Set(["sam@fernhill.example"]),
      2,
    );
    assert.deepEqual(a.recipients.map((r) => [r.email, r.firstName]), [["maya@fernhill.example", "Maya"], ["ana@fernhill.example", null]]);
    assert.deepEqual(a.excluded, { suppressed: 1, duplicate: 1, noEmail: 4, suspended: 1 });
    assert.equal(a.excludedTotal, 7);
    assert.equal(a.capped, false);
  });

  it("masks the sample", () => {
    assert.equal(maskEmail("maya@fernhill.example"), "ma••@fernhill.example");
    assert.equal(maskEmail("a@b.example"), "a••@b.example");
    assert.deepEqual(sampleOf([c("maya@fernhill.example", { firstName: "Maya" })]), [{ email: "ma••@fernhill.example", firstName: "Maya" }]);
  });

  it("names each audience plainly", () => {
    assert.equal(audienceLabel({ kind: "waitlist", list: "all" }), "Everyone on the waitlist");
    assert.equal(audienceLabel({ kind: "accounts", plan: "premium", verifiedOnly: true }, { premium: "Premium" }), "Premium accounts with a verified email");
  });

  it("asks for SEND past 50 addresses", () => {
    assert.equal(confirmOk(50, undefined), true);
    assert.equal(confirmOk(51, ""), false);
    assert.equal(confirmOk(51, "send"), false);
    assert.equal(confirmOk(51, " SEND "), true);
  });
});

/** A stand in for the database: the same rules as email_campaign_claim, _mark and _release. */
function fakeStore(addresses: string[]) {
  type Row = ClaimedRow & { state: "queued" | "sending" | "sent" | "failed"; batch: string | null; claimed: boolean; attempts: number; provider: string | null };
  const rows: Row[] = addresses.map((email, i) => ({ id: i + 1, email, first_name: i === 0 ? "Maya" : null, username: null, user_id: null, state: "queued", batch: null, claimed: false, attempts: 0, provider: null }));
  const store: CampaignStore & { rows: Row[]; status: string } = {
    rows,
    status: "sending",
    async claim(_id, limit) {
      if (store.status !== "sending") return { state: store.status } as Claim;
      if (rows.some((r) => r.state === "sending" && r.claimed)) return { state: "busy" };
      let key = rows.find((r) => r.state === "sending")?.batch ?? null;
      if (!key) {
        const next = rows.filter((r) => r.state === "queued").slice(0, limit);
        if (next.length === 0) {
          store.status = "done";
          return { state: "done" };
        }
        key = `b${next[0]!.id}`;
        for (const r of next) Object.assign(r, { state: "sending", batch: key });
      }
      const batch = rows.filter((r) => r.state === "sending" && r.batch === key);
      for (const r of batch) r.claimed = true;
      return { state: "batch", batch_key: key, rows: batch.map(({ id, email, first_name, username, user_id }) => ({ id, email, first_name, username, user_id })) };
    },
    async mark(_id, key, results: MarkResult[]) {
      let n = 0;
      for (const res of results) {
        const r = rows.find((x) => x.id === res.id && x.state === "sending" && x.batch === key);
        if (!r) continue;
        Object.assign(r, { state: res.provider_id || !res.error ? "sent" : "failed", provider: res.provider_id ?? null, claimed: false });
        n += 1;
      }
      return n;
    },
    async release(_id, key, _error, max) {
      const batch = rows.filter((r) => r.state === "sending" && r.batch === key);
      for (const r of batch) Object.assign(r, { attempts: r.attempts + 1, claimed: false });
      if ((batch[0]?.attempts ?? 0) < max) return "retry";
      for (const r of batch) r.state = "failed";
      return "failed";
    },
  };
  return store;
}

/** A stand in for Resend: remembers each key's answer, as Resend's Idempotency-Key does, and counts what it really sent. */
function fakeResend(o: { failTimes?: number; refuse?: (e: BatchEmail) => boolean } = {}) {
  const delivered: string[] = [];
  const keys = new Map<string, { emails: string; answer: BatchAnswer }>();
  let fails = o.failTimes ?? 0;
  let id = 0;
  const sender: CampaignSender & { delivered: string[]; calls: number } = {
    delivered,
    calls: 0,
    async batch(emails, key) {
      sender.calls += 1;
      const body = JSON.stringify(emails);
      const seen = keys.get(key);
      if (seen) return seen.emails === body ? seen.answer : { ok: false, status: 409, error: "invalid_idempotent_request", retry: false };
      if (fails > 0) {
        fails -= 1;
        return { ok: false, status: 0, error: "network", retry: true };
      }
      if (o.refuse && emails.some(o.refuse)) return { ok: false, status: 422, error: "validation_error", retry: false };
      const answer: BatchAnswer = { ok: true, ids: emails.map(() => `re_${++id}`) };
      for (const e of emails) delivered.push(e.to);
      keys.set(key, { emails: body, answer });
      return answer;
    },
    async single(e, key) {
      sender.calls += 1;
      if (keys.has(key)) return { ok: true, id: "re_again" };
      if (o.refuse?.(e)) return { ok: false, error: "invalid_to_address", retry: false };
      delivered.push(e.to);
      keys.set(key, { emails: "", answer: { ok: true, ids: [] } });
      return { ok: true, id: `re_${++id}` };
    },
  };
  return sender;
}

const content = prepareTemplate({ subject: "Hi {{first_name|there}}", preheader: null, html: "<p>Hello {{first_name|there}}</p>", text: null });
const chunk = (store: CampaignStore, sender: CampaignSender, extra: object = {}) =>
  processChunk({
    store,
    sender,
    campaignId: "c1",
    content,
    globals: { postal_address: "Coere AI", site_url: "https://www.coere.ai", year: "2026" },
    unsubscribeUrlFor: (e) => `https://www.coere.ai/api/email/unsubscribe?t=${e}`,
    batchSize: 2,
    maxBatches: 2,
    gapMs: 0,
    sleep: async () => {},
    ...extra,
  });

describe("sending a campaign a chunk at a time", () => {
  const five = ["maya@fernhill.example", "sam@fernhill.example", "ana@fernhill.example", "li@fernhill.example", "jo@fernhill.example"];

  it("sends every address once across chunks, then says done", async () => {
    const store = fakeStore(five);
    const resend = fakeResend();
    assert.deepEqual(await chunk(store, resend), { state: "sending", sent: 4, failed: 0, batches: 2 });
    assert.deepEqual(await chunk(store, resend), { state: "done", sent: 1, failed: 0, batches: 1 });
    assert.deepEqual(resend.delivered, five);
    assert.ok(store.rows.every((r) => r.state === "sent" && r.provider));
  });

  it("puts each person's name, unsubscribe link and headers in their email", async () => {
    const store = fakeStore(five.slice(0, 2));
    const seen: BatchEmail[] = [];
    const resend = fakeResend();
    const spy: CampaignSender = { batch: (e, k) => (seen.push(...e), resend.batch(e, k)), single: resend.single };
    await chunk(store, spy);
    assert.equal(seen[0]!.subject, "Hi Maya");
    assert.equal(seen[1]!.subject, "Hi there");
    assert.match(seen[0]!.html, /unsubscribe\?t=maya@fernhill\.example/);
    assert.deepEqual(seen[0]!.headers, listUnsubscribeHeaders("https://www.coere.ai/api/email/unsubscribe?t=maya@fernhill.example"));
  });

  it("never sends twice when a request dies after Resend took the batch", async () => {
    const store = fakeStore(five.slice(0, 2));
    const resend = fakeResend();
    // The first request's mark is lost: Resend sent, the database never heard.
    const lost: CampaignStore = { ...store, claim: store.claim, release: store.release, mark: async () => 0 };
    await chunk(lost, resend, { maxBatches: 1 });
    assert.deepEqual(resend.delivered, five.slice(0, 2));
    // The batch goes stale and comes back the same; Resend answers the first ids without sending.
    for (const r of store.rows) r.claimed = false;
    const report = await chunk(store, resend, { maxBatches: 1 });
    assert.equal(report.sent, 2);
    assert.deepEqual(resend.delivered, five.slice(0, 2), "nothing was sent again");
    assert.ok(store.rows.every((r) => r.state === "sent"));
  });

  it("gives a batch back on a passing failure and sends it, once, on the next chunk", async () => {
    const store = fakeStore(five.slice(0, 2));
    const resend = fakeResend({ failTimes: 1 });
    assert.equal((await chunk(store, resend)).state, "waiting");
    assert.ok(store.rows.every((r) => r.state === "sending" && r.attempts === 1));
    assert.equal((await chunk(store, resend)).sent, 2);
    assert.deepEqual(resend.delivered, five.slice(0, 2));
  });

  it("fails a batch for good after the tries", async () => {
    const store = fakeStore(five.slice(0, 2));
    const resend = fakeResend({ failTimes: 99 });
    for (let i = 0; i < 2; i += 1) await chunk(store, resend, { maxAttempts: 3 });
    const last = await chunk(store, resend, { maxAttempts: 3, maxBatches: 1 });
    assert.equal(last.failed, 2);
    assert.ok(store.rows.every((r) => r.state === "failed"));
    assert.deepEqual(resend.delivered, []);
  });

  it("sends one at a time when Resend refuses a batch for one bad address, so it fails alone", async () => {
    const store = fakeStore(["maya@fernhill.example", "bounce@fernhill.example"]);
    const resend = fakeResend({ refuse: (e) => e.to.startsWith("bounce") });
    const report = await chunk(store, resend, { maxBatches: 1 });
    assert.deepEqual([report.sent, report.failed], [1, 1]);
    assert.deepEqual(store.rows.map((r) => r.state), ["sent", "failed"]);
    assert.deepEqual(resend.delivered, ["maya@fernhill.example"]);
  });

  it("stops at once for a paused campaign, and while another request holds a batch", async () => {
    const store = fakeStore(five);
    store.status = "paused";
    assert.deepEqual(await chunk(store, fakeResend()), { state: "paused", sent: 0, failed: 0, batches: 0 });
    store.status = "sending";
    await store.claim("c1", 2, 120);
    assert.equal((await chunk(store, fakeResend())).state, "busy");
  });

  it("makes a stable Idempotency-Key per batch and per address", () => {
    assert.equal(batchKeyFor("2b0f-c1", "b17"), "coere-campaign/2b0f-c1/b17");
    assert.equal(batchKeyFor("2b0f-c1", "b17", 18), "coere-campaign/2b0f-c1/b17/18");
  });
});

describe("unsubscribe links", () => {
  const secret = "a long server secret for the tests";
  const campaign = "30000000-0000-4000-8000-000000000001";

  it("round trips the address and the campaign", () => {
    const t = unsubscribeToken(secret, " Maya@Fernhill.example ", campaign);
    assert.deepEqual(readUnsubscribeToken(secret, t), { email: "maya@fernhill.example", campaignId: campaign });
    assert.deepEqual(readUnsubscribeToken(secret, unsubscribeToken(secret, "maya@fernhill.example", null)), { email: "maya@fernhill.example", campaignId: null });
  });

  it("refuses a token changed in any part, or signed with another secret", () => {
    const t = unsubscribeToken(secret, "maya@fernhill.example", campaign);
    const [mail, c, sig] = t.split(".") as [string, string, string];
    const other = Buffer.from("sam@fernhill.example").toString("base64url");
    assert.equal(readUnsubscribeToken(secret, `${other}.${c}.${sig}`), null);
    assert.equal(readUnsubscribeToken(secret, `${mail}.0.${sig}`), null);
    assert.equal(readUnsubscribeToken(secret, `${mail}.${c}.${sig.slice(0, -1)}A`), null);
    assert.equal(readUnsubscribeToken("another secret", t), null);
    for (const bad of [null, "", "a.b", "x".repeat(700)]) assert.equal(readUnsubscribeToken(secret, bad), null);
  });

  it("builds the link and the one click headers", () => {
    assert.equal(unsubscribeUrl("https://www.coere.ai/", "a.b.c"), "https://www.coere.ai/api/email/unsubscribe?t=a.b.c");
    assert.deepEqual(listUnsubscribeHeaders("https://u"), { "List-Unsubscribe": "<https://u>", "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" });
  });
});

describe("Resend's open and click events", () => {
  const ev = (type: string, extra: object = {}) => readDeliveryEvent({ type, data: { email_id: "re_abc", ...extra } });

  it("reads opens and clicks", () => {
    assert.deepEqual(ev("email.opened"), { providerId: "re_abc", status: "opened", detail: null, hardBounce: false });
    assert.deepEqual(ev("email.clicked", { click: { link: "https://www.coere.ai/install" } }), { providerId: "re_abc", status: "clicked", detail: null, hardBounce: false });
  });

  it("tells a hard bounce from a soft one", () => {
    assert.equal(ev("email.bounced", { bounce: { type: "Permanent", message: "Mailbox does not exist" } })?.hardBounce, true);
    assert.equal(ev("email.bounced", { bounce: { type: "Transient", message: "Mailbox full" } })?.hardBounce, false);
  });

  it("still ignores what it does not track", () => {
    assert.equal(ev("contact.created"), null);
  });
});

describe("the Outbound view", () => {
  it("reads its filters safely", () => {
    const q = readOutboundQuery(new URLSearchParams("kind=campaign&status=opened&q=maya%,(x)&page=3&days=200&campaign=nope"));
    assert.deepEqual(q, { kind: "campaign", status: "opened", campaign: null, q: "mayax", page: 3, days: 90 });
    assert.equal(readOutboundQuery(new URLSearchParams("status=lost")).status, "all");
  });

  it("lists a row's events in time order", () => {
    assert.deepEqual(eventsOf({ opened_at: "2026-12-04T10:05:00Z", sent_at: "2026-12-04T10:00:00Z", delivered_at: "2026-12-04T10:01:00Z", clicked_at: null }), [
      { status: "sent", at: "2026-12-04T10:00:00Z" },
      { status: "delivered", at: "2026-12-04T10:01:00Z" },
      { status: "opened", at: "2026-12-04T10:05:00Z" },
    ]);
  });
});

describe("template input", () => {
  it("checks the fields and the variables", () => {
    assert.deepEqual(readTemplateInput({ name: " Launch ", subject: "Hi\n{{first_name}}", html: "<p>x</p>" }), { ok: true, value: { id: null, name: "Launch", subject: "Hi {{first_name}}", preheader: null, html: "<p>x</p>", text: null } });
    assert.equal(readTemplateInput({ name: "", subject: "s", html: "x" }).ok, false);
    const unknown = readTemplateInput({ name: "n", subject: "s", html: "{{coupon}}" });
    assert.equal(unknown.ok ? "" : unknown.error, "Coere does not know {{coupon}}. The list of variables is beside the editor.");
  });
});

describe("the image bank", () => {
  const ROOT = join(import.meta.dirname, "..", "..", "..", "..");

  for (const img of EMAIL_IMAGES) {
    it(`${img.name} is a PNG twice its shown size, and small`, () => {
      const file = join(ROOT, "public", "email", img.name);
      const bytes = readFileSync(file);
      assert.equal(bytes.subarray(1, 4).toString(), "PNG");
      assert.deepEqual([bytes.readUInt32BE(16), bytes.readUInt32BE(20)], [img.fileWidth, img.fileHeight]);
      const size = statSync(file).size;
      assert.ok(Math.abs(size - img.bytes) <= Math.max(400, img.bytes * 0.2), `${img.name} is ${size} bytes, the list says ${img.bytes}`);
      assert.ok(size < 60_000, `${img.name} is too large for an email`);
      assert.doesNotMatch(img.use, /[—–]/);
    });
  }

  it("writes a tag with the size and alt text, and points the preview here", () => {
    assert.match(imageTag(EMAIL_IMAGES[0]!), /^<img src="https:\/\/www\.coere\.ai\/email\/banner\.png" width="600" height="200" alt="Coere"/);
    assert.equal(localizeImages('<img src="https://www.coere.ai/email/logo.png">', "http://localhost:3000"), '<img src="http://localhost:3000/email/logo.png">');
  });
});

describe("the prompt for your own AI", () => {
  const p = aiPrompt("An invite for the waitlist.");

  it("names every image with its address, size and use, and every variable", () => {
    for (const img of EMAIL_IMAGES) {
      assert.ok(p.includes(img.url), img.name);
      assert.ok(p.includes(`width="${img.width}" height="${img.height}"`), img.name);
    }
    for (const v of ["first_name", "username", "unsubscribe_url", "postal_address"]) assert.ok(p.includes(`{{${v}}}`), v);
  });

  it("states the rules, the colours and where the answer goes, and uses no dashes as punctuation", () => {
    for (const s of ["600 pixels", "inline", "No JavaScript", "#1b1e86", "#5267f7", "Geist", "alt text", "prefers-color-scheme", "Templates, New template", "An invite for the waitlist."]) assert.ok(p.includes(s), s);
    assert.doesNotMatch(p, /[—–]| - /);
  });
});

describe("the unsubscribe route", () => {
  const secret = "a long server secret for the tests";
  const campaign = "30000000-0000-4000-8000-000000000001";
  const token = unsubscribeToken(secret, "maya@fernhillcreative.co", campaign);
  const url = `https://www.coere.ai/api/email/unsubscribe?t=${encodeURIComponent(token)}`;

  function deps() {
    const stored: { email: string; campaignId: string | null }[] = [];
    return {
      stored,
      logged: [] as (string | null)[],
      secret: () => secret,
      allowed: async () => true,
      async store(email: string, campaignId: string | null) {
        const fresh = !stored.some((s) => s.email === email);
        stored.push({ email, campaignId });
        return fresh;
      },
      async log(campaignId: string | null) {
        this.logged.push(campaignId);
      },
    };
  }

  it("GET shows a confirm page and records nothing, so a link scanner unsubscribes nobody", async () => {
    const { unsubscribeGet } = await import("./unsubscribe-route");
    const d = deps();
    const res = await unsubscribeGet(new Request(url), d);
    assert.equal(res.status, 200);
    const page = await res.text();
    assert.match(page, /Confirm unsubscribe/);
    assert.match(page, /<form method="post" action="\/api\/email\/unsubscribe\?t=[^"]+"/);
    assert.match(page, /name="confirm" value="1"/);
    assert.doesNotMatch(page, /<script|maya@/);
    assert.deepEqual(d.stored, [], "nothing recorded on GET");
    assert.match(res.headers.get("content-security-policy") ?? "", /form-action 'self'/);
    assert.match(res.headers.get("content-security-policy") ?? "", /default-src 'none'/);
  });

  it("GET with a token that is not Coere's says the link did not work", async () => {
    const { unsubscribeGet } = await import("./unsubscribe-route");
    const d = deps();
    const res = await unsubscribeGet(new Request(`${url}x`), d);
    assert.equal(res.status, 400);
    assert.match(await res.text(), /This link did not work/);
  });

  it("the page's Confirm button posts, records it, and shows it is done", async () => {
    const { unsubscribePost } = await import("./unsubscribe-route");
    const d = deps();
    const res = await unsubscribePost(new Request(url, { method: "POST", body: new URLSearchParams({ confirm: "1" }) }), d);
    assert.equal(res.status, 200);
    assert.match(await res.text(), /You are unsubscribed/);
    assert.deepEqual(d.stored, [{ email: "maya@fernhillcreative.co", campaignId: campaign }]);
    assert.deepEqual(d.logged, [campaign]);
    const again = await unsubscribePost(new Request(url, { method: "POST", body: new URLSearchParams({ confirm: "1" }) }), d);
    assert.match(await again.text(), /already unsubscribed/);
  });

  it("takes the RFC 8058 one click POST with no page", async () => {
    const { unsubscribePost } = await import("./unsubscribe-route");
    const d = deps();
    const res = await unsubscribePost(new Request(url, { method: "POST", body: new URLSearchParams({ "List-Unsubscribe": "One-Click" }) }), d);
    assert.equal(res.status, 200);
    assert.match(res.headers.get("content-type") ?? "", /text\/plain/);
    assert.equal(await res.text(), "Unsubscribed");
    assert.equal(d.stored.length, 1);
    const form = new FormData();
    form.set("List-Unsubscribe", "One-Click");
    assert.equal((await unsubscribePost(new Request(url, { method: "POST", body: form }), d)).status, 200, "multipart too");
  });

  it("a POST with a bad token changes nothing", async () => {
    const { unsubscribePost } = await import("./unsubscribe-route");
    const d = deps();
    const res = await unsubscribePost(new Request(`${url}x`, { method: "POST", body: new URLSearchParams({ "List-Unsubscribe": "One-Click" }) }), d);
    assert.equal(res.status, 400);
    assert.deepEqual(d.stored, []);
  });
});

describe("the site's own emails on the Templates tab", () => {
  it("lists each once, read only, with its HTML", async () => {
    const { builtInTemplates } = await import("./built-in");
    const all = builtInTemplates();
    assert.equal(new Set(all.map((t) => t.id)).size, all.length);
    for (const t of all) {
      assert.match(t.id, /^builtin-[a-z_]+$/);
      assert.ok(t.html.length > 100 && t.subject && t.line, t.id);
    }
  });
});

describe("the unsubscribe page", () => {
  it("says it is done, masks the address, and carries no script", async () => {
    const { unsubscribePage } = await import("./unsubscribe-page");
    const done = unsubscribePage("done", "maya@fernhillcreative.co");
    assert.match(done, /You are unsubscribed/);
    assert.match(done, /ma••@fernhillcreative\.co/);
    assert.doesNotMatch(done, /<script|maya@/);
    assert.match(unsubscribePage("bad", null), /This link did not work/);
    assert.doesNotMatch(unsubscribePage("done", '<b>"x"</b>@a.co'), /<b>/);
  });
});

describe("the preview's light and dark", () => {
  it("switches the email's own colour scheme rules on or off", async () => {
    const { inMode } = await import("./render");
    const css = "@media (prefers-color-scheme: dark) { .a{} } @media (max-width: 620px) { .b{} }";
    assert.equal(inMode(css, "dark"), "@media all { .a{} } @media (max-width: 620px) { .b{} }");
    assert.equal(inMode(css, "light"), "@media not all { .a{} } @media (max-width: 620px) { .b{} }");
  });
});
