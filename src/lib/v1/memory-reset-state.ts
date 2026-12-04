/**
 * An account's memory reset as the server keeps it (migration 16 section
 * M): profiles.memory_reset_at, when an admin last reset it, and
 * profiles.memory_reset_applied_at, when the extension said it applied it.
 * Read apart from everything else, so a database without the columns
 * (42703), or any failed read, answers no reset and never fails the
 * caller: GET /api/v1/account must answer, and a backup must go on as
 * before the migration.
 *
 * `at` is answered as a JavaScript ISO time, to the millisecond, which is
 * what the extension sends back (memory_reset_applied compares to the
 * millisecond).
 */

/** The one supabase-js chain this reads, narrowed so a test can stand in for it. */
export interface MemoryResetDb {
  from(table: "profiles"): {
    select(columns: "memory_reset_at, memory_reset_applied_at"): {
      eq(column: "id", value: string): { maybeSingle(): PromiseLike<{ data: unknown; error: unknown }> };
    };
  };
}

export interface MemoryResetRead {
  at: string | null;
  appliedAt: string | null;
}

const NONE: MemoryResetRead = { at: null, appliedAt: null };

/** A timestamptz from PostgREST as a JavaScript ISO time, or null. */
function iso(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const ms = Date.parse(v);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}

export async function readMemoryReset(db: MemoryResetDb, userId: string): Promise<MemoryResetRead> {
  try {
    const { data, error } = await db.from("profiles").select("memory_reset_at, memory_reset_applied_at").eq("id", userId).maybeSingle();
    if (error || typeof data !== "object" || data === null) return NONE;
    const row = data as { memory_reset_at?: unknown; memory_reset_applied_at?: unknown };
    return { at: iso(row.memory_reset_at), appliedAt: iso(row.memory_reset_applied_at) };
  } catch {
    return NONE;
  }
}

/**
 * True while a reset waits for the extension. A backup is refused then
 * (POST /api/v1/memory/upload and commit): a push already under way when
 * the admin pressed Reset memory would otherwise store the old memory
 * again, and the wiped extension would restore it.
 */
export const resetWaiting = (r: MemoryResetRead): boolean => r.at !== null && r.appliedAt === null;

/** The line a refused backup carries while a reset waits. */
export const RESET_WAITING_DETAIL = "Your memory was reset. Coere backs it up again once it starts over.";

/**
 * The body of POST /api/v1/account/memory/reset: exactly
 * `{ appliedAt: <ISO time> }`, the stamp the extension applied, as
 * GET /api/v1/account answered it. Its ISO time, or null for anything else.
 */
export function readResetAck(body: unknown): string | null {
  if (typeof body !== "object" || body === null || Array.isArray(body)) return null;
  const keys = Object.keys(body);
  const at = (body as { appliedAt?: unknown }).appliedAt;
  if (keys.length !== 1 || keys[0] !== "appliedAt" || typeof at !== "string" || at.length > 40) return null;
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|[+-]\d{2}:\d{2})$/.test(at)) return null;
  const ms = Date.parse(at);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}
