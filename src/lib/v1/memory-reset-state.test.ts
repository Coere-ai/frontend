import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { readMemoryReset, readResetAck, resetWaiting, type MemoryResetDb } from "./memory-reset-state";

/** A stand in for the one profiles read, answering `row` or `error`. */
function db(row: unknown, error: unknown = null): MemoryResetDb {
  return { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: row, error }) }) }) }) };
}

describe("the reset as the server reads it", () => {
  test("answers each time as a JavaScript ISO time, to the millisecond", async () => {
    const r = await readMemoryReset(db({ memory_reset_at: "2026-12-04T10:00:00.123456+00:00", memory_reset_applied_at: null }), "u");
    assert.deepEqual(r, { at: "2026-12-04T10:00:00.123Z", appliedAt: null });
    assert.equal(resetWaiting(r), true);
    const applied = await readMemoryReset(db({ memory_reset_at: "2026-12-04T10:00:00+00:00", memory_reset_applied_at: "2026-12-04T10:05:00+00:00" }), "u");
    assert.equal(resetWaiting(applied), false);
  });

  test("no reset on a database before the migration, a failed read or no row, so the account still answers", async () => {
    for (const d of [db(null, { code: "42703" }), db(null), db("x"), { from: () => { throw new Error("down"); } } as unknown as MemoryResetDb]) {
      const r = await readMemoryReset(d, "u");
      assert.deepEqual(r, { at: null, appliedAt: null });
      assert.equal(resetWaiting(r), false);
    }
  });
});

describe("the extension's word that it applied a reset", () => {
  test("takes exactly { appliedAt } with an ISO time", () => {
    assert.equal(readResetAck({ appliedAt: "2026-12-04T10:00:00.123Z" }), "2026-12-04T10:00:00.123Z");
    assert.equal(readResetAck({ appliedAt: "2026-12-04T10:00:00+00:00" }), "2026-12-04T10:00:00.000Z");
  });

  test("refuses anything else", () => {
    for (const b of [null, [], "x", {}, { appliedAt: 5 }, { appliedAt: "yesterday" }, { appliedAt: "2026-12-04" }, { appliedAt: "2026-12-04T10:00:00.123Z", more: 1 }, { at: "2026-12-04T10:00:00.123Z" }, { appliedAt: `2026-12-04T10:00:00.${"1".repeat(40)}Z` }]) {
      assert.equal(readResetAck(b), null, JSON.stringify(b));
    }
  });
});
