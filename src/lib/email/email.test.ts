import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { describe, it } from "node:test";

import { emailSetup, fromAddress, sinkAllowed } from "./config";
import { resendDomains, sendWithResend, type Fetch } from "./resend";
import { adminCheckEmail, alreadyRegisteredEmail, codeEmail } from "./templates";
import { readDeliveryEvent, verifyWebhook } from "./webhook";

describe("email setup", () => {
  it("sends through Resend with a key and a from address", () => {
    assert.deepEqual(emailSetup({ RESEND_API_KEY: "re_x", EMAIL_FROM: "Coere <no-reply@coere.ai>", NODE_ENV: "production" }), { mode: "resend", apiKey: "re_x", from: "Coere <no-reply@coere.ai>" });
  });

  it("uses the local sink only off production and off Vercel", () => {
    assert.equal(emailSetup({ NODE_ENV: "development" }).mode, "sink");
    assert.equal(emailSetup({ NODE_ENV: "test" }).mode, "sink");
    assert.equal(emailSetup({ NODE_ENV: "production" }).mode, "off");
    assert.equal(emailSetup({ NODE_ENV: "development", VERCEL: "1" }).mode, "off");
    assert.equal(emailSetup({ NODE_ENV: "development", VERCEL_ENV: "preview" }).mode, "off");
    assert.equal(sinkAllowed({ NODE_ENV: "production" }), false);
  });

  it("is off, naming what is missing, with half the settings", () => {
    assert.deepEqual(emailSetup({ RESEND_API_KEY: "re_x", NODE_ENV: "development" }), { mode: "off", missing: ["EMAIL_FROM"] });
    assert.deepEqual(emailSetup({ EMAIL_FROM: "no-reply@coere.ai", NODE_ENV: "production" }), { mode: "off", missing: ["RESEND_API_KEY"] });
    assert.deepEqual(emailSetup({ RESEND_API_KEY: "re_x", EMAIL_FROM: "not an address", NODE_ENV: "production" }), { mode: "off", missing: ["EMAIL_FROM"] });
  });

  it("reads the address out of a from line", () => {
    assert.equal(fromAddress("Coere <no-reply@coere.ai>"), "no-reply@coere.ai");
    assert.equal(fromAddress("no-reply@coere.ai"), "no-reply@coere.ai");
  });
});

describe("email templates", () => {
  it("carry the code in the subject and both bodies", () => {
    const m = codeEmail("sign_up", "042117");
    assert.match(m.subject, /^042117 /);
    assert.ok(m.text.includes("042117") && m.html.includes("042117"));
    assert.match(m.text, /10 minutes/);
  });

  it("refuse anything but six digits", () => {
    assert.throws(() => codeEmail("sign_in", "<b>1</b>"));
  });

  it("use none of the words the site avoids", () => {
    for (const m of [codeEmail("sign_up", "123456"), codeEmail("sign_in", "123456"), codeEmail("reset", "123456"), codeEmail("add_email", "123456"), alreadyRegisteredEmail(), alreadyRegisteredEmail("add_email"), adminCheckEmail()]) {
      for (const t of [m.subject, m.text]) {
        assert.doesNotMatch(t, /\btest\b|\bfake\b|\bdemo\b|\bexample\b|—|–/i);
      }
    }
  });

  it("put no code in the email for an address that already has an account", () => {
    assert.doesNotMatch(alreadyRegisteredEmail().text, /\d{6}/);
    assert.doesNotMatch(alreadyRegisteredEmail("add_email").text, /\d{6}/);
  });
});

