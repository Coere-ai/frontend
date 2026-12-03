/**
 * How the Growth and Retention pages write their figures: shares, growth
 * in words, hours, timings, bucket names, and the few sums the charts draw
 * that the readers do not answer. Pure, so the tests pin every sentence.
 */

import type { GrowthGrain } from "./growth-range";
import type { GrowthPoint, MeasureKind, TimingRow } from "./growth-rows";
import type { Cohort, RetentionWeek } from "./retention-rows";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** A share as a whole percent: "12%", "under 1%", or `none` when there is nothing to divide by. */
export function pct(share: number | null | undefined, none = "None yet"): string {
  if (share === null || share === undefined || !Number.isFinite(share)) return none;
  if (share > 0 && share < 0.005) return "under 1%";
  return `${Math.round(share * 100)}%`;
}

/** A growth rate signed for a tile: "+12%", "−12%" (a minus sign), "0%", or `none`. */
export function signedPct(growth: number | null | undefined, none = "None"): string {
  if (growth === null || growth === undefined || !Number.isFinite(growth)) return none;
  const p = Math.round(growth * 100);
  if (p === 0) return "0%";
  return `${p > 0 ? "+" : "−"}${Math.abs(p)}%`;
}

/** The tone a growth rate gives a tile's line. */
export function growthTone(growth: number | null | undefined): "up" | "down" | "flat" {
  if (growth === null || growth === undefined || !Number.isFinite(growth)) return "flat";
  const p = Math.round(growth * 100);
  return p > 0 ? "up" : p < 0 ? "down" : "flat";
}

/**
 * A growth rate in words against a named period: "Up 12% on the week
 * before", "Down 4% on the week before", "Level with the week before".
 * `none` when there is nothing before to compare with.
 */
export function growthWords(growth: number | null | undefined, period: string, none: string): string {
  if (growth === null || growth === undefined || !Number.isFinite(growth)) return none;
  const p = Math.round(growth * 100);
  if (p === 0) return `Level with ${period}`;
  return `${p > 0 ? "Up" : "Down"} ${Math.abs(p)}% on ${period}`;
}

/** Seconds as hours a person reads: "45 minutes", "3.5 hours", "1,204 hours". */
export function hoursText(seconds: number): string {
  const s = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  if (s < 3600) {
    const m = Math.round(s / 60);
    return `${m} ${m === 1 ? "minute" : "minutes"}`;
  }
  const h = s / 3600;
  if (h < 100) {
    const one = Math.round(h * 10) / 10;
    return `${one} ${one === 1 ? "hour" : "hours"}`;
  }
  return `${Math.round(h).toLocaleString("en-US")} hours`;
}

/** A duration in ms for a timing table: "850 ms", "1.4 s", "12 s", "2.5 min". "None" for no runs. */
export function msText(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms)) return "None";
  const v = Math.max(0, ms);
  if (v < 1000) return `${Math.round(v)} ms`;
  if (v < 10_000) return `${Math.round(v / 100) / 10} s`;
  if (v < 60_000) return `${Math.round(v / 1000)} s`;
  return `${Math.round(v / 6000) / 10} min`;
}

/** Days with one decimal under ten: "0.5 days", "1 day", "42 days". "None yet" for none. */
export function daysText(days: number | null | undefined): string {
  if (days === null || days === undefined || !Number.isFinite(days)) return "None yet";
  const v = Math.max(0, days);
  const shown = v < 10 ? Math.round(v * 10) / 10 : Math.round(v);
  return `${shown.toLocaleString("en-US")} ${shown === 1 ? "day" : "days"}`;
}

/** Hours to a first memory: "40 minutes", "6.5 hours", "3.2 days". */
export function waitText(hours: number | null | undefined): string {
  if (hours === null || hours === undefined || !Number.isFinite(hours)) return "None yet";
  if (hours < 48) return hoursText(hours * 3600);
  return daysText(hours / 24);
}

/** A ratio with two places: "0.08", or `none`. */
export function ratioText(n: number | null | undefined, none = "None yet"): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return none;
  return n.toFixed(2);
}

/** "2026-11-01" as "November 2026". */
export function monthName(isoDay: string): string {
  const m = Number(isoDay.slice(5, 7));
  if (!m) return "";
  return `${MONTH_NAMES[m - 1]} ${isoDay.slice(0, 4)}`;
}

/** A bucket's name in a tooltip or a table: "Dec 3", "Week of Dec 1", "Dec 2026". */
export function bucketLabel(bucket: string, grain: GrowthGrain): string {
  const m = MONTHS[Number(bucket.slice(5, 7)) - 1] ?? "";
  const d = Number(bucket.slice(8, 10));
  if (grain === "month") return `${m} ${bucket.slice(0, 4)}`;
  if (grain === "week") return `Week of ${m} ${d}`;
  return `${m} ${d}`;
}

