/**
 * An account's full reset as the server keeps it (migration
 * 20261214000000_full_reset): profiles.full_reset_at, when an admin last
 * reset everything of it, and profiles.full_reset_applied_at, when the
 * extension said it applied it. Read apart from everything else, Reset
 * memory's columns included, so a database without these columns (42703),
 * or any failed read, answers no reset and never fails the caller:
 * GET /api/v1/account must answer, and a backup must go on as before the
 * migration.
 *
 * `at` is answered as a JavaScript ISO time, to the millisecond, which is
 * what the extension sends back (full_reset_applied compares to the
 * millisecond).
 */

import { readMemoryReset, resetWaiting, type MemoryResetDb, type MemoryResetRead } from "./memory-reset-state";

/** The one supabase-js chain this reads, narrowed so a test can stand in for it. */
export interface FullResetDb {
  from(table: "profiles"): {
    select(columns: "full_reset_at, full_reset_applied_at"): {
      eq(column: "id", value: string): { maybeSingle(): PromiseLike<{ data: unknown; error: unknown }> };
    };
  };
}

export type FullResetRead = MemoryResetRead;

const NONE: FullResetRead = { at: null, appliedAt: null };

/** A timestamptz from PostgREST as a JavaScript ISO time, or null. */
function iso(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const ms = Date.parse(v);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}

export async function readFullReset(db: FullResetDb, userId: string): Promise<FullResetRead> {
  try {
    const { data, error } = await db.from("profiles").select("full_reset_at, full_reset_applied_at").eq("id", userId).maybeSingle();
    if (error || typeof data !== "object" || data === null) return NONE;
    const row = data as { full_reset_at?: unknown; full_reset_applied_at?: unknown };
    return { at: iso(row.full_reset_at), appliedAt: iso(row.full_reset_applied_at) };
  } catch {
    return NONE;
  }
}

/**
 * True while either reset waits for the extension: Reset memory or Reset
 * everything. A backup upload or commit is refused then (409 refused,
 * reason memory_reset, the line the extension already reads), so a push
 * already under way never stores the old memory again.
 */
export async function backupHeld(db: unknown, userId: string): Promise<boolean> {
  const [memory, full] = await Promise.all([readMemoryReset(db as MemoryResetDb, userId), readFullReset(db as FullResetDb, userId)]);
  return resetWaiting(memory) || resetWaiting(full);
}
