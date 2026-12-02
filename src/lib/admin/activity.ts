/**
 * The activity the admin pages draw, from the admin_* readers of migration
 * 20261126100000_activity (docs/accounts.md 9 and 15): the range and time
 * zone a page asks for, each reader's rows as the payload, the year graph's
 * grid, the change on the range before, the 7 day average, and the
 * breakdowns by AI and by direction. Every number is a count, tokens or
 * micro dollars. Nothing here names a chat, a memory or an email. Pure, so
 * the tests pin each step.
 */

import { num } from "./totals";

const DAY_MS = 86_400_000;

// The range -------------------------------------------------------------------

export const RANGES = ["7d", "30d", "90d", "12m"] as const;
export type RangeKey = (typeof RANGES)[number];

export const RANGE_LABEL: Record<RangeKey, string> = { "7d": "7 days", "30d": "30 days", "90d": "90 days", "12m": "12 months" };
const RANGE_DAYS: Record<RangeKey, number> = { "7d": 7, "30d": 30, "90d": 90, "12m": 365 };

export function readRange(raw: string | null | undefined): RangeKey {
  return (RANGES as readonly string[]).includes(raw ?? "") ? (raw as RangeKey) : "30d";
}

export interface RangeDates {
  key: RangeKey;
  days: number;
  /** UTC days, both ends included. */
  from: string;
  to: string;
  /** The range of the same length just before it, for the change. */
  beforeFrom: string;
  beforeTo: string;
}

const isoDay = (t: number) => new Date(t).toISOString().slice(0, 10);
const startOfDay = (t: number) => Math.floor(t / DAY_MS) * DAY_MS;

export function rangeDates(key: RangeKey, now: number = Date.now()): RangeDates {
  const days = RANGE_DAYS[key];
  const to = startOfDay(now);
  const from = to - (days - 1) * DAY_MS;
  return { key, days, from: isoDay(from), to: isoDay(to), beforeFrom: isoDay(from - days * DAY_MS), beforeTo: isoDay(from - DAY_MS) };
}

/** 53 weeks of 7 days: what the year graph draws, ending today. */
export const YEAR_DAYS = 371;

export function yearDates(now: number = Date.now()): { from: string; to: string } {
  const to = startOfDay(now);
  return { from: isoDay(to - (YEAR_DAYS - 1) * DAY_MS), to: isoDay(to) };
}

// The readers' rows ---------------------------------------------------------------

type Row = Record<string, unknown>;

export interface ActivityTotals {
  accounts: number;
  /** Accounts that share usage statistics. */
  sharing: number;
  activeToday: number;
  active7d: number;
  active30d: number;
  /** Confirmed sign ups in the range. */
  signUps: number;
  chatsSaved: number;
  memorySent: number;
  /** Tokens sent into chats: the "tokens moved". */
  tokensSent: number;
  tokensSaved: number;
  aiRequests: number;
  aiTokens: number;
  aiCostMicros: number;
}

export function toActivityTotals(r: Row | null | undefined): ActivityTotals {
  return {
    accounts: num(r?.accounts),
    sharing: num(r?.sharing),
    activeToday: num(r?.active_today),
    active7d: num(r?.active_7d),
    active30d: num(r?.active_30d),
    signUps: num(r?.sign_ups),
    chatsSaved: num(r?.chats_saved),
    memorySent: num(r?.memory_sent),
    tokensSent: num(r?.tokens_sent),
    tokensSaved: num(r?.tokens_saved),
    aiRequests: num(r?.ai_requests),
    aiTokens: num(r?.ai_tokens),
    aiCostMicros: num(r?.ai_cost_micros),
  };
}

export interface ActivityDay {
  date: string;
  chatsSaved: number;
  memorySent: number;
  tokensSent: number;
  tokensSaved: number;
  uses: number;
  activeAccounts: number;
  signUps: number;
  aiRequests: number;
  aiTokens: number;
  aiCostMicros: number;
}

const dayOf = (v: unknown) => String(v ?? "").slice(0, 10);

