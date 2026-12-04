import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { sendWithResend, type Fetch } from "@/lib/email/resend";

import { approveRequests, decidedNotice, declineRequests, type DecideDeps, type PendingRequest } from "./access-approve";
import { inviteLive, readCounts, readIds, replyHref, safeLink, searchRows, toAccessRows, toApplicationRows, toContactRows, type InviteState } from "./requests-rows";

const NOW = Date.parse("2026-12-04T12:00:00Z");
const CODE = "AbCdEfGhIjKlMnOpQrStUv";
const NEW_CODE = "ZyXwVuTsRqPoNmLkJiHgFe";

function world(o: { requests?: PendingRequest[]; invites?: InviteState[]; createFails?: boolean; sendOk?: boolean } = {}) {
  const made: Array<{ requestId: number; name: string; company: string | null; months: number | null }> = [];
  const marks: Array<[number, Record<string, unknown>]> = [];
  const sent: Array<{ kind: string; to: string; html: string; text: string }> = [];
  const deps: DecideDeps = {
    now: () => NOW,
    load: async (ids) => (o.requests ?? []).filter((r) => ids.includes(r.id)),
    invite: async (id) => (o.invites ?? []).find((i) => i.id === id) ?? null,
    createInvite: async (x) => {
      made.push(x);
      return o.createFails ? { ok: false, error: "Run migration 14 to make invites." } : { ok: true, id: 90 + made.length, link: `https://www.coere.ai/welcome/${NEW_CODE}` };
    },
    mark: async (id, patch) => (marks.push([id, patch]), true),
    send: async (kind, to, m) => (sent.push({ kind, to, html: m.html, text: m.text }), o.sendOk ?? true),
  };
  return { deps, made, marks, sent };
}

const maya: PendingRequest = { id: 1, name: "Maya Collins", email: "maya@fernhill.co", company: "Fernhill Creative", status: "pending", inviteId: null };
const live: InviteState = { id: 7, code: CODE, expiresAt: "2026-12-20T00:00:00Z", revokedAt: null, uses: 0, maxUses: 1 };

describe("approving access", () => {
  it("makes a personal Premium invite with the request's name, marks it approved and emails the link", async () => {
    const w = world({ requests: [maya] });
    const d = await approveRequests(w.deps, [1], { months: null, by: "panel", ipHash: "0123456789abcdef" });
    assert.deepEqual(d, { done: 1, emailed: 1, problems: [] });
    assert.deepEqual(w.made, [{ requestId: 1, name: "Maya Collins", company: "Fernhill Creative", months: null }]);
    const [id, patch] = w.marks[0]!;
    assert.equal(id, 1);
    assert.deepEqual({ status: patch.status, by: patch.decided_by, ip: patch.decided_ip_hash, invite: patch.invite_id, at: patch.decided_at }, { status: "approved", by: "panel", ip: "0123456789abcdef", invite: 91, at: "2026-12-04T12:00:00.000Z" });
    assert.equal(w.sent[0]!.kind, "access_approved");
    assert.equal(w.sent[0]!.to, "maya@fernhill.co");
    assert.match(w.sent[0]!.html, new RegExp(`/welcome/${NEW_CODE}`));
    assert.match(w.sent[0]!.html, /Welcome to Coere Premium\./);
    assert.ok(w.marks.some(([, p]) => typeof p.emailed_at === "string"), "emailed_at is set once the email went");
  });

  it("passes the months the admin picked", async () => {
    const w = world({ requests: [maya] });
    await approveRequests(w.deps, [1], { months: 6, by: "terminal", ipHash: null });
    assert.equal(w.made[0]!.months, 6);
    assert.equal(w.marks[0]![1].decided_by, "terminal");
  });

  it("sends the same invite again while it still works", async () => {
    const w = world({ requests: [{ ...maya, status: "approved", inviteId: 7 }], invites: [live] });
    await approveRequests(w.deps, [1], { months: null, by: "panel", ipHash: null });
    assert.equal(w.made.length, 0);
    assert.match(w.sent[0]!.html, new RegExp(`/welcome/${CODE}`));
    assert.equal(w.marks[0]![1].invite_id, 7);
  });

  it("makes a new invite when the old one expired, was used or was revoked", async () => {
    for (const old of [{ ...live, expiresAt: "2026-12-01T00:00:00Z" }, { ...live, uses: 1 }, { ...live, revokedAt: "2026-12-02T00:00:00Z" }]) {
      const w = world({ requests: [{ ...maya, status: "approved", inviteId: 7 }], invites: [old] });
      await approveRequests(w.deps, [1], { months: null, by: "panel", ipHash: null });
      assert.equal(w.made.length, 1, JSON.stringify(old));
      assert.match(w.sent[0]!.html, new RegExp(NEW_CODE));
    }
  });

  it("does not mark or email when the invite cannot be made", async () => {
    const w = world({ requests: [maya], createFails: true });
    const d = await approveRequests(w.deps, [1], { months: null, by: "panel", ipHash: null });
    assert.deepEqual([d.done, w.marks.length, w.sent.length], [0, 0, 0]);
    assert.match(d.problems[0]!, /Maya Collins: Run migration/);
  });

  it("says when the approval went but the email did not, and leaves emailed_at unset", async () => {
    const w = world({ requests: [maya], sendOk: false });
    const d = await approveRequests(w.deps, [1], { months: null, by: "panel", ipHash: null });
    assert.deepEqual([d.done, d.emailed], [1, 0]);
    assert.ok(!w.marks.some(([, p]) => "emailed_at" in p));
    assert.match(decidedNotice("Approved", d, true), /^Approved 1 request\. 0 of 1 emails went\. Maya Collins: approved, but the email did not go/);
  });

  it("names a request that is gone", async () => {
    const d = await approveRequests(world().deps, [5], { months: null, by: "panel", ipHash: null });
    assert.deepEqual(d.problems, ["Request 5 is gone."]);
  });

  it("goes out through Resend as an ordinary message with the link", async () => {
    let body: { to: string[]; subject: string; html: string } | null = null;
    const fetchStub: Fetch = async (_url, init) => {
      body = JSON.parse(String(init.body));
      return new Response(JSON.stringify({ id: "re_approve_1" }), { status: 200 });
    };
    const w = world({ requests: [maya] });
    w.deps.send = async (_kind, to, message) => (await sendWithResend({ apiKey: "re_stub", from: "Coere <hello@coere.ai>", to, message }, fetchStub)).ok;
    const d = await approveRequests(w.deps, [1], { months: null, by: "panel", ipHash: null });
    assert.equal(d.emailed, 1);
    const b = body as unknown as { to: string[]; subject: string; html: string };
    assert.deepEqual(b.to, ["maya@fernhill.co"]);
    assert.equal(b.subject, "Your access to Coere is approved");
    assert.match(b.html, new RegExp(`https://www.coere.ai/welcome/${NEW_CODE}`));
  });
});

