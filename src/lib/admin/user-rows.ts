import type { PersonActivity } from "./activity";
import { num } from "./totals";
import type { PersonRow, PlanRow, UserRow } from "./types";

/**
 * The Users table, put together from the rows of six tables the loader
 * reads apart (PostgREST cannot join tables that share only a user id).
 * Pure, so the tests pin how each column is filled and what a missing row
 * reads as.
 */

export interface ProfileRow {
  id: string;
  username: string | null;
  plan_id: string;
  status: string;
  created_at: string;
  last_seen_at: string | null;
  monthly_limit_micros?: number | string | null;
  lifetime_limit_micros?: number | string | null;
  daily_limit_micros?: number | string | null;
  first_build_limit_micros?: number | string | null;
  first_build_at?: string | null;
}

export interface UserParts {
  members: { user_id: string; org_id: string; role: string; org_name: string | null }[];
  /** One entry per live device; revoked ones are left out by the query. */
  devices: { user_id: string }[];
  month: { user_id: string; requests: unknown; cost_micros: unknown }[];
  totals: { user_id: string; tokens_saved: unknown; cost_micros: unknown }[];
  files: { user_id: string; bytes: unknown }[];
}

/** A nullable bigint column: null stays null, anything else is a number. */
export const numOrNull = (v: unknown): number | null => (v === null || v === undefined || v === "" ? null : num(v));

export function joinUsers(profiles: readonly ProfileRow[], parts: UserParts): UserRow[] {
  const byUser = <T extends { user_id: string }>(rows: readonly T[]) => new Map(rows.map((r) => [r.user_id, r]));
  const members = byUser(parts.members);
  const month = byUser(parts.month);
  const totals = byUser(parts.totals);
  const files = byUser(parts.files);
  const devices = new Map<string, number>();
  for (const d of parts.devices) devices.set(d.user_id, (devices.get(d.user_id) ?? 0) + 1);

  return profiles.map((p) => {
    const m = members.get(p.id);
    return {
      id: p.id,
      username: p.username,
      plan: p.plan_id,
      status: p.status,
      org: m ? { id: m.org_id, name: m.org_name ?? "An organization", role: m.role } : null,
      createdAt: p.created_at,
      lastSeenAt: p.last_seen_at,
      devices: devices.get(p.id) ?? 0,
      monthCostMicros: num(month.get(p.id)?.cost_micros),
      monthRequests: num(month.get(p.id)?.requests),
      lifetimeCostMicros: num(totals.get(p.id)?.cost_micros),
      monthlyLimitMicros: numOrNull(p.monthly_limit_micros),
      lifetimeLimitMicros: numOrNull(p.lifetime_limit_micros),
      dailyLimitMicros: numOrNull(p.daily_limit_micros),
      firstBuildLimitMicros: numOrNull(p.first_build_limit_micros),
      firstBuildAt: p.first_build_at ?? null,
      tokensSaved: num(totals.get(p.id)?.tokens_saved),
      memoryBytes: num(files.get(p.id)?.bytes),
    };
  });
}

/**
 * A page of the Users table: each account's row with its activity from
 * admin_people, in the page's order. Before the migration there is no
 * activity (ready false): the numbers read zero and the spend column is the
 * lifetime cost. The display name and the usage statistics choice come from
 * the profile; a profile from before the activity migration shares.
 */
export function withActivity(
  rows: readonly UserRow[],
  profiles: readonly { id: string; display_name?: string | null; share_usage?: boolean | null }[],
  activity: readonly PersonActivity[],
  ready: boolean,
): PersonRow[] {
  const byId = new Map(activity.map((a) => [a.id, a]));
  const profile = new Map(profiles.map((p) => [p.id, p]));
  return rows.map((r) => {
    const a = byId.get(r.id);
    const p = profile.get(r.id);
    return {
      ...r,
      displayName: p?.display_name ?? null,
      shareUsage: p?.share_usage !== false,
      chatsSaved: ready ? (a?.chatsSaved ?? 0) : 0,
      memorySent: ready ? (a?.memorySent ?? 0) : 0,
      tokensSent: ready ? (a?.tokensSent ?? 0) : 0,
      aiTokens: ready ? (a?.aiTokens ?? 0) : 0,
      periodCostMicros: ready ? (a?.periodCostMicros ?? 0) : r.lifetimeCostMicros,
    };
  });
}

/** The plans table as the forms show it. */
export function toPlans(
  rows: readonly { id: string; name: string; monthly_limit_micros: unknown; lifetime_limit_micros?: unknown; daily_limit_micros?: unknown; first_build_limit_micros?: unknown }[],
): PlanRow[] {
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    monthlyLimitMicros: num(r.monthly_limit_micros),
    lifetimeLimitMicros: numOrNull(r.lifetime_limit_micros),
    dailyLimitMicros: numOrNull(r.daily_limit_micros),
    firstBuildLimitMicros: num(r.first_build_limit_micros),
  }));
}

/** The first day of this month in UTC, as usage_monthly keys it. */
export function monthKey(now: number = Date.now()): string {
  const d = new Date(now);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1)).toISOString().slice(0, 10);
}