/** A bucket's axis tick: "12/3" for a day or a week, "Dec" for a month, with the year on January. */
export function bucketTick(bucket: string, grain: GrowthGrain): string {
  const month = Number(bucket.slice(5, 7));
  if (grain === "month") return month === 1 ? bucket.slice(0, 4) : (MONTHS[month - 1] ?? "");
  return `${month}/${Number(bucket.slice(8, 10))}`;
}

/** The words for one bucket of a grain: "day", "week", "month". */
export const GRAIN_WORD: Record<GrowthGrain, string> = { day: "day", week: "week", month: "month" };

/** A sum over the series. */
export function sumOf(series: readonly GrowthPoint[], pick: (p: GrowthPoint) => number): number {
  return series.reduce((s, p) => s + (pick(p) || 0), 0);
}

/**
 * AI cost per seen and per active account in each bucket, in micro
 * dollars. Active is DAU for a day, WAU for a week and MAU for a month,
 * so both divide by people of the bucket's own length. Zero where no one
 * was counted.
 */
export function costPerAccount(series: readonly GrowthPoint[], grain: GrowthGrain): { bucket: string; perSeen: number; perActive: number }[] {
  return series.map((p) => {
    const active = grain === "day" ? p.dau : grain === "week" ? p.wau : p.mau;
    return { bucket: p.bucket, perSeen: p.seen > 0 ? Math.round(p.aiCostMicros / p.seen) : 0, perActive: active > 0 ? Math.round(p.aiCostMicros / active) : 0 };
  });
}

/** The DAU/MAU share at each bucket's last day, as a fraction; 0 where MAU is 0. */
export function stickiness(series: readonly GrowthPoint[]): number[] {
  return series.map((p) => (p.mau > 0 ? Math.round((p.dau / p.mau) * 1e4) / 1e4 : 0));
}

/** The timing kinds in the order the table lists them. */
export const TIMING_ORDER: MeasureKind[] = ["chat_save", "extract_all", "memory_build", "context_import", "transfer"];

/** The rows for every AI together, in table order. Kinds with no row are left out. */
export function timingsForAll(rows: readonly TimingRow[]): TimingRow[] {
  const all = rows.filter((r) => r.ai === "all");
  return TIMING_ORDER.map((k) => all.find((r) => r.kind === k)).filter((r): r is TimingRow => Boolean(r));
}

/** How many weeks the widest cohort reaches, so the grid's columns line up. */
export function cohortWidth(cohorts: readonly Cohort[]): number {
  return Math.max(0, ...cohorts.map((c) => c.active.length));
}

/**
 * The range's joins, each kind of leave and the net changes, summed over
 * the weeks, for the line under the chart.
 */
export function weeklyTotals(weeks: readonly RetentionWeek[]) {
  const sum = (pick: (w: RetentionWeek) => number) => weeks.reduce((s, w) => s + (pick(w) || 0), 0);
  return {
    joins: sum((w) => w.joins),
    deleted: sum((w) => w.deleted),
    uninstalled: sum((w) => w.uninstalled),
    wentInactive: sum((w) => w.wentInactive),
    resurrected: sum((w) => w.resurrected),
    netAccounts: sum((w) => w.netAccounts),
    netActive: sum((w) => w.netActive),
  };
}

/** A signed count for a net change: "+12", "−3" (a minus sign), "0". */
export function signedCount(n: number): string {
  const v = Math.round(Number.isFinite(n) ? n : 0);
  if (v === 0) return "0";
  return `${v > 0 ? "+" : "−"}${Math.abs(v).toLocaleString("en-US")}`;
}

/**
 * Drops the rows before anything happened: a range that reaches back past
 * the first account would otherwise open its charts on weeks of zeros.
 * Rows from the first one with something in it on are kept, zeros and all.
 */
export function trimLeading<T>(rows: readonly T[], empty: (row: T) => boolean): T[] {
  const first = rows.findIndex((r) => !empty(r));
  return first < 0 ? [] : rows.slice(first);
}

/** A Growth bucket with nothing in it at all. */
export const quietPoint = (p: GrowthPoint): boolean =>
  Object.entries(p).every(([k, v]) => k === "bucket" || v === 0);

/** A Retention week with nothing in it at all. */
export const quietWeek = (w: RetentionWeek): boolean =>
  Object.entries(w).every(([k, v]) => k === "week" || v === 0 || v === null);
