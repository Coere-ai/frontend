import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { PURGE_BATCH, PURGE_EVERY_MS, PURGE_MORE_MS, purger, type PurgeDb } from "./purge";

function fakeDb(answers: Array<{ data: unknown; error: { code?: string } | null }>) {
  const calls: Array<{ fn: string; args: unknown }> = [];
  const db: PurgeDb = {
    rpc(fn, args) {
      calls.push({ fn, args });
      return Promise.resolve(answers.shift() ?? { data: { ran: false }, error: null });
    },
  };
  return { db, calls };
}

describe("the retention purge", () => {
  it("asks for one bounded batch, then not again for a day", async () => {
    const p = purger();
    const { db, calls } = fakeDb([{ data: { ran: true, more: false }, error: null }]);
    await p.run(db, 1_000);
    await p.run(db, 1_000 + PURGE_EVERY_MS - 1);
    assert.deepEqual(calls, [{ fn: "purge_expired", args: { p_limit: PURGE_BATCH } }]);
    assert.ok(PURGE_BATCH <= 50_000);
    await p.run(db, 1_000 + PURGE_EVERY_MS);
    assert.equal(calls.length, 2);
  });

  it("asks again a minute later while the last batch left more", async () => {
    const p = purger();
    const { db, calls } = fakeDb([{ data: { ran: true, more: true }, error: null }]);
    await p.run(db, 0);
    assert.equal(p.due(PURGE_MORE_MS - 1), false);
    assert.equal(p.due(PURGE_MORE_MS), true);
    await p.run(db, PURGE_MORE_MS);
    assert.equal(calls.length, 2);
  });

  it("waits a day when the function is not there yet, and never throws", async () => {
    const p = purger();
    const { db } = fakeDb([{ data: null, error: { code: "PGRST202" } }]);
    await p.run(db, 0);
    assert.equal(p.due(PURGE_EVERY_MS - 1), false);
    const throwing: PurgeDb = { rpc: () => Promise.reject(new Error("network")) };
    await p.run(throwing, PURGE_EVERY_MS);
    assert.equal(p.due(PURGE_EVERY_MS + 1), false);
  });
});
