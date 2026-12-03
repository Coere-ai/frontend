import assert from "node:assert/strict";
import { test } from "node:test";

import { parseInstallPing, parseVouch } from "./install-ping";

const NOW = Date.UTC(2026, 11, 3, 12);
const MIN = 60_000;
const DAY = 86_400_000;
const idAt = (ms: number) => {
  const hex = ms.toString(16).padStart(12, "0");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-7d3e-9b1a-4f0c2d8e6a15`;
};
const ping = (at: number, reason = "install") => ({ installId: idAt(at), version: "4.1.0", lang: "en-US", reason });

test("a ping from a computer whose clock runs fast is taken", () => {
  assert.deepEqual(parseInstallPing(ping(NOW + 15 * MIN), NOW), { installId: idAt(NOW + 15 * MIN), version: "4.1.0", lang: "en-us", reason: "install" });
  assert.notEqual(parseInstallPing(ping(NOW + DAY), NOW), null);
  assert.notEqual(parseInstallPing(ping(NOW + 15 * MIN, "update"), NOW), null);
  assert.equal(parseInstallPing(ping(NOW + DAY + 1), NOW), null, "more than a day ahead");
  assert.equal(parseInstallPing(ping(NOW + DAY + 1, "update"), NOW), null);
});

test("a new install's ping may be up to 30 days late; an update's any time since 2026", () => {
  assert.notEqual(parseInstallPing(ping(NOW - 30 * DAY), NOW), null);
  assert.equal(parseInstallPing(ping(NOW - 30 * DAY - 1), NOW), null);
  assert.notEqual(parseInstallPing(ping(Date.UTC(2026, 0, 1), "update"), NOW), null);
  assert.equal(parseInstallPing(ping(Date.UTC(2025, 11, 31), "update"), NOW), null);
});

test("the ping holds exactly its four fields", () => {
  assert.equal(parseInstallPing({ ...ping(NOW), extra: 1 }, NOW), null);
  assert.equal(parseInstallPing({ ...ping(NOW), reason: "hello" }, NOW), null, "the route takes no vouch");
  assert.equal(parseInstallPing({ ...ping(NOW), version: "4.x" }, NOW), null);
  assert.equal(parseInstallPing({ ...ping(NOW), lang: "en_US" }, NOW), null);
});

test("an id coere.hello named passes in the update ping's window", () => {
  assert.deepEqual(parseVouch(idAt(NOW - 3 * DAY), "4.1.0", NOW), { installId: idAt(NOW - 3 * DAY), version: "4.1.0" });
  assert.deepEqual(parseVouch(idAt(NOW + 15 * MIN), "not a version", NOW), { installId: idAt(NOW + 15 * MIN), version: null });
  assert.equal(parseVouch(idAt(Date.UTC(2025, 11, 31)), "4.1.0", NOW), null);
  assert.equal(parseVouch(idAt(NOW + DAY + 1), "4.1.0", NOW), null);
  assert.equal(parseVouch("not an id", "4.1.0", NOW), null);
});
