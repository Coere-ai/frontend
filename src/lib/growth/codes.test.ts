import assert from "node:assert/strict";
import { test } from "node:test";

import { codeFromPath, INVITE_CODE, newInviteCode, newReferralCode, normalizeTypedCode, REFERRAL_CODE } from "./codes";

test("an invite code is 22 characters of base62, 128 bits", () => {
  const seen = new Set<string>();
  for (let i = 0; i < 2000; i++) {
    const code = newInviteCode();
    assert.match(code, INVITE_CODE);
    seen.add(code);
  }
  assert.equal(seen.size, 2000);
  // 62^22 is just above 2^128, so 16 random bytes always fit in 22 characters.
  assert.ok(22 * Math.log2(62) >= 128);
});

test("an invite code uses the whole alphabet, not only digits", () => {
  const all = Array.from({ length: 200 }, newInviteCode).join("");
  assert.match(all, /[a-z]/);
  assert.match(all, /[A-Z]/);
  assert.match(all, /[0-9]/);
});

test("a referral code is 8 characters of lowercase Crockford base32, 40 bits", () => {
  for (let i = 0; i < 2000; i++) assert.match(newReferralCode(), REFERRAL_CODE);
  assert.equal(8 * 5, 40);
  const all = Array.from({ length: 500 }, newReferralCode).join("");
  assert.doesNotMatch(all, /[ilou]/);
});

test("typed codes are normalized", () => {
  const invite = "Abcdefghijklmnopqrstu9";
  const table: [string, ReturnType<typeof normalizeTypedCode>][] = [
    [invite, { kind: "invite", code: invite }],
    [` ${invite.slice(0, 11)} - ${invite.slice(11)} `, { kind: "invite", code: invite }],
    ["abcd2345", { kind: "referral", code: "abcd2345" }],
    ["ABCD-2345", { kind: "referral", code: "abcd2345" }],
    ["abco 2345", { kind: "referral", code: "abc02345" }],
    ["abcl2345", { kind: "referral", code: "abc12345" }],
    ["abci2345", { kind: "referral", code: "abc12345" }],
    ["abcu2345", null],
    ["abc2345", null],
    ["", null],
    ["x".repeat(300), null],
  ];
  for (const [raw, want] of table) assert.deepEqual(normalizeTypedCode(raw), want, raw);
  assert.equal(normalizeTypedCode(null), null);
  assert.equal(normalizeTypedCode(42), null);
});

test("making codes writes nothing to the log", () => {
  const lines: unknown[] = [];
  const keep = { log: console.log, error: console.error, warn: console.warn };
  console.log = console.error = console.warn = (...a: unknown[]) => void lines.push(a);
  try {
    newInviteCode();
    newReferralCode();
    normalizeTypedCode("abcd2345");
  } finally {
    Object.assign(console, keep);
  }
  assert.deepEqual(lines, []);
});

test("a link's path code survives a malformed escape", () => {
  assert.deepEqual(codeFromPath("abcd2345"), { kind: "referral", code: "abcd2345" });
  assert.deepEqual(codeFromPath("abcd%202345"), { kind: "referral", code: "abcd2345" });
  for (const bad of ["%", "%E0%A4%A", "abcd%zz45", "%%"]) assert.equal(codeFromPath(bad), null, bad);
});
