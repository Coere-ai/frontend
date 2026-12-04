import assert from "node:assert/strict";
import { test } from "node:test";

import { readDevelopers, type DevelopersDb } from "./developers";

/** A stand in for supabase-js that answers one read and keeps the ids it was asked about. */
function dbAnswering(answer: { data: unknown; error: { code?: string } | null }, asked: string[][] = []): DevelopersDb {
  return {
    from: () => ({
      select: () => ({
        eq: () => ({
          in: (_column, values) => {
            asked.push(values);
            return Promise.resolve(answer);
          },
        }),
      }),
    }),
  };
}

test("the developer accounts among the ids", async () => {
  const asked: string[][] = [];
  const got = await readDevelopers(dbAnswering({ data: [{ id: "u2" }], error: null }, asked), ["u1", "u2"]);
  assert.deepEqual([...(got ?? [])], ["u2"]);
  assert.deepEqual(asked, [["u1", "u2"]]);
});

test("no ids asks nothing", async () => {
  const asked: string[][] = [];
  assert.deepEqual([...((await readDevelopers(dbAnswering({ data: [], error: null }, asked), [])) ?? [])], []);
  assert.equal(asked.length, 0);
});

test("a database from before the migration answers null", async () => {
  assert.equal(await readDevelopers(dbAnswering({ data: null, error: { code: "42703" } }), ["u1"]), null);
});

test("any other failure throws", async () => {
  await assert.rejects(() => readDevelopers(dbAnswering({ data: null, error: { code: "57014" } }), ["u1"]));
});
