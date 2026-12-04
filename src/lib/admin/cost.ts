import { MODEL_NAMES } from "@/lib/dashboard/usage";
import { toSpend, type Spend } from "@/lib/v1/spend";

import { num } from "./totals";

/**
 * The AI spend figures of /admin/cost, shaped from the two aggregate
 * functions (admin_usage_by_model, admin_top_accounts) that add the rows up
 * in the database. Money stays in integer micro dollars. Pure, so the tests
 * pin the ranges, the totals and the order.
 */

/** A model as the operator reads it. "" is a batch charged its reservation, which names no model. */
export const modelName = (m: string): string => (m === "" ? "Charged reservations" : (MODEL_NAMES[m] ?? m));

/** The ranges the page offers. Days are UTC, as the database keys them. */
export const COST_RANGES = [
  { value: "today", label: "Today" },
  { value: "month", label: "This month" },
  { value: "30d", label: "Last 30 days" },
  { value: "all", label: "All time" },
] as const;

export type CostRange = (typeof COST_RANGES)[number]["value"];

/** A range from the query string; anything unknown is the last 30 days. */
export function parseCostRange(raw: string | null | undefined): CostRange {
  return COST_RANGES.some((r) => r.value === raw) ? (raw as CostRange) : "30d";
}

/** The first UTC day a range covers, as YYYY-MM-DD, or null for all time. "30d" is today and the 29 days before it. */
export function rangeStart(range: CostRange, now: number = Date.now()): string | null {
  const d = new Date(now);
  const at = (y: number, m: number, day: number) => new Date(Date.UTC(y, m, day)).toISOString().slice(0, 10);
  if (range === "today") return at(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  if (range === "month") return at(d.getUTCFullYear(), d.getUTCMonth(), 1);
  if (range === "30d") return at(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - 29);
  return null;
}

export interface TokenCounts {
  requests: number;
  inputTokens: number;
  outputTokens: number;
  cacheWriteTokens: number;
  cacheReadTokens: number;
  costMicros: number;
}

/** One model's use in the range. `model` is "" for a charged reservation that names none. */
export interface ModelUsage extends TokenCounts {
  model: string;
}

/** One account's use in the range, with its limits and the spend against each (spend_state). */
export interface AccountUsage extends TokenCounts {
  id: string;
  /** The account's username, read from profiles by id: the database function's email column is never shown. */
  username: string | null;
  /** Input plus output, as tokens used are counted everywhere else. */
  tokens: number;
  spend: Spend;
}

type Raw = Record<string, unknown>;

function counts(r: Raw): TokenCounts {
  return {
    requests: num(r.requests),
    inputTokens: num(r.input_tokens),
    outputTokens: num(r.output_tokens),
    cacheWriteTokens: num(r.cache_write_tokens),
    cacheReadTokens: num(r.cache_read_tokens),
    costMicros: num(r.cost_micros),
  };
}

/** admin_usage_by_model's rows, largest cost first, ties by requests then name. */
export function toModelUsage(rows: readonly Raw[]): ModelUsage[] {
  return rows
    .map((r) => ({ model: typeof r.model === "string" ? r.model : "", ...counts(r) }))
    .sort((a, b) => b.costMicros - a.costMicros || b.requests - a.requests || a.model.localeCompare(b.model));
}

/** Every model added up, for the table's total row. */
export function totalUsage(rows: readonly TokenCounts[]): TokenCounts {
  const t: TokenCounts = { requests: 0, inputTokens: 0, outputTokens: 0, cacheWriteTokens: 0, cacheReadTokens: 0, costMicros: 0 };
  for (const r of rows) for (const k of Object.keys(t) as (keyof TokenCounts)[]) t[k] += r[k];
  return t;
}

/** admin_top_accounts's rows, named by `usernames` (account id to username). A row without an account id is dropped. */
export function toAccountUsage(rows: readonly Raw[], usernames: ReadonlyMap<string, string | null> = new Map()): AccountUsage[] {
  return rows
    .filter((r) => typeof r.user_id === "string")
    .map((r) => {
      const c = counts(r);
      return {
        id: r.user_id as string,
        username: usernames.get(r.user_id as string) ?? null,
        ...c,
        tokens: c.inputTokens + c.outputTokens,
        spend: toSpend(r),
      };
    });
}

export const ACCOUNT_SORTS = [
  { value: "cost", label: "Cost" },
  { value: "tokens", label: "Tokens" },
  { value: "requests", label: "Requests" },
] as const;

export type AccountSort = (typeof ACCOUNT_SORTS)[number]["value"];

const SORT_VALUE: Record<AccountSort, (a: AccountUsage) => number> = {
  cost: (a) => a.costMicros,
  tokens: (a) => a.tokens,
  requests: (a) => a.requests,
};

/**
 * The top `n` accounts by one measure, largest first, ties by cost then id
 * so the order is stable. The database sends the top of each measure, so
 * any sort here shows the true top.
 */
export function sortAccounts(rows: readonly AccountUsage[], by: AccountSort, n = 25): AccountUsage[] {
  const value = SORT_VALUE[by];
  return [...rows].sort((a, b) => value(b) - value(a) || b.costMicros - a.costMicros || a.id.localeCompare(b.id)).slice(0, n);
}

/** The total of the days on or after `fromDay` ("2026-11-01"), for this month from the daily series. */
export function sumFromDay(days: readonly { date: string; count: number }[], fromDay: string): number {
  return days.reduce((s, d) => (d.date >= fromDay ? s + d.count : s), 0);
}

// Spending ------------------------------------------------------------------------------
//
// The figures the Spending page adds on top of the ones above: this month
// against the same days of last month, the split by kind of call and the
// batch share, and each model's spend by day for the main chart.

/** The kinds usage_events records, as the operator reads them. */
export const KIND_NAMES: Readonly<Record<string, string>> = {
  message: "Messages",
  batch_result: "Batch results",
  count_tokens: "Token counts",
  jev: "Jev classifier",
};

/** One kind of call's use in the range (admin_usage_by_kind). */
export interface KindUsage {
  kind: string;
  label: string;
  requests: number;
  inputTokens: number;
  outputTokens: number;
  costMicros: number;
}

/** admin_usage_by_kind's rows, largest cost first, ties by requests then kind. */
export function toKindUsage(rows: readonly Raw[]): KindUsage[] {
  return rows
    .map((r) => {
      const kind = typeof r.kind === "string" ? r.kind : "";
      return {
        kind,
        label: KIND_NAMES[kind] ?? kind,
        requests: num(r.requests),
        inputTokens: num(r.input_tokens),
        outputTokens: num(r.output_tokens),
        costMicros: num(r.cost_micros),
      };
    })
    .sort((a, b) => b.costMicros - a.costMicros || b.requests - a.requests || a.kind.localeCompare(b.kind));
}

/** How many UTC days the split by kind covers when the range is all time. */
export const KIND_ALL_DAYS = 90;

/**
 * The first UTC day the split by kind reads. It adds up usage_events, a
 * row per metered call with no rollup, so all time is held to the last
 * KIND_ALL_DAYS days and the created_at index bounds every read. The page
 * names that window. Every other range reads from its own first day.
 */
export function kindStart(from: string | null, now: number = Date.now()): string {
  if (from) return from;
  const end = Math.floor(now / DAY_MS) * DAY_MS;
  return isoDay(end - (KIND_ALL_DAYS - 1) * DAY_MS);
}

/** "ok" when the split was read, "missing" before the admin readers migration, "failed" when the read failed. */
export type KindState = "ok" | "missing" | "failed";

/** The answer PostgREST gives for a function the database does not have yet. */
const MISSING_FUNCTION = new Set(["PGRST202", "42883"]);

/**
 * admin_usage_by_kind's answer as the page's split. The split is optional:
 * any error, a timeout as much as a missing function, leaves it null so the
 * cards, the chart, the models and the accounts still show.
 */
export function kindSplit(result: { data: unknown; error: { code?: string | null } | null }): { byKind: KindUsage[] | null; kindState: KindState } {
  if (result.error) return { byKind: null, kindState: MISSING_FUNCTION.has(result.error.code ?? "") ? "missing" : "failed" };
  return { byKind: toKindUsage(Array.isArray(result.data) ? (result.data as Raw[]) : []), kindState: "ok" };
}

/**
 * What the Message Batches API carried in the range: its cost and its
 * results, and each as a share of every call. A share is null when the
 * range has nothing to divide by.
 */
export function batchShare(kinds: readonly KindUsage[]): { costMicros: number; requests: number; costShare: number | null; requestShare: number | null } {
  let cost = 0;
  let requests = 0;
  let allCost = 0;
  let allRequests = 0;
  for (const k of kinds) {
    allCost += k.costMicros;
    allRequests += k.requests;
    if (k.kind === "batch_result") {
      cost += k.costMicros;
      requests += k.requests;
    }
  }
  return { costMicros: cost, requests, costShare: allCost > 0 ? cost / allCost : null, requestShare: allRequests > 0 ? requests / allRequests : null };
}

/** A share as a whole percent, "under 1%" for a sliver, "No calls" for none. */
export function shareText(share: number | null): string {
  if (share === null) return "No calls";
  if (share > 0 && share < 0.005) return "under 1%";
  return `${Math.round(share * 100)}%`;
}

const DAY_MS = 86_400_000;
const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/**
 * This month so far, the same days of last month (the 1st up to today's
 * date, or the whole month when it is shorter), the whole of last month,
 * today and yesterday, all from the daily series. Days are UTC.
 */
export function monthCompare(days: readonly { date: string; count: number }[], now: number = Date.now()) {
  const d = new Date(now);
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth();
  const thisStart = isoDay(Date.UTC(y, m, 1));
  const lastStart = isoDay(Date.UTC(y, m - 1, 1));
  const lastLength = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const lastSameEnd = isoDay(Date.UTC(y, m - 1, Math.min(d.getUTCDate(), lastLength)));
  const today = isoDay(Date.UTC(y, m, d.getUTCDate()));
  const yesterday = isoDay(Date.UTC(y, m, d.getUTCDate()) - DAY_MS);
  let month = 0;
  let lastSameDays = 0;
  let lastMonth = 0;
  let todayMicros = 0;
  let yesterdayMicros = 0;
  for (const p of days) {
    if (p.date >= thisStart && p.date <= today) month += p.count;
    if (p.date >= lastStart && p.date < thisStart) {
      lastMonth += p.count;
      if (p.date <= lastSameEnd) lastSameDays += p.count;
    }
    if (p.date === today) todayMicros = p.count;
    if (p.date === yesterday) yesterdayMicros = p.count;
  }
  return { monthMicros: month, lastSameDaysMicros: lastSameDays, lastMonthMicros: lastMonth, todayMicros, yesterdayMicros };
}

/** A change for a stat card: "+12%" or "−8%", with its direction, or none when there is nothing before. */
export function percentChange(now: number, before: number): { change?: string; tone: "up" | "down" | "flat" } {
  if (before <= 0) return { tone: "flat" };
  const pct = Math.round(((now - before) / before) * 100);
  if (pct === 0) return { change: "0%", tone: "flat" };
  return { change: `${pct > 0 ? "+" : "−"}${Math.abs(pct)}%`, tone: pct > 0 ? "up" : "down" };
}

/** How many models the main chart draws as their own line; the rest fold into one Other line, a sixth at most. */
export const CHART_MODELS = 5;

/** One model's spend per UTC day, oldest first, for the main chart. `model` is "other" for the folded rest. */
export interface ModelDayLine {
  model: string;
  label: string;
  points: { date: string; count: number }[];
}

/**
 * usage_model_daily's rows (day, model, cost_micros) as one line per model
 * over the last `dayCount` UTC days, every day present (0 when none). See
 * modelLines for the order and the folding.
 */
export function modelDayLines(rows: readonly Raw[], dayCount: number, now: number = Date.now(), name: (m: string) => string = (m) => m): ModelDayLine[] {
  const end = Math.floor(now / DAY_MS) * DAY_MS;
  const keys: string[] = [];
  for (let i = Math.max(1, dayCount) - 1; i >= 0; i--) keys.push(isoDay(end - i * DAY_MS));
  return modelLines(rows, keys, (r) => String(r.day ?? "").slice(0, 10), name);
}

/**
 * Rows with a model and a cost as one line per model over `keys` (days, or
 * hours keyed "2026-12-04T13"), every key present (0 when none); `keyOf`
 * names a row's key. The models are ordered by their cost over the keys,
 * largest first, so the brand blue goes to the biggest. The `CHART_MODELS`
 * largest each get a line; any past them add up into one Other line. A
 * model with no cost over the keys has no line.
 */
export function modelLines(rows: readonly Raw[], keys: readonly string[], keyOf: (r: Raw) => string, name: (m: string) => string = (m) => m): ModelDayLine[] {
  const index = new Map(keys.map((k, i) => [k, i]));
  const byModel = new Map<string, number[]>();
  for (const r of rows) {
    const at = index.get(keyOf(r));
    if (at === undefined) continue;
    const model = typeof r.model === "string" ? r.model : "";
    const line = byModel.get(model) ?? new Array<number>(keys.length).fill(0);
    line[at]! += num(r.cost_micros);
    byModel.set(model, line);
  }
  const total = (v: number[]) => v.reduce((s, n) => s + n, 0);
  const ranked = [...byModel.entries()].filter(([, v]) => total(v) > 0).sort((a, b) => total(b[1]) - total(a[1]) || a[0].localeCompare(b[0]));
  const shown = ranked.slice(0, CHART_MODELS);
  const rest = ranked.slice(shown.length);
  const lines = shown.map(([model, v]) => ({ model, label: name(model), points: keys.map((date, i) => ({ date, count: v[i]! })) }));
  if (rest.length) {
    const sum = keys.map((_, i) => rest.reduce((s, [, v]) => s + v[i]!, 0));
    lines.push({ model: "other", label: "Other", points: keys.map((date, i) => ({ date, count: sum[i]! })) });
  }
  return lines;
}

/** The 24 hour keys of a UTC day: "2026-12-04T00" to "2026-12-04T23". */
export function hourKeys(day: string): string[] {
  return Array.from({ length: 24 }, (_, h) => `${day}T${String(h).padStart(2, "0")}`);
}

/**
 * One day's calls (usage_events rows: created_at, model, cost_micros) as
 * spend per UTC hour: the whole spend and each model's line. A call with
 * no model is a charged reservation (""), as in usage_model_daily.
 */
export function hourLines(events: readonly Raw[], day: string, name: (m: string) => string = (m) => m): { total: { date: string; count: number }[]; models: ModelDayLine[] } {
  const keys = hourKeys(day);
  const keyOf = (r: Raw) => new Date(String(r.created_at ?? "")).toISOString().slice(0, 13);
  const rows = events.filter((r) => !Number.isNaN(Date.parse(String(r.created_at ?? "")))).map((r): Raw => ({ ...r, model: typeof r.model === "string" ? r.model : "" }));
  const sums = new Map<string, number>();
  for (const r of rows) sums.set(keyOf(r), (sums.get(keyOf(r)) ?? 0) + num(r.cost_micros));
  return { total: keys.map((date) => ({ date, count: sums.get(date) ?? 0 })), models: modelLines(rows, keys, keyOf, name) };
}