/** admin_activity_days or admin_user_days rows, one per day, oldest first. A person's rows have no active or sign up columns and read zero there. */
export function toActivityDays(rows: readonly Row[]): ActivityDay[] {
  return rows
    .map((r) => ({
      date: dayOf(r.day),
      chatsSaved: num(r.chats_saved),
      memorySent: num(r.memory_sent),
      tokensSent: num(r.tokens_sent),
      tokensSaved: num(r.tokens_saved),
      uses: num(r.uses),
      activeAccounts: num(r.active_accounts),
      signUps: num(r.sign_ups),
      aiRequests: num(r.ai_requests),
      aiTokens: num(r.ai_tokens),
      aiCostMicros: num(r.ai_cost_micros),
    }))
    .sort((a, b) => a.date.localeCompare(b.date));
}

export interface PeakCell {
  /** 0 is Sunday, in the page's time zone. */
  dow: number;
  hour: number;
  /** How many hours of the range fall in this cell, so a value over it is an average hour. */
  hours: number;
  chatsSaved: number;
  memorySent: number;
  tokensSent: number;
  uses: number;
  activeAccounts: number;
  aiRequests: number;
  aiTokens: number;
}

/** admin_activity_peak or admin_user_peak rows as all 168 cells, Sunday midnight first. A cell with no row reads zero. */
export function toPeak(rows: readonly Row[]): PeakCell[] {
  const at = new Map(rows.map((r) => [`${num(r.dow)}:${num(r.hour)}`, r]));
  const out: PeakCell[] = [];
  for (let dow = 0; dow < 7; dow++)
    for (let hour = 0; hour < 24; hour++) {
      const r = at.get(`${dow}:${hour}`);
      out.push({
        dow,
        hour,
        hours: num(r?.hours),
        chatsSaved: num(r?.chats_saved),
        memorySent: num(r?.memory_sent),
        tokensSent: num(r?.tokens_sent),
        uses: num(r?.uses),
        activeAccounts: num(r?.active_accounts),
        aiRequests: num(r?.ai_requests),
        aiTokens: num(r?.ai_tokens),
      });
    }
  return out;
}

export type Direction = "in" | "out" | "";

export interface BreakdownRow {
  /** in: a chat saved into Coere, from that AI. out: memory sent into a chat on that AI. */
  direction: Direction;
  kind: string;
  ai: string;
  uses: number;
  tokensSent: number;
  tokensSaved: number;
}

export function toBreakdown(rows: readonly Row[]): BreakdownRow[] {
  return rows.map((r) => {
    const d = String(r.direction ?? "");
    return {
      direction: d === "in" || d === "out" ? d : "",
      kind: String(r.kind ?? ""),
      ai: String(r.ai ?? ""),
      uses: num(r.uses),
      tokensSent: num(r.tokens_sent),
      tokensSaved: num(r.tokens_saved),
    };
  });
}

// What the pages show ---------------------------------------------------------------

/** The nine AIs the extension knows, in the order the extension lists them, then the rest. */
export const AI_NAMES: Record<string, string> = {
  chatgpt: "ChatGPT",
  claude: "Claude",
  gemini: "Gemini",
  deepseek: "DeepSeek",
  kimi: "Kimi",
  perplexity: "Perplexity",
  grok: "Grok",
  copilot: "Copilot",
  meta_ai: "Meta AI",
  other: "Another AI",
  "": "Not named",
};

export const aiName = (ai: string): string => AI_NAMES[ai] ?? AI_NAMES.other!;

export interface AiShare {
  ai: string;
  name: string;
  /** Chats saved into Coere from it. */
  saved: number;
  /** Memory sent into a chat on it. */
  sent: number;
  /** Tokens sent into a chat on it. */
  tokensSent: number;
}

/** One row per AI that saw any saving or sending, the most used first. Other features have no direction and are left out. */
export function byAi(rows: readonly BreakdownRow[]): AiShare[] {
  const out = new Map<string, AiShare>();
  for (const r of rows) {
    if (!r.direction) continue;
    const key = r.ai in AI_NAMES ? r.ai : "other";
    const s = out.get(key) ?? { ai: key, name: aiName(key), saved: 0, sent: 0, tokensSent: 0 };
    if (r.direction === "in") s.saved += r.uses;
    else {
      s.sent += r.uses;
      s.tokensSent += r.tokensSent;
    }
    out.set(key, s);
  }
  return [...out.values()].filter((s) => s.saved + s.sent > 0).sort((a, b) => b.saved + b.sent - (a.saved + a.sent) || a.name.localeCompare(b.name));
}