describe("declining access", () => {
  it("sends nothing unless asked", async () => {
    const w = world({ requests: [maya] });
    const d = await declineRequests(w.deps, [1], { email: false, by: "panel", ipHash: null });
    assert.deepEqual([d.done, w.sent.length, w.marks[0]![1].status], [1, 0, "declined"]);
    assert.equal(decidedNotice("Declined", d, false), "Declined 1 request.");
  });

  it("sends the short decline email when ticked", async () => {
    const w = world({ requests: [maya] });
    await declineRequests(w.deps, [1], { email: true, by: "panel", ipHash: null });
    assert.deepEqual(w.sent.map((s) => s.kind), ["access_declined"]);
  });

  it("skips one already declined", async () => {
    const w = world({ requests: [{ ...maya, status: "declined" }] });
    const d = await declineRequests(w.deps, [1], { email: true, by: "panel", ipHash: null });
    assert.deepEqual([d.done, w.sent.length], [0, 0]);
  });
});

describe("the requests rows", () => {
  it("read ids: whole, positive, at most 25, no repeats", () => {
    assert.deepEqual(readIds([3, "3", 4]), [3, 4]);
    for (const bad of [[], [0], [-1], [1.5], ["x"], "1", null, Array.from({ length: 26 }, (_, i) => i + 1)]) assert.equal(readIds(bad), null, JSON.stringify(bad));
  });

  it("tell a live invite", () => {
    assert.equal(inviteLive(live, NOW), true);
    assert.equal(inviteLive({ ...live, uses: 1 }, NOW), false);
    assert.equal(inviteLive({ ...live, expiresAt: "2026-12-04T11:59:59Z" }, NOW), false);
  });

  it("map rows and keep unknown values to the known ones", () => {
    const [c] = toContactRows([{ id: "3", name: "Maya", email: "maya@fernhill.co", topic: "press", message: "Hi", status: "weird", created_at: "2026-12-01T00:00:00Z" }]);
    assert.deepEqual([c!.id, c!.status, c!.company], [3, "new", null]);
    const [a] = toAccessRows([{ id: 1, name: "Maya", email: "m@f.co", status: "approved", invite_id: 7, decided_by: "terminal" }], [{ id: 7, expires_at: "2026-12-20T00:00:00Z", revoked_at: null, uses: 0, max_uses: 1 }]);
    assert.deepEqual([a!.inviteId, a!.invite?.maxUses, a!.decidedBy], [7, 1, "terminal"]);
    const [j] = toApplicationRows([{ id: 2, role: "marketing-officer", name: "Maya", email: "m@f.co", resume_type: "application/pdf", resume_bytes: 2048, status: "interview" }]);
    assert.deepEqual([j!.roleTitle, j!.resumeType, j!.status], ["Marketing Officer", "PDF", "interview"]);
  });

  it("search every word, in any case", () => {
    const rows = [{ t: "Maya Collins fernhill" }, { t: "Sam Ortiz" }];
    assert.deepEqual(searchRows(rows, "  FERN maya ", (r) => r.t), [rows[0]]);
    assert.equal(searchRows(rows, "", (r) => r.t).length, 2);
  });

  it("show only http links as links", () => {
    assert.equal(safeLink("https://github.com/maya"), "https://github.com/maya");
    assert.equal(safeLink("javascript:alert(1)"), null);
    assert.equal(safeLink('https://x.co/"><script>'), null);
  });

  it("write a reply addressed to them, with their words quoted", () => {
    const href = replyHref({ email: "maya@fernhill.co", name: "Maya Collins", message: "Line one\nLine two", topic: "sales" });
    assert.match(href, /^mailto:maya@fernhill\.co\?subject=Re%3A%20your%20message%20to%20Coere&body=/);
    assert.match(decodeURIComponent(href.split("body=")[1]!), /^Hi Maya,[\s\S]*> Line one\n> Line two$/);
  });

  it("read the counts safely", () => {
    assert.deepEqual(readCounts({ contact: { new: "2" }, hiring: null }), { contact: { new: 2 }, access: {}, hiring: {} });
    assert.deepEqual(readCounts(null), { contact: {}, access: {}, hiring: {} });
  });
});
