import assert from "node:assert/strict";
import { test } from "node:test";

import { forModel, REDACTED, redactText, toolJson } from "./redact";

test("invite and referral links lose their code", () => {
  assert.equal(redactText("open https://www.coere.ai/welcome/Ab3dEf9hIj2kLm4nOp6q"), `open https://www.coere.ai/welcome/${REDACTED}`);
  assert.equal(redactText("/r/x8Kd92jdQ"), `/r/${REDACTED}`);
});

test("keys and tokens are replaced; ids and plain words stay", () => {
  assert.equal(redactText("key sk-ant-api03-abcDEF123456789xyz"), `key ${REDACTED}`);
  assert.equal(redactText("token eyJhbGciOiJIUzI1NiJ9.e30.abc"), `token ${REDACTED}`);
  assert.equal(redactText("q7Wm2Kp9Xz4Ln8Rt5Vb3Hc"), REDACTED);
  const id = "0b6f7c1e-2a3b-4c5d-8e9f-0a1b2c3d4e5f";
  assert.equal(redactText(id), id);
  assert.equal(redactText("claude-sonnet-5-5 spent $3"), "claude-sonnet-5-5 spent $3");
});

test("emails are hidden unless asked for", () => {
  assert.equal(redactText("from maya@fernhill.example"), "from [email hidden]");
  assert.equal(redactText("from maya@fernhill.example", { emails: true }), "from maya@fernhill.example");
});

test("secret keys are dropped, email keys too unless asked, and strings and lists are capped", () => {
  const out = forModel({ code: "abc", link: "x", password: "p", session: "s", email: "a@b.co", to: "c@d.co", name: "Maya", n: 3, list: Array.from({ length: 30 }, (_, i) => i) }) as Record<string, unknown>;
  assert.deepEqual(Object.keys(out).sort(), ["list", "n", "name"]);
  assert.equal((out.list as unknown[]).length, 26);
  assert.equal((out.list as unknown[])[25], "5 more not shown");
  const kept = forModel({ email: "a@b.co" }, { emails: true }) as Record<string, unknown>;
  assert.equal(kept.email, "a@b.co");
  assert.equal((forModel("x".repeat(400)) as string).length, 301);
  // Figures that count tokens stay.
  assert.deepEqual(forModel({ tokens: { ai: 5, saved: 3 }, accessToken: "q" }), { tokens: { ai: 5, saved: 3 } });
});

test("a tool's JSON stays whole JSON under its size cap", () => {
  const big = toolJson({ rows: Array.from({ length: 25 }, () => "y".repeat(290)) }, {}, 1000);
  assert.ok(big.length <= 1000);
  const parsed = JSON.parse(big) as { rows: unknown[] };
  assert.ok(parsed.rows.length < 25);
  const huge = toolJson({ a: "z".repeat(5000) }, { maxString: 5000 }, 100);
  assert.equal((JSON.parse(huge) as { cut: boolean }).cut, true);
});
