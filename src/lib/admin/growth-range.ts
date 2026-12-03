/**
 * The Growth and Retention pages' range picker (docs/accounts.md 9). Its
 * own type, since these pages also offer "All time", which the activity
 * range (RangeKey) does not. Pure.
 */

export const GROWTH_RANGES = ["7d", "30d", "90d", "12m", "all"] as const;
export type GrowthRange = (typeof GROWTH_RANGES)[number];
export type GrowthGrain = "day" | "week" | "month";

export const DEFAULT_GROWTH_RANGE: GrowthRange = "30d";

export const GROWTH_RANGE_LABEL: Record<GrowthRange, string> = {
  "7d": "7 days",
  "30d": "30 days",
  "90d": "90 days",
  "12m": "12 months",
  all: "All time",
};

const DAYS: Record<Exclude<GrowthRange, "all">, number> = { "7d": 7, "30d": 30, "90d": 90, "12m": 365 };
const DAY_MS = 86_400_000;

export function readGrowthRange(raw: string | null | undefined): GrowthRange {
  return (GROWTH_RANGES as readonly string[]).includes(raw ?? "") ? (raw as GrowthRange) : DEFAULT_GROWTH_RANGE;
}

/** Days for the shorter ranges, weeks for a year, months for all time. */
export function growthGrain(range: GrowthRange): GrowthGrain {
  return range === "12m" ? "week" : range === "all" ? "month" : "day";
}

export interface GrowthDates {
  range: GrowthRange;
  /** The first UTC day, both ends included. Null for all time: the readers start at the first account's day. */
  from: string | null;
  to: string;
  grain: GrowthGrain;
}

export function growthDates(range: GrowthRange, now: number = Date.now()): GrowthDates {
  const to = Math.floor(now / DAY_MS) * DAY_MS;
  const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
  return {
    range,
    from: range === "all" ? null : iso(to - (DAYS[range] - 1) * DAY_MS),
    to: iso(to),
    grain: growthGrain(range),
  };
}

/** The cohort grid's weeks: 8, 12 or 26. */
export const COHORT_WEEKS = [8, 12, 26] as const;
export function readCohortWeeks(raw: string | null | undefined): number {
  const n = Number(raw);
  return (COHORT_WEEKS as readonly number[]).includes(n) ? n : 12;
}
