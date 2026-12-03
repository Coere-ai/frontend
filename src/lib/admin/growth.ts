import "server-only";

import { supabase } from "@/lib/supabase";

import { growthDates, type GrowthGrain, type GrowthRange } from "./growth-range";
import {
  toAiBreakdown,
  toFunnel,
  toGrowthSeries,
  toGrowthSummary,
  toReferralRows,
  toSources,
  toTimings,
  type AiBreakdownRow,
  type FunnelStep,
  type GrowthPoint,
  type GrowthSummary,
  type ReferralRow,
  type ReferralStatus,
  type SourceRow,
  type TimingRow,
} from "./growth-rows";

/**
 * /admin/growth's data (docs/accounts.md 17): one call per reader of
 * migration 20261210000000_growth, all aggregated in the database. Before
 * the migration (PGRST202, or 42P01 for a table) it answers needsMigration
 * and empty figures, and the page says migration 14 is needed.
 */

/** The one supabase-js call these make, narrowed so a test can stand in for it. */
export interface GrowthDb {
  rpc(fn: string, args?: Record<string, unknown>): PromiseLike<{ data: unknown; error: { code?: string } | null }>;
}

const MISSING = new Set(["PGRST202", "42P01", "42883", "PGRST205"]);
export const isMissing = (e: { code?: string } | null | undefined): boolean => MISSING.has(e?.code ?? "");

/** Thrown with the reader's name and the error's code only, which names no person. */
export function failed(fn: string, e: { code?: string }): Error {
  return new Error(`${fn} failed (${e.code ?? "unknown"})`);
}

export interface GrowthPayload {
  range: GrowthRange;
  grain: GrowthGrain;
  summary: GrowthSummary;
  series: GrowthPoint[];
  sources: SourceRow[];
  funnel: FunnelStep[];
  timings: TimingRow[];
  aiBreakdown: AiBreakdownRow[];
  needsMigration: boolean;
}

export async function loadGrowth(range: GrowthRange, db: GrowthDb = supabase(), now = Date.now()): Promise<GrowthPayload> {
  const d = growthDates(range, now);
  const args = { p_from: d.from, p_to: d.to };
  const [summary, series, sources, funnel, timings] = await Promise.all([
    db.rpc("admin_growth_summary", args),
    db.rpc("admin_growth_series", { ...args, p_grain: d.grain }),
    db.rpc("admin_growth_sources", args),
    db.rpc("admin_growth_funnel", args),
    db.rpc("admin_growth_timings", args),
  ]);
  const answers = { admin_growth_summary: summary, admin_growth_series: series, admin_growth_sources: sources, admin_growth_funnel: funnel, admin_growth_timings: timings };
  if (Object.values(answers).some((a) => isMissing(a.error))) {
    return { range, grain: d.grain, summary: toGrowthSummary({ from: d.from ?? d.to, to: d.to }), series: [], sources: [], funnel: [], timings: [], aiBreakdown: [], needsMigration: true };
  }
  for (const [fn, a] of Object.entries(answers)) if (a.error) throw failed(fn, a.error);
  const s = toGrowthSummary(summary.data);
  const t = toTimings(timings.data as Record<string, unknown>[]);
  // The AI split of the feature counts, from the activity readers (held to 400 days, as they are).
  const breakdown = await db.rpc("admin_activity_breakdown", { p_from: s.from, p_to: s.to, p_grain: "all" });
  if (breakdown.error && !isMissing(breakdown.error)) throw failed("admin_activity_breakdown", breakdown.error);
  return {
    range,
    grain: d.grain,
    summary: s,
    series: toGrowthSeries(series.data as Record<string, unknown>[]),
    sources: toSources(sources.data as Record<string, unknown>[]),
    funnel: toFunnel(funnel.data as Record<string, unknown>[]),
    timings: t,
    aiBreakdown: toAiBreakdown(breakdown.error ? [] : (breakdown.data as Record<string, unknown>[]), t),
    needsMigration: false,
  };
}

export const REFERRALS_PAGE = 50;

export interface ReferralsPage {
  rows: ReferralRow[];
  /** The id to pass as `before` for the next page, or null at the end. */
  next: number | null;
  needsMigration: boolean;
}

/** The admin referral list, newest first, 50 a page. */
export async function loadReferrals(status: ReferralStatus | null, before: number | null, db: GrowthDb = supabase()): Promise<ReferralsPage> {
  const { data, error } = await db.rpc("admin_growth_referrals", { p_status: status, p_before: before, p_limit: REFERRALS_PAGE + 1 });
  if (isMissing(error)) return { rows: [], next: null, needsMigration: true };
  if (error) throw failed("admin_growth_referrals", error);
  const all = toReferralRows(data as Record<string, unknown>[]);
  const rows = all.slice(0, REFERRALS_PAGE);
  return { rows, next: all.length > REFERRALS_PAGE ? rows[rows.length - 1]?.id ?? null : null, needsMigration: false };
}
