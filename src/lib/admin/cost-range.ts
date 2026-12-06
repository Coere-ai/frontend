import { dollars } from "@/lib/dashboard/format";

import type { DayPoint } from "./by-day";
import { modelLines, modelName, type CostRange, type ModelDayLine } from "./cost";
import { bucketLabel, bucketTick } from "./growth-view";

/**
 * What the Spending page's range picker means for the whole page: the
 * title, the days the Spent tile and the chart cover, what Spent is
 * compared with, and the chart's bucket size. Days are UTC, as the
 * database keys them. Pure, so the tests pin each range.
 */

const DAY_MS = 86_400_000;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const dayMs = (day: string) => Date.parse(`${day}T00:00:00Z`);
const todayMs = (now: number) => Math.floor(now / DAY_MS) * DAY_MS;

/** "Nov 10", with the year when it is not `now`'s. */
export function shortDay(day: string, now: number = Date.now()): string {
  const base = `${MONTHS[Number(day.slice(5, 7)) - 1] ?? ""} ${Number(day.slice(8, 10))}`;
  return day.slice(0, 4) === String(new Date(now).getUTCFullYear()) ? base : `${base}, ${day.slice(0, 4)}`;
}

/** The page title for a range: { main: "December", soft: "2026" } for this month, "Today", "Last 30 days" or "All time" otherwise. */
export function rangeTitle(range: CostRange, now: number = Date.now()): { main: string; soft?: string } {
  const d = new Date(now);
  if (range === "month") return { main: MONTH_NAMES[d.getUTCMonth()]!, soft: String(d.getUTCFullYear()) };
  if (range === "today") return { main: "Today", soft: shortDay(isoDay(now), now) };
  if (range === "30d") return { main: "Last 30 days" };
  return { main: "All time" };
}

/**
 * The UTC days a range covers, both ends included, and the days Spent is
 * compared with, or null where no comparison means anything. All time
 * starts at the first day with spend (today when there is none) and has
 * no comparison.
 */
export function rangeWindow(range: CostRange, firstSpendDay: string | null, now: number = Date.now()): { from: string; to: string; before: { from: string; to: string } | null } {
  const end = todayMs(now);
  const to = isoDay(end);
  const d = new Date(end);
  if (range === "today") return { from: to, to, before: { from: isoDay(end - DAY_MS), to: isoDay(end - DAY_MS) } };
  if (range === "30d") return { from: isoDay(end - 29 * DAY_MS), to, before: { from: isoDay(end - 59 * DAY_MS), to: isoDay(end - 30 * DAY_MS) } };
  if (range === "month") {
    const y = d.getUTCFullYear();
    const m = d.getUTCMonth();
    // The same days of last month: the 1st up to today's date, or the whole month when it is shorter.
    const lastLength = new Date(Date.UTC(y, m, 0)).getUTCDate();
    return { from: isoDay(Date.UTC(y, m, 1)), to, before: { from: isoDay(Date.UTC(y, m - 1, 1)), to: isoDay(Date.UTC(y, m - 1, Math.min(d.getUTCDate(), lastLength))) } };
  }
  return { from: firstSpendDay && firstSpendDay < to ? firstSpendDay : to, to, before: null };
}

/** Every UTC day from `from` to `to`, both included. */
export function daysBetween(from: string, to: string): string[] {
  const out: string[] = [];
  for (let t = dayMs(from), end = dayMs(to); t <= end; t += DAY_MS) out.push(isoDay(t));
  return out;
}

/** The first day with any spend, or null. */
export function firstSpendDay(days: readonly DayPoint[]): string | null {
  let first: string | null = null;
  for (const d of days) if (d.count > 0 && (first === null || d.date < first)) first = d.date;
  return first;
}

/** The sum of the days from `from` to `to`, both included. */
export function sumBetween(days: readonly DayPoint[], from: string, to: string): number {
  return days.reduce((s, d) => (d.date >= from && d.date <= to ? s + d.count : s), 0);
}