export interface DirectionTotals {
  saved: number;
  sent: number;
  tokensSent: number;
  /** The features with no direction (searches, Cori chats and the rest), by kind, most used first. */
  other: { kind: string; uses: number }[];
}

export function byDirection(rows: readonly BreakdownRow[]): DirectionTotals {
  const other = new Map<string, number>();
  let saved = 0;
  let sent = 0;
  let tokensSent = 0;
  for (const r of rows) {
    if (r.direction === "in") saved += r.uses;
    else if (r.direction === "out") {
      sent += r.uses;
      tokensSent += r.tokensSent;
    } else other.set(r.kind, (other.get(r.kind) ?? 0) + r.uses);
  }
  return {
    saved,
    sent,
    tokensSent,
    other: [...other.entries()].map(([kind, uses]) => ({ kind, uses })).filter((o) => o.uses > 0).sort((a, b) => b.uses - a.uses || a.kind.localeCompare(b.kind)),
  };
}

/** The mean of each day and the 6 before it; a day with fewer before it averages what there is. */
export function sevenDayAverage(values: readonly number[]): number[] {
  const out: number[] = [];
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i]!;
    if (i >= 7) sum -= values[i - 7]!;
    out.push(sum / Math.min(7, i + 1));
  }
  return out;
}

/** The change on the range before, as words: "Up 12% on the 30 days before". */
export function changeText(now: number, before: number, rangeLabel: string): string {
  if (before <= 0) return now > 0 ? `None in the ${rangeLabel} before` : `None in this or the ${rangeLabel} before`;
  const pct = Math.round(((now - before) / before) * 100);
  if (pct === 0) return `Same as the ${rangeLabel} before`;
  return `${pct > 0 ? "Up" : "Down"} ${Math.abs(pct)}% on the ${rangeLabel} before`;
}

/**
 * The same change split for a stat card: the figure ("+12%", tinted by
 * `tone`) and the period it is against ("vs prior 30 days"). With
 * nothing before, there is no figure and the period line says so.
 */
export function changeParts(now: number, before: number, rangeLabel: string): { change?: string; against: string; tone: "up" | "down" | "flat" } {
  if (before <= 0) return { against: now > 0 ? `None in the ${rangeLabel} before` : `None in this or the ${rangeLabel} before`, tone: "flat" };
  const pct = Math.round(((now - before) / before) * 100);
  const against = `vs prior ${rangeLabel}`;
  if (pct === 0) return { change: "0%", against, tone: "flat" };
  return { change: `${pct > 0 ? "+" : "\u2212"}${Math.abs(pct)}%`, against, tone: pct > 0 ? "up" : "down" };
}

// The year graph ----------------------------------------------------------------------

export interface YearCell {
  date: string;
  value: number;
}

