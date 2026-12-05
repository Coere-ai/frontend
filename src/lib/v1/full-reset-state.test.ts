import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { backupHeld, readFullReset, type FullResetDb } from "./full-reset-state";

/** A stand in for the profiles reads, answering by the columns asked for. */
function db(rows: Record<string, unknown>, error: Record<string, unknown> = {}): FullResetDb {
  return {
    from: () => ({
      select: (columns: string) => ({ eq: () => ({ maybeSingle: async () => ({ data: rows[columns] ?? null, error: error[columns] ?? null }) }) }),
    }),
  } as unknown as FullResetDb;
}

const FULL = "full_reset_at, full_reset_applied_at";
const MEMORY = "memory_reset_at, memory_reset_applied_at";

describe("the full reset as the server reads it", () => {
  test("answers each time as a JavaScript ISO time, to the millisecond", async () => {
    const r = await readFullReset(db({ [FULL]: { full_reset_at: "2026-12-05T10:00:00.123456+00:00", full_reset_applied_at: null } }), "u");
    assert.deepEqual(r, { at: "2026-12-05T10:00:00.123Z", appliedAt: null });
  });

  test("no reset on a database before the migration, a failed read or no row, so the account still answers", async () => {
    for (const d of [db({}, { [FULL]: { code: "42703" } }), db({}), db({ [FULL]: "x" }), { from: () => { throw new Error("down"); } } as unknown as FullResetDb]) {
      assert.deepEqual(await readFullReset(d, "u"), { at: null, appliedAt: null });
    }
  });
});

describe("a backup while a reset waits", () => {
  const waiting = { full_reset_at: "2026-12-05T10:00:00Z", full_reset_applied_at: null };
  const applied = { full_reset_at: "2026-12-05T10:00:00Z", full_reset_applied_at: "2026-12-05T10:01:00Z" };
  const memoryWaiting = { memory_reset_at: "2026-12-05T09:00:00Z", memory_reset_applied_at: null };

  test("is held while Reset everything waits, and goes once it is applied", async () => {
    assert.equal(await backupHeld(db({ [FULL]: waiting }), "u"), true);
    assert.equal(await backupHeld(db({ [FULL]: applied }), "u"), false);
  });

  test("is held while Reset memory waits, as before", async () => {
    assert.equal(await backupHeld(db({ [MEMORY]: memoryWaiting, [FULL]: applied }), "u"), true);
  });

  test("goes on a database before either migration: Reset memory's read does not fail because the new columns are missing", async () => {
    assert.equal(await backupHeld(db({}, { [FULL]: { code: "42703" }, [MEMORY]: { code: "42703" } }), "u"), false);
    assert.equal(await backupHeld(db({ [MEMORY]: memoryWaiting }, { [FULL]: { code: "42703" } }), "u"), true);
  });
});