/** The Spent tile's figures: the range's spend, the spend it is compared with (null for none), and all time's first day of spend. */
export interface SpentFigures {
  micros: number;
  beforeMicros: number | null;
  firstDay: string | null;
}

export function spentFigures(range: CostRange, days: readonly DayPoint[], now: number = Date.now()): SpentFigures {
  const first = firstSpendDay(days);
  const w = rangeWindow(range, first, now);
  return { micros: sumBetween(days, w.from, w.to), beforeMicros: w.before ? sumBetween(days, w.before.from, w.before.to) : null, firstDay: range === "all" ? first : null };
}

/** Yesterday's whole spend, in place of a change: a part of today against all of yesterday means little. Nothing when there was none. */
export function yesterdayLine(micros: number): string | undefined {
  return micros > 0 ? `Yesterday ${dollars(micros)}` : undefined;
}

/** The words under Spent: what the change is against, or that there was none; for today, yesterday's spend; for all time, the first day of spend. */
export function spentWords(range: CostRange, s: SpentFigures, now: number = Date.now()): { change?: string; against?: string; line?: string } {
  if (range === "all" || s.beforeMicros === null) return s.firstDay ? { line: `Since ${shortDay(s.firstDay, now)}` } : {};
  if (range === "today") {
    const line = yesterdayLine(s.beforeMicros);
    return line ? { line } : {};
  }
  const what = range === "30d" ? "the 30 days before" : `the same days of ${MONTH_NAMES[(new Date(now).getUTCMonth() + 11) % 12]}`;
  // Nothing before to compare with: no line at all, since "none" says nothing.
  if (s.beforeMicros <= 0) return {};
  const pct = Math.round(((s.micros - s.beforeMicros) / s.beforeMicros) * 100);
  return { change: pct === 0 ? "0%" : `${pct > 0 ? "+" : "−"}${Math.abs(pct)}%`, against: `vs ${what}` };
}

// The chart -----------------------------------------------------------------------------

export type CostGrain = "hour" | "day" | "week" | "month";

export const GRAIN_LABEL: Record<CostGrain, string> = { hour: "Hour", day: "Day", week: "Week", month: "Month" };

/** All time draws days up to about a quarter, weeks up to two years, then months. */
const ALL_DAYS_BY_DAY = 92;
const ALL_DAYS_BY_WEEK = 731;

/** The bucket sizes the chart offers for a range of `dayCount` days. Today is by hour when the hours were read, else one bar. */
export function grainOptions(range: CostRange, dayCount: number, hasHours: boolean): CostGrain[] {
  if (range === "today") return [hasHours ? "hour" : "day"];
  if (range === "all" && dayCount > 31) return ["day", "week", "month"];
  return ["day", "week"];
}

export function defaultGrain(range: CostRange, dayCount: number, hasHours: boolean): CostGrain {
  if (range === "today") return hasHours ? "hour" : "day";
  if (range !== "all" || dayCount <= ALL_DAYS_BY_DAY) return "day";
  return dayCount <= ALL_DAYS_BY_WEEK ? "week" : "month";
}

/** Monday of the week `day` falls in, as weeks start in date_trunc. */
function mondayOf(day: string): string {
  const t = dayMs(day);
  return isoDay(t - ((new Date(t).getUTCDay() + 6) % 7) * DAY_MS);
}

/**
 * Days added up into weeks or months, oldest first. A bucket is keyed by
 * its first day inside the range, so a range that starts mid week starts
 * its first bucket on its own first day. Hours and days pass through.
 */
export function bucketPoints(points: readonly DayPoint[], grain: CostGrain, from: string): DayPoint[] {
  if (grain === "hour" || grain === "day") return points.map((p) => ({ ...p }));
  const out = new Map<string, number>();
  for (const p of points) {
    const start = grain === "week" ? mondayOf(p.date) : `${p.date.slice(0, 7)}-01`;
    const key = start < from ? from : start;
    out.set(key, (out.get(key) ?? 0) + p.count);
  }
  return [...out.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([date, count]) => ({ date, count }));
}

