import assert from "node:assert/strict";
import { test } from "node:test";

import { seal } from "../auth/seal";
import { GROWTH_LABEL, mergeGrowth, openGrowth, sealGrowth } from "./cookie-core";

const SECRET = "s".repeat(40);
const INVITE = "Abcdefghijklmnopqrstu9";
const NOW = Date.UTC(2026, 11, 3);

test("the growth cookie opens to what was sealed", () => {
  const value = mergeGrowth(null, { invite: INVITE, ref: "abcd2345", utm: { source: "newsletter" } }, NOW);
  const sealed = sealGrowth(SECRET, value, NOW);
  assert.ok(sealed);
  assert.deepEqual(openGrowth(SECRET, sealed, NOW), { v: 1, invite: { code: INVITE, at: NOW }, ref: { code: "abcd2345", at: NOW }, utm: { source: "newsletter" } });
  assert.ok(!sealed.includes(INVITE));
});

test("a changed byte, another secret or another label opens nothing", () => {
  const sealed = sealGrowth(SECRET, mergeGrowth(null, { invite: INVITE }, NOW), NOW) as string;
  const [iv, tag, body] = sealed.split(".");
  const flipped = Buffer.from(body, "base64url");
  flipped[2] ^= 1;
  assert.equal(openGrowth(SECRET, `${iv}.${tag}.${flipped.toString("base64url")}`, NOW), null);
  assert.equal(openGrowth("t".repeat(40), sealed, NOW), null);
  assert.equal(openGrowth(SECRET, seal(SECRET, "pending-v1", { v: 1 }, NOW + 1000), NOW), null);
  assert.equal(openGrowth(SECRET, undefined, NOW), null);
});

test("it lasts 30 days", () => {
  const sealed = sealGrowth(SECRET, mergeGrowth(null, { ref: "abcd2345" }, NOW), NOW);
  assert.ok(openGrowth(SECRET, sealed, NOW + 29 * 86_400_000));
  assert.equal(openGrowth(SECRET, sealed, NOW + 30 * 86_400_000 + 1), null);
});

test("a new invite replaces the old, a referral stays, utm changes only when given", () => {
  const first = mergeGrowth(null, { invite: INVITE, ref: "abcd2345", utm: { source: "a" } }, NOW);
  const second = mergeGrowth(first, { invite: "Zbcdefghijklmnopqrstu9" }, NOW + 5);
  assert.deepEqual(second, { v: 1, invite: { code: "Zbcdefghijklmnopqrstu9", at: NOW + 5 }, ref: { code: "abcd2345", at: NOW }, utm: { source: "a" } });
  assert.deepEqual(mergeGrowth(second, { utm: { campaign: "b" } }, NOW).utm, { campaign: "b" });
  assert.deepEqual(mergeGrowth(null, { invite: "bad", ref: "bad" }, NOW), { v: 1 });
});

test("a value past 4 KiB is not set, and a malformed field inside is dropped", () => {
  const huge = { v: 1 as const, utm: { source: "x".repeat(5000) } };
  assert.equal(sealGrowth(SECRET, huge, NOW), null);
  const odd = seal(SECRET, GROWTH_LABEL, { v: 1, invite: { code: "short", at: NOW }, ref: { code: "abcd2345", at: NOW } }, NOW + 1000);
  assert.deepEqual(openGrowth(SECRET, odd, NOW), { v: 1, ref: { code: "abcd2345", at: NOW } });
});