function answer(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

describe("Resend", () => {
  it("sends one message with the key in the header only", async () => {
    let seen: { url: string; init: RequestInit } | null = null;
    const f: Fetch = async (url, init) => {
      seen = { url, init };
      return answer(200, { id: "re_123" });
    };
    const sent = await sendWithResend({ apiKey: "re_key", from: "Coere <no-reply@coere.ai>", to: "maya@fernhill.co", message: codeEmail("sign_up", "123456"), idempotencyKey: "k1" }, f);
    assert.deepEqual(sent, { ok: true, id: "re_123" });
    assert.ok(seen);
    const s = seen as { url: string; init: RequestInit };
    assert.equal(s.url, "https://api.resend.com/emails");
    const headers = s.init.headers as Record<string, string>;
    assert.equal(headers.Authorization, "Bearer re_key");
    assert.equal(headers["Idempotency-Key"], "k1");
    const body = JSON.parse(String(s.init.body));
    assert.deepEqual(body.to, ["maya@fernhill.co"]);
    assert.ok(!String(s.init.body).includes("re_key"));
  });

  it("answers a refusal with its name only", async () => {
    const f: Fetch = async () => answer(422, { name: "validation_error", message: "The to field holds maya@fernhill.co" });
    assert.deepEqual(await sendWithResend({ apiKey: "k", from: "a@b.co", to: "c@d.co", message: adminCheckEmail() }, f), { ok: false, status: 422, error: "validation_error" });
  });

  it("never throws on a network failure", async () => {
    const f: Fetch = async () => {
      throw new Error("down");
    };
    assert.deepEqual(await sendWithResend({ apiKey: "k", from: "a@b.co", to: "c@d.co", message: adminCheckEmail() }, f), { ok: false, status: 0, error: "network" });
  });

  it("reads the domains, and says when the key may only send", async () => {
    const ok = await resendDomains("k", async () => answer(200, { data: [{ name: "coere.ai", status: "verified", region: "us-east-1", created_at: "2026-11-01" }] }));
    assert.deepEqual(ok, { ok: true, domains: [{ name: "coere.ai", status: "verified", region: "us-east-1", createdAt: "2026-11-01" }] });
    assert.deepEqual(await resendDomains("k", async () => answer(401, { name: "restricted_api_key" })), { ok: false, reason: "send_only_key" });
    assert.deepEqual(await resendDomains("k", async () => answer(500, {})), { ok: false, reason: "failed" });
  });
});

describe("Resend webhooks", () => {
  const raw = Buffer.from("a sixteen byte key or more").toString("base64");
  const secret = `whsec_${raw}`;
  const now = 1_800_000_000;
  const body = JSON.stringify({ type: "email.bounced", data: { email_id: "re_123", bounce: { message: "Mailbox does not exist" } } });
  const sign = (id: string, ts: number, b: string) => `v1,${createHmac("sha256", Buffer.from(raw, "base64")).update(`${id}.${ts}.${b}`).digest("base64")}`;

  it("accept a body signed with the secret", () => {
    assert.equal(verifyWebhook(secret, { id: "msg_1", timestamp: String(now), signature: sign("msg_1", now, body) }, body, now), true);
  });

  it("accept one right signature among several", () => {
    assert.equal(verifyWebhook(secret, { id: "msg_1", timestamp: String(now), signature: `v1,AAAA ${sign("msg_1", now, body)}` }, body, now), true);
  });

  it("refuse a changed body, id or time", () => {
    const signature = sign("msg_1", now, body);
    assert.equal(verifyWebhook(secret, { id: "msg_1", timestamp: String(now), signature }, body.replace("bounced", "delivered"), now), false);
    assert.equal(verifyWebhook(secret, { id: "msg_2", timestamp: String(now), signature }, body, now), false);
    assert.equal(verifyWebhook(secret, { id: "msg_1", timestamp: String(now + 1), signature }, body, now), false);
  });

  it("refuse an event older or newer than 5 minutes", () => {
    const old = now - 301;
    assert.equal(verifyWebhook(secret, { id: "msg_1", timestamp: String(old), signature: sign("msg_1", old, body) }, body, now), false);
  });

  it("refuse missing headers and another secret", () => {
    assert.equal(verifyWebhook(secret, { id: null, timestamp: String(now), signature: sign("msg_1", now, body) }, body, now), false);
    assert.equal(verifyWebhook(`whsec_${Buffer.from("another key that is long").toString("base64")}`, { id: "msg_1", timestamp: String(now), signature: sign("msg_1", now, body) }, body, now), false);
  });

  it("read the delivery status and a short bounce reason", () => {
    assert.deepEqual(readDeliveryEvent(JSON.parse(body)), { providerId: "re_123", status: "bounced", detail: "Mailbox does not exist", hardBounce: false });
    // Opens and clicks are read since the campaign round (src/lib/email/campaign/campaign.test.ts).
    assert.equal(readDeliveryEvent({ type: "email.opened", data: { email_id: "re_1" } })?.status, "opened");
    assert.equal(readDeliveryEvent({ type: "contact.updated", data: { email_id: "re_1" } }), null);
    assert.equal(readDeliveryEvent({ type: "email.delivered", data: { email_id: "../x" } }), null);
    assert.equal(readDeliveryEvent({ type: "email.bounced", data: { email_id: "re_1", bounce: { message: "x\u0000\ny".repeat(100) } } })?.detail?.length, 200);
  });
});