const hourText = (h: number) => `${h % 12 || 12}${h < 12 ? "am" : "pm"}`;

/** A bucket's tooltip label and axis tick. Hours are keyed "2026-12-04T13". */
export function bucketName(key: string, grain: CostGrain): { label: string; tick: string } {
  if (grain === "hour") {
    const h = hourText(Number(key.slice(11, 13)));
    return { label: h, tick: h };
  }
  return { label: bucketLabel(key, grain), tick: bucketTick(key, grain) };
}

interface ChartSource {
  from: string;
  days: readonly DayPoint[];
  models: readonly { model: string; label: string; points: readonly DayPoint[] }[];
  hours: { total: readonly DayPoint[]; models: readonly { model: string; label: string; points: readonly DayPoint[] }[] } | null;
}

/**
 * The chart's buckets at a grain: their keys, the whole spend of each and
 * each model's. Hours come from today's hourly read; every other grain
 * adds up the range's days, so the buckets of every line line up.
 */
export function spendSeries(chart: ChartSource, grain: CostGrain): { keys: string[]; total: number[]; models: { model: string; label: string; values: number[] }[] } {
  const source = grain === "hour" && chart.hours ? chart.hours : { total: chart.days, models: chart.models };
  const total = bucketPoints(source.total, grain, chart.from);
  return {
    keys: total.map((p) => p.date),
    total: total.map((p) => p.count),
    models: source.models.map((m) => ({ model: m.model, label: m.label, values: bucketPoints(m.points, grain, chart.from).map((p) => p.count) })),
  };
}

/**
 * Spent and the chart from the rows the reader read: daily_totals' days
 * (day, cost_micros; every row for all time, else enough to hold the
 * comparison), usage_model_daily's rows from the range's first day (every
 * row for all time) and today's hours when read. All time's chart runs
 * from the first day with spend to today.
 */
export function costView(
  range: CostRange,
  dayRows: readonly { day: unknown; cost_micros?: unknown }[],
  modelRows: readonly Record<string, unknown>[],
  hours: { total: DayPoint[]; models: ModelDayLine[] } | null,
  now: number = Date.now(),
) {
  const series = dayRows.map((d) => ({ date: String(d.day).slice(0, 10), count: Number(d.cost_micros) || 0 }));
  const w = rangeWindow(range, firstSpendDay(series), now);
  const keys = daysBetween(w.from, w.to);
  const byDay = new Map<string, number>();
  for (const d of series) byDay.set(d.date, (byDay.get(d.date) ?? 0) + d.count);
  return {
    spent: spentFigures(range, series, now),
    chart: {
      from: w.from,
      to: w.to,
      days: keys.map((date) => ({ date, count: byDay.get(date) ?? 0 })),
      models: modelLines(modelRows, keys, (r) => String(r.day ?? "").slice(0, 10), modelName),
      hours: range === "today" && hours ? hoursSoFar(hours, now) : null,
    },
  };
}

/** Today's hours up to the current one, so the hours still to come are not drawn as $0. */
function hoursSoFar(hours: { total: DayPoint[]; models: ModelDayLine[] }, now: number): { total: DayPoint[]; models: ModelDayLine[] } {
  const last = new Date(now).toISOString().slice(0, 13);
  const keep = (points: readonly DayPoint[]) => points.filter((p) => p.date <= last);
  return { total: keep(hours.total), models: hours.models.map((m) => ({ ...m, points: keep(m.points) })) };
}

/** Every bucket's label and tick. The last hour, day, week or month holds now, so its label says "so far". */
export function seriesNames(keys: readonly string[], grain: CostGrain): { labels: string[]; ticks: string[] } {
  const names = keys.map((k) => bucketName(k, grain));
  return {
    labels: names.map((n, i) => (i === names.length - 1 ? `${n.label}, so far` : n.label)),
    ticks: names.map((n) => n.tick),
  };
}