export interface YearGrid {
  /** Columns of 7 days each, Sunday first. A day outside the data is null. */
  weeks: (YearCell | null)[][];
  /** The column each month starts in, for the labels above the grid. */
  months: { week: number; label: string }[];
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/**
 * Days laid out as GitHub draws a year: a column per week from Sunday, the
 * latest week last, so the newest day sits in the last column. Days after
 * `today` in its week are null, and so are days before the first one given.
 */
export function yearGrid(days: readonly { date: string; value: number }[], today: string): YearGrid {
  const end = Date.parse(`${today}T00:00:00Z`);
  const lastSunday = end - new Date(end).getUTCDay() * DAY_MS;
  const firstSunday = lastSunday - 52 * 7 * DAY_MS;
  const byDate = new Map(days.map((d) => [d.date, d.value]));
  const weeks: (YearCell | null)[][] = [];
  const months: { week: number; label: string }[] = [];
  for (let w = 0; w < 53; w++) {
    const col: (YearCell | null)[] = [];
    for (let d = 0; d < 7; d++) {
      const t = firstSunday + (w * 7 + d) * DAY_MS;
      const date = isoDay(t);
      col.push(t > end || !byDate.has(date) ? null : { date, value: byDate.get(date)! });
    }
    // A month is named over the week whose Sunday is among its first seven days: once each.
    const sunday = new Date(firstSunday + w * 7 * DAY_MS);
    if (sunday.getUTCDate() <= 7) months.push({ week: w, label: MONTHS[sunday.getUTCMonth()]! });
    weeks.push(col);
  }
  return { weeks, months };
}

// Time zones ----------------------------------------------------------------------

/**
 * The page's time zone, as the reader groups by: UTC, or one name the
 * platform knows. Anything else is UTC.
 */
export function readZone(raw: string | null | undefined): string {
  if (!raw || raw === "UTC" || raw.length > 64 || !/^[A-Za-z0-9_+\-/]+$/.test(raw)) return "UTC";
  try {
    return new Intl.DateTimeFormat("en-US", { timeZone: raw }).resolvedOptions().timeZone === "UTC" ? "UTC" : raw;
  } catch {
    return "UTC";
  }
}

// Before the migration ------------------------------------------------------------------

/**
 * Whether a reader's error says the activity migration has not run: the
 * function is not there (PostgREST's PGRST202, Postgres's 42883) or a column
 * or table it reads is not (42703, 42P01).
 */
export function isMissing(error: { code?: string | null } | null | undefined): boolean {
  return !!error && ["PGRST202", "42883", "42703", "42P01"].includes(error.code ?? "");
}

// The people list ---------------------------------------------------------------------

export const PEOPLE_SORTS = ["chats", "tokens", "spend", "last_active", "joined"] as const;
export type PeopleSort = (typeof PEOPLE_SORTS)[number];
export const PEOPLE_WINDOWS = ["all", "30d"] as const;
export type PeopleWindow = (typeof PEOPLE_WINDOWS)[number];

export const readSort = (raw: string | null | undefined): PeopleSort => ((PEOPLE_SORTS as readonly string[]).includes(raw ?? "") ? (raw as PeopleSort) : "joined");
export const readWindow = (raw: string | null | undefined): PeopleWindow => (raw === "30d" ? "30d" : "all");

/** A username search: trimmed, at most 64 characters, any case. */
export const readQuery = (raw: string | null | undefined): string => (raw ?? "").trim().slice(0, 64);

/** Where the next page starts: the last row's sort value and id. */
export interface Cursor {
  num?: number;
  /** An ISO time, or null for a row never seen. */
  at?: string | null;
  id: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function encodeCursor(c: Cursor): string {
  return Buffer.from(JSON.stringify(c)).toString("base64url");
}

/** A cursor from a request, or null when it is not one this page made for this sort. */
export function decodeCursor(raw: string | null | undefined, sort: PeopleSort): Cursor | null {
  if (!raw || raw.length > 400) return null;
  try {
    const c = JSON.parse(Buffer.from(raw, "base64url").toString("utf8")) as Cursor;
    if (typeof c !== "object" || c === null || typeof c.id !== "string" || !UUID.test(c.id)) return null;
    if (sort === "joined" || sort === "last_active") {
      if (c.at === null && sort === "last_active") return { at: null, id: c.id };
      return typeof c.at === "string" && !Number.isNaN(Date.parse(c.at)) ? { at: c.at, id: c.id } : null;
    }
    return typeof c.num === "number" && Number.isSafeInteger(c.num) && c.num >= 0 ? { num: c.num, id: c.id } : null;
  } catch {
    return null;
  }
}

/** The cursor after a page's last row. */
export function nextCursor(
  last: { id: string; createdAt: string; lastSeenAt: string | null; chatsSaved: number; tokensSent: number; periodCostMicros: number },
  sort: PeopleSort,
): Cursor {
  if (sort === "joined") return { at: last.createdAt, id: last.id };
  if (sort === "last_active") return { at: last.lastSeenAt, id: last.id };
  return { num: sort === "chats" ? last.chatsSaved : sort === "tokens" ? last.tokensSent : last.periodCostMicros, id: last.id };
}

export interface PersonActivity {
  id: string;
  displayName: string | null;
  shareUsage: boolean;
  chatsSaved: number;
  memorySent: number;
  tokensSent: number;
  aiTokens: number;
  periodCostMicros: number;
}

/** One admin_people row as the table's activity columns. */
export function toPersonActivity(r: Row): PersonActivity {
  return {
    id: String(r.user_id ?? ""),
    displayName: (r.display_name as string | null) ?? null,
    shareUsage: r.share_usage !== false,
    chatsSaved: num(r.chats_saved),
    memorySent: num(r.memory_sent),
    tokensSent: num(r.tokens_sent),
    aiTokens: num(r.ai_tokens),
    periodCostMicros: num(r.cost_micros),
  };
}
