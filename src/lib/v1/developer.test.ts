import assert from "node:assert/strict";
import { test } from "node:test";

import { readDeveloper, type DeveloperDb } from "./developer";

/** A stand in for supabase-js that answers one profiles read. */
function dbAnswering(answer: () => Promise<{ data: unknown; error: unknown }>): DeveloperDb {
  return { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: answer }) }) }) };
}

test("a developer account reads true", async () => {
  assert.equal(await readDeveloper(dbAnswering(async () => ({ data: { developer: true }, error: null })), "u1"), true);
});

test("an ordinary account reads false", async () => {
  assert.equal(await readDeveloper(dbAnswering(async () => ({ data: { developer: false }, error: null })), "u1"), false);
});

test("a database from before the column reads false and does not throw", async () => {
  assert.equal(await readDeveloper(dbAnswering(async () => ({ data: null, error: { code: "42703" } })), "u1"), false);
});

test("a read that throws reads false", async () => {
  assert.equal(await readDeveloper(dbAnswering(async () => Promise.reject(new Error("down"))), "u1"), false);
});

test("anything but true reads false", async () => {
  assert.equal(await readDeveloper(dbAnswering(async () => ({ data: { developer: "true" }, error: null })), "u1"), false);
  assert.equal(await readDeveloper(dbAnswering(async () => ({ data: null, error: null })), "u1"), false);
});
