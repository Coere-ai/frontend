import assert from "node:assert/strict";
import { describe, it, test } from "node:test";

import { blockMinutes, blockView, cleanDeviceId, cleanReason, ipView, kindLabel, liftHours, refusedDevice } from "./security-view";

test("each kind has a plain label, and a later one reads well", () => {
  assert.equal(kindLabel("scanner_probe"), "Scanner probe");
  assert.equal(kindLabel("email_bounced"), "Email bounced");
});

test("an address row lists its three largest kinds", () => {
  const v = ipView({ ip: "203.0.113.7", hits: "40", suspicious: "38", kinds: { scanner_probe: 30, sign_in_failed: 8, sign_in: 1, rate_limited: 1 }, accounts: 1, last_at: "2026-12-01T10:00:00Z", country: "NZ", blocked: true });
  assert.deepEqual(v.top, ["Scanner probe 30", "Failed sign in 8", "Rate limit hit 1"]);
  assert.equal(v.hits, 40);
});

test("a block is live until lifted or past its end", () => {
  const now = Date.parse("2026-12-01T12:00:00Z");
  const row = { id: 3, target: "203.0.113.7/32", source: "auto", reason: "Automatic", created_at: "2026-12-01T11:00:00Z", expires_at: "2026-12-01T13:00:00Z", lifted_at: null };
  assert.equal(blockView(row, now).live, true);
  assert.equal(blockView(row, now).target, "203.0.113.7");
  assert.equal(blockView({ ...row, target: "192.0.2.0/24" }, now).target, "192.0.2.0/24");
  assert.equal(blockView({ ...row, expires_at: "2026-12-01T11:30:00Z" }, now).live, false);
  assert.equal(blockView({ ...row, lifted_at: "2026-12-01T11:10:00Z" }, now).live, false);
  assert.equal(blockView({ ...row, expires_at: null }, now).live, true);
});

test("the forms take only what they offer", () => {
  assert.equal(blockMinutes("60"), 60);
  assert.equal(blockMinutes("forever"), null);
  assert.equal(blockMinutes("99999999"), undefined);
  assert.equal(liftHours("168"), 168);
  assert.equal(liftHours("1"), undefined);
  assert.equal(cleanDeviceId("dev_AbC123-xyz"), "dev_AbC123-xyz");
  assert.equal(cleanDeviceId("short"), null);
  assert.equal(cleanDeviceId("has space in it"), null);
  assert.equal(cleanReason("  a\nscraper\u0000 here  "), "a scraper here");
  assert.equal(cleanReason("x".repeat(300)).length, 200);
});

describe("refusedDevice", () => {
  it("reads the device id of an accounts per browser refusal", () => {
    assert.equal(refusedDevice("sign_up_refused", "Up to 3 accounts per browser. Device AbCdEfGhIjKlMnOpQrStUv"), "AbCdEfGhIjKlMnOpQrStUv");
    assert.equal(refusedDevice("sign_up_refused", "One account per device. Device AbCdEfGhIjKlMnOpQrStUv"), "AbCdEfGhIjKlMnOpQrStUv");
  });
  it("is null for anything else", () => {
    assert.equal(refusedDevice("sign_up_refused", "Accounts per address a day"), null);
    assert.equal(refusedDevice("rate_limited", "Device AbCdEfGhIjKlMnOpQrStUv"), null);
    assert.equal(refusedDevice("sign_up_refused", null), null);
  });
});
