/**
 * The usage statistics choice on /account (docs/accounts.md 7, privacy/P4):
 * profiles.share_usage, from migration 20261126100000_activity. While it is
 * off, record_app_events stores and adds nothing for the account, and the
 * v4 extension stops sending everything but billing's memory_built. Billing
 * metering (usage_events and its rollups) is not a usage statistic and stays
 * for everyone.
 *
 * Delete my usage statistics removes the person's own rollups
 * (activity_daily_user, activity_user_hours, growth_active_days), cuts the person off the raw
 * feature counts (app_events keeps the numbers with no user or device, as
 * account deletion does), and zeroes the feature columns of user_totals. The
 * product wide rollups and the organization's totals name nobody and stay.
 *
 * Before the migration the choice reads On, as the database then counts for
 * everyone, and saving it answers a plain error.
 */

import { createHash } from "node:crypto";

import { signalsFromHeaders } from "@/lib/consent/consent";

/**
 * Whether a new account starts sharing usage statistics: yes, unless the
 * sign up carries Global Privacy Control (Sec-GPC: 1). The site puts the
 * answer in the new user's metadata, and the migration's trigger starts the
 * profile off from it.
 */
export function shareUsageAtSignUp(headers: Headers): boolean {
  return !signalsFromHeaders(headers).gpc;
}

export type DbError = { code?: string; message?: string };

/** The few supabase-js chains this file calls, narrowed so a test can stand in for them. */
export interface UsageDb {
  from(table: string): {
    select(columns: string): { eq(column: string, value: unknown): { maybeSingle(): PromiseLike<{ data: unknown; error: DbError | null }> } };
    update(values: Record<string, unknown>): { eq(column: string, value: unknown): PromiseLike<{ error: DbError | null }> };
    delete(): { eq(column: string, value: unknown): PromiseLike<{ error: DbError | null }> };
  };
}

/** PostgREST's and Postgres's answers for a table or column a migration has not made yet. */
const NOT_YET = new Set(["42P01", "PGRST205", "42703", "PGRST204"]);
export const notYet = (error: DbError | null | undefined): boolean => Boolean(error && NOT_YET.has(error.code ?? ""));

export type UsageChoice = {
  on: boolean;
  /** When the person last changed it, ISO, or null. */
  at: string | null;
  /** False before the migration: the switch shows On and cannot save. */
  ready: boolean;
};

export async function readUsageChoice(db: UsageDb, userId: string): Promise<UsageChoice> {
  try {
    const { data, error } = await db.from("profiles").select("share_usage, share_usage_at").eq("id", userId).maybeSingle();
    if (error || typeof data !== "object" || data === null) return { on: true, at: null, ready: false };
    const row = data as { share_usage?: unknown; share_usage_at?: unknown };
    return { on: row.share_usage !== false, at: typeof row.share_usage_at === "string" ? row.share_usage_at : null, ready: true };
  } catch {
    return { on: true, at: null, ready: false };
  }
}

export type Saved = { ok: true } | { ok: false; reason: "not_ready" | "unavailable" };

export async function saveUsageChoice(db: UsageDb, userId: string, on: boolean, now = Date.now()): Promise<Saved> {
  try {
    const { error } = await db.from("profiles").update({ share_usage: on, share_usage_at: new Date(now).toISOString() }).eq("id", userId);
    if (!error) return { ok: true };
    return { ok: false, reason: notYet(error) ? "not_ready" : "unavailable" };
  } catch {
    return { ok: false, reason: "unavailable" };
  }
}

/** The feature columns of user_totals. The spend and token columns are billing and stay. */
const FEATURE_TOTALS = { tokens_saved: 0, context_imports: 0, transfers: 0, extractions: 0, cori_chats: 0, action_runs: 0 };
const FEATURE_TOTALS_LATER = { chats_saved: 0, memory_sent: 0, tokens_sent: 0 };

/**
 * Removes what the usage statistics keep of one person. Each step is scoped
 * to their own id. A rollup table the migration has not made is skipped;
 * any other failure answers ok false, and a second press does the rest.
 */
export async function deleteUsageStatistics(db: UsageDb, userId: string): Promise<{ ok: boolean }> {
  try {
    // growth_active_days (migration 14) holds the days the person used a feature, for retention.
    for (const table of ["activity_daily_user", "activity_user_hours", "growth_active_days"]) {
      const { error } = await db.from(table).delete().eq("user_id", userId);
      if (error && !notYet(error)) return { ok: false };
    }
    const cut = await db.from("app_events").update({ user_id: null, device_id: null }).eq("user_id", userId);
    if (cut.error) return { ok: false };
    let totals = await db.from("user_totals").update({ ...FEATURE_TOTALS, ...FEATURE_TOTALS_LATER }).eq("user_id", userId);
    if (notYet(totals.error)) totals = await db.from("user_totals").update(FEATURE_TOTALS).eq("user_id", userId);
    return { ok: !totals.error };
  } catch {
    return { ok: false };
  }
}

/**
 * At most `limit` presses a UTC day per account, in this server instance's
 * memory. deleteAllowed puts it in front of the database's limit, and it is
 * all that holds when the database cannot answer.
 */
export function createDayLimiter(limit: number, now: () => number = Date.now) {
  const seen = new Map<string, { day: number; count: number }>();
  return {
    hit(key: string): boolean {
      const day = Math.floor(now() / 86_400_000);
      const w = seen.get(key);
      if (!w || w.day !== day) {
        if (seen.size > 10_000) for (const [k, v] of seen) if (v.day !== day) seen.delete(k);
        seen.set(key, { day, count: 1 });
        return limit >= 1;
      }
      w.count += 1;
      return w.count <= limit;
    },
  };
}

/** Presses of Delete my usage statistics a UTC day per account. */
export const DELETES_PER_DAY = 3;
export type DayLimiter = ReturnType<typeof createDayLimiter>;
export const deleteLimiter = createDayLimiter(DELETES_PER_DAY);

export type LimitRpc = (
  name: "hit_sign_up_limit",
  args: { p_hash: string; p_max: number; p_window_seconds: number },
) => PromiseLike<{ data: unknown; error: DbError | null }>;

/**
 * Whether one more Delete my usage statistics may run for `userId` today.
 * A delete cuts today's raw counts off the account, which frees the day's
 * room under record_app_events_capped, so the limit must hold across server
 * instances: a limit in one instance's memory let a script spread over cold
 * starts reset the cap again and again and add to the product wide totals.
 * It is kept in the database with hit_sign_up_limit (migration
 * 20261125000000_proxy_settle), the fixed window counter sign up uses, under
 * a key of its own: the SHA-256 of "usage-delete", the account id and the
 * UTC day, so each day starts fresh at midnight UTC and the row names no
 * one. The instance's own limit goes first and is all that holds when the
 * database cannot answer.
 */
export async function deleteAllowed(deps: { rpc: LimitRpc; limiter: DayLimiter; now?: () => number }, userId: string): Promise<boolean> {
  if (!deps.limiter.hit(userId)) return false;
  const day = new Date(deps.now?.() ?? Date.now()).toISOString().slice(0, 10);
  const key = createHash("sha256").update(`usage-delete:${userId}:${day}`).digest("hex");
  try {
    const { data, error } = await deps.rpc("hit_sign_up_limit", { p_hash: key, p_max: DELETES_PER_DAY, p_window_seconds: 86_400 });
    if (error) {
      console.error("usage delete limit failed", error.code ?? "");
      return true;
    }
    return data !== true;
  } catch {
    console.error("usage delete limit failed");
    return true;
  }
}
