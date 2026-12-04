import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { emailStandIns, standIns, TEMPLATE_ID } from "./fixtures";
import { audienceFromTool, EMAIL_ACT_TOOLS, EMAIL_TOOLS, runEmailTool } from "./email-tools";
import { isActTool, runTool, TOOLS } from "./tools";

const HTML = '<!doctype html><html><body><p>Hi {{first_name|there}}</p><script>x()</script><a href="{{unsubscribe_url}}">Unsubscribe</a> {{postal_address}}</body></html>';

describe("the assistant's email tools", () => {
  it("are in the tool list, and the three that change something are act tools with an approval card", () => {
    for (const t of EMAIL_TOOLS) assert.ok(TOOLS.some((x) => x.name === t.name), t.name);
    for (const a of EMAIL_ACT_TOOLS) {
      assert.equal(isActTool(a), true, a);
      assert.match(TOOLS.find((t) => t.name === a)!.description!, /approval card/);
    }
  });

  it("list and read templates, with the image bank and the variables, and hide addresses in the HTML", async () => {
    const list = await runTool("list_email_templates", {}, standIns());
    assert.equal(list.kind, "result");
    assert.match(list.kind === "result" ? list.content : "", /Early users invite/);
    const one = await runTool("read_email_template", { template_id: TEMPLATE_ID }, standIns());
    const body = JSON.parse(one.kind === "result" ? one.content : "{}");
    assert.equal(body.name, "Early users invite");
    assert.match(body.html, /\[email hidden\]/);
    assert.ok(body.images.some((i: { url: string }) => i.url === "https://www.coere.ai/email/banner.png"));
    assert.ok(body.variables.includes("{{unsubscribe_url}}"));
  });

  it("count an audience and change nothing", async () => {
    const deps = standIns();
    const r = await runTool("preview_email_audience", { audience: { kind: "waitlist" } }, deps);
    assert.deepEqual(JSON.parse(r.kind === "result" ? r.content : "{}").count, 120);
    assert.ok(deps.calls.includes("email:audience:waitlist"));
  });

  it("read the audience the model asks for", () => {
    assert.deepEqual(audienceFromTool({ kind: "accounts", plan: "premium" }), { kind: "accounts", plan: "premium", verifiedOnly: true });
    assert.deepEqual(audienceFromTool({ kind: "pasted", addresses: ["a@b.co", 7, "c@d.co"] }), { kind: "pasted", text: "a@b.co\nc@d.co" });
    assert.throws(() => audienceFromTool({ kind: "everyone" }));
  });

  it("draft a template only as a proposal, and say what the sanitizer takes out", async () => {
    const r = await runEmailTool("draft_email_template", { name: "Launch", subject: "Coere is live", html: HTML }, emailStandIns());
    assert.equal(r.kind, "proposal");
    if (r.kind !== "proposal") return;
    assert.equal(r.proposal.title, "Save a new template, Launch");
    assert.ok(r.proposal.lines.some((l) => /takes out script tag/.test(l)));
    assert.deepEqual(r.proposal.run.kind, "save_email_template");
    const bad = await runEmailTool("draft_email_template", { name: "x", subject: "y", html: "{{coupon}}" }, emailStandIns());
    assert.equal(bad.kind === "result" && bad.isError, true);
  });

  it("send a check only as a proposal, to the address given", async () => {
    const r = await runEmailTool("send_email_check", { template_id: TEMPLATE_ID, to: "Maya@FernhillCreative.co" }, emailStandIns());
    assert.equal(r.kind, "proposal");
    if (r.kind === "proposal") assert.deepEqual(r.proposal.run, { kind: "send_email_check", templateId: TEMPLATE_ID, to: "maya@fernhillcreative.co" });
    const bad = await runEmailTool("send_email_check", { template_id: TEMPLATE_ID, to: "nobody" }, emailStandIns());
    assert.equal(bad.kind === "result" && bad.isError, true);
  });

  it("propose a campaign with the template, audience, count, exclusions and sender, and SEND past 50", async () => {
    const r = await runEmailTool("send_email_campaign", { template_id: TEMPLATE_ID, audience: { kind: "waitlist", list: "all" } }, emailStandIns());
    assert.equal(r.kind, "proposal");
    if (r.kind !== "proposal") return;
    assert.equal(r.proposal.title, "Send Early users invite to 120 addresses");
    assert.equal(r.proposal.danger, true);
    const text = r.proposal.lines.join("\n");
    for (const s of ["Subject: Coere is ready for you", "Everyone on the waitlist, 120 addresses", "Left out: 5 unsubscribed, bounced or marked as spam, 3 listed twice.", "From: hello@coere.ai", "Postal address:"]) assert.ok(text.includes(s), s);
    assert.deepEqual(r.proposal.run, { kind: "start_email_campaign", templateId: TEMPLATE_ID, audience: { kind: "waitlist", list: "all" }, count: 120, confirm: "SEND", noun: "word" });
    const small = await runEmailTool("send_email_campaign", { template_id: TEMPLATE_ID, audience: { kind: "pasted", addresses: ["a@b.co", "c@d.co"] } }, emailStandIns());
    assert.equal(small.kind === "proposal" && small.proposal.run.kind === "start_email_campaign" ? small.proposal.run.confirm : "x", "");
  });

  it("refuse a campaign before the migration, without email set up, or to nobody", async () => {
    const deps = emailStandIns();
    const off = { ...deps, setup: async () => ({ ...(await deps.setup()), mode: "off" as const }) };
    const r1 = await runEmailTool("send_email_campaign", { template_id: TEMPLATE_ID, audience: { kind: "waitlist" } }, off);
    assert.match(r1.kind === "result" ? r1.content : "", /not set up/);
    const before = { ...deps, setup: async () => ({ ...(await deps.setup()), migrated: false }) };
    const r2 = await runEmailTool("send_email_campaign", { template_id: TEMPLATE_ID, audience: { kind: "waitlist" } }, before);
    assert.match(r2.kind === "result" ? r2.content : "", /migration 20261211000000_admin_round/);
    const nobody = { ...deps, audience: async () => ({ label: "Teams", count: 0, excluded: { suppressed: 2, duplicate: 0, noEmail: 0, suspended: 0 }, excludedTotal: 2, capped: false }) };
    const r3 = await runEmailTool("send_email_campaign", { template_id: TEMPLATE_ID, audience: { kind: "waitlist" } }, nobody);
    assert.match(r3.kind === "result" ? r3.content : "", /reaches nobody/);
    const r4 = await runEmailTool("send_email_campaign", { template_id: "nope", audience: { kind: "waitlist" } }, deps);
    assert.match(r4.kind === "result" ? r4.content : "", /INVALID_INPUT/);
  });
});
