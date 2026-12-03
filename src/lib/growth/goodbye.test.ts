import assert from "node:assert/strict";
import { test } from "node:test";

import { readGoodbye } from "./goodbye";

const ID = "0193a9a2-7c41-7d3e-9b1a-4f0c2d8e6a15";
const get = (o: Record<string, unknown>) => (name: string) => o[name];

test("the goodbye form takes an install id, one of six reasons and a short note", () => {
  assert.deepEqual(readGoodbye(get({ i: ID, reason: "slow", note: "  It felt\\nheavy\u0007 " })), { ok: true, installId: ID, reason: "slow", note: "It felt\\nheavy" });
  assert.deepEqual(readGoodbye(get({ i: ID, reason: "privacy", note: "" })), { ok: true, installId: ID, reason: "privacy", note: null });
  assert.equal((readGoodbye(get({ i: ID, reason: "other", note: "x".repeat(400) })) as { note: string }).note.length, 300);
  assert.deepEqual(readGoodbye(get({ i: "nope", reason: "slow" })), { ok: false, why: "install" });
  assert.deepEqual(readGoodbye(get({ i: ID, reason: "bored" })), { ok: false, why: "reason" });
});
