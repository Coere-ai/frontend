import { isRecord } from "./body";

/**
 * The feature counts the extension sends (docs/accounts.md 6.7, 8.9):
 * counts, token numbers and fixed enums, never text. `tokensSaved` and
 * `tokensSent` ride only on a context import or a transfer, the two events
 * that move memory into a chat. `ai` names the AI a use is about (for a
 * chat saved, the AI it came from; for memory sent, the AI it went to), and
 * `hour` the UTC hour it happened in, since a batch can arrive days late.
 */

export const APP_EVENT_KINDS = [
  "extract_chat",
  "extract_all",
  "transfer",
  "context_import",
  "memory_search",
  "cori_chat",
  "action_run",
  "rewrite",
  "voice",
  "file_upload",
  "memory_built",
  "onboarding_done",
] as const;

export type AppEventKind = (typeof APP_EVENT_KINDS)[number];

export interface AppEvent {
  kind: AppEventKind;
  count: number;
  tokensSaved?: number;
  /** The AI the use is about: a platform id, or "other". Missing when the extension did not say. */
  ai?: AppEventAi;
  /** The ISO start of the UTC hour the use happened in. Missing means the hour it arrives. */
  hour?: string;
  /** The tokens a context import or a transfer put into a chat. */
  tokensSent?: number;
}

/**
 * The AIs a count may name (coere-v2 packages/core PLATFORM_IDS). Any
 * other value is stored as "other", so an extension that knows an AI this
 * site does not is never refused for it.
 */
export const APP_EVENT_AIS = ["chatgpt", "claude", "gemini", "deepseek", "kimi", "perplexity", "grok", "copilot", "meta_ai", "other"] as const;
export type AppEventAi = (typeof APP_EVENT_AIS)[number];
const AIS: ReadonlySet<string> = new Set(APP_EVENT_AIS);

/** How far back an hour of use may be: the extension sends every 10 minutes, and a closed browser holds its counts for days. */
export const HOUR_BACK_MS = 7 * 24 * 3_600_000;
const HOUR_MS = 3_600_000;

export const MAX_EVENTS = 50;
const KINDS: ReadonlySet<string> = new Set(APP_EVENT_KINDS);
const SAVES_TOKENS: ReadonlySet<string> = new Set(["context_import", "transfer"]);

const intIn = (v: unknown, min: number, max: number): v is number =>
  typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;

/**
 * What one request may add, per kind once its entries are summed. The
 * extension sends every 10 minutes, and these sit far above what it sends:
 * a busy build extracts some hundreds of chats in that time, so a whole
 * backfill of chats gets the most room. Above the cap a batch is clamped,
 * not refused, since the extension keeps a refused batch and sends it again.
 */
const PER_REQUEST_COUNT: Partial<Record<AppEventKind, number>> = { extract_chat: 5_000 };
const PER_REQUEST_DEFAULT = 1_000;

export function perRequestCount(kind: AppEventKind): number {
  return PER_REQUEST_COUNT[kind] ?? PER_REQUEST_DEFAULT;
}

/** The most one import or transfer can save: a whole context window of a million tokens. */
export const SAVED_PER_USE = 1_000_000;

/**
 * What one account may add in a UTC day, across all its devices, per kind
 * and in tokens saved, which record_app_events_capped holds it to. One
 * device token at the event lane's rate could otherwise add billions a
 * minute to the organization's rankings and the launch numbers, and a
 * device token costs nothing to mint, so the bound is the account's.
 */
export const DAY_COUNT_PER_KIND = 20_000;
export const DAY_SAVED = 200_000_000;

/** The AI an entry names, as stored: "" when it names none, "other" for one not in the list. */
export function aiOf(v: unknown): AppEventAi | "" {
  if (v === undefined || v === null || v === "") return "";
  return typeof v === "string" && AIS.has(v) ? (v as AppEventAi) : "other";
}

/**
 * The hour an entry names, floored to the UTC hour and held to the last 7
 * days, as an ISO string. "" when it names none or none that parses: the
 * database then takes the hour it arrives.
 */
export function hourOf(v: unknown, now: number): string {
  if (typeof v !== "string" || v.length > 40) return "";
  const at = Date.parse(v);
  if (!Number.isFinite(at)) return "";
  const top = Math.floor(now / HOUR_MS) * HOUR_MS;
  const floored = Math.floor(at / HOUR_MS) * HOUR_MS;
  return new Date(Math.min(top, Math.max(top - HOUR_BACK_MS, floored))).toISOString();
}

/**
 * The batch as `record_app_events` takes it, or null when any entry is off.
 * An empty `events` is an empty batch when the body carries measures, and
 * refused when it does not.
 * Entries of one kind, AI and hour are summed into one. A kind's count is
 * clamped to its cap across all its entries, in order, and tokens saved and
 * tokens sent to SAVED_PER_USE for each use counted.
 */
export function parseEvents(body: unknown, now = Date.now()): AppEvent[] | null {
  if (!isRecord(body) || !Array.isArray(body.events)) return null;
  const list = body.events as unknown[];
  // An empty list is allowed only beside measures (src/lib/growth/measures.ts), which ride apart.
  if (list.length === 0) return Array.isArray(body.measures) && body.measures.length > 0 ? [] : null;
  if (list.length > MAX_EVENTS) return null;
  const byKey = new Map<string, AppEvent>();
  for (const e of list) {
    if (!isRecord(e) || typeof e.kind !== "string" || !KINDS.has(e.kind)) return null;
    if (!intIn(e.count, 1, 100_000)) return null;
    const kind = e.kind as AppEventKind;
    const ai = aiOf(e.ai);
    const hour = hourOf(e.hour, now);
    const key = `${kind}|${ai}|${hour}`;
    const event = byKey.get(key) ?? { kind, count: 0, ...(ai ? { ai } : {}), ...(hour ? { hour } : {}) };
    event.count += e.count;
    if (e.tokensSaved !== undefined) {
      if (!SAVES_TOKENS.has(e.kind) || !intIn(e.tokensSaved, 0, 100_000_000)) return null;
      event.tokensSaved = (event.tokensSaved ?? 0) + e.tokensSaved;
    }
    if (e.tokensSent !== undefined) {
      if (!SAVES_TOKENS.has(e.kind) || !intIn(e.tokensSent, 0, 100_000_000)) return null;
      event.tokensSent = (event.tokensSent ?? 0) + e.tokensSent;
    }
    byKey.set(key, event);
  }
  const left = new Map<AppEventKind, number>();
  const out: AppEvent[] = [];
  for (const event of byKey.values()) {
    const room = left.get(event.kind) ?? perRequestCount(event.kind);
    const count = Math.min(event.count, room);
    left.set(event.kind, room - count);
    if (count < 1) continue;
    const kept: AppEvent = { kind: event.kind, count };
    if (event.tokensSaved !== undefined) kept.tokensSaved = perUse(event.tokensSaved, count);
    if (event.ai !== undefined) kept.ai = event.ai;
    if (event.hour !== undefined) kept.hour = event.hour;
    if (event.tokensSent !== undefined) kept.tokensSent = perUse(event.tokensSent, count);
    out.push(kept);
  }
  return out;
}

/** A stored row holds at most 100,000,000 tokens, as one entry may. */
const perUse = (tokens: number, count: number): number => Math.min(tokens, count * SAVED_PER_USE, 100_000_000);

/**
 * The batch merged by kind alone, as before migration 20261126100000_activity:
 * the old record_app_events_capped bounds each entry apart, so a kind must
 * come in one entry. The AI, the hour and the tokens sent are dropped.
 */
export function mergeByKind(events: readonly AppEvent[]): AppEvent[] {
  const byKind = new Map<AppEventKind, AppEvent>();
  for (const e of events) {
    const was = byKind.get(e.kind);
    const event: AppEvent = was ?? { kind: e.kind, count: 0 };
    event.count = Math.min(event.count + e.count, perRequestCount(e.kind));
    if (e.tokensSaved !== undefined) event.tokensSaved = Math.min((event.tokensSaved ?? 0) + e.tokensSaved, event.count * SAVED_PER_USE, 100_000_000);
    byKind.set(e.kind, event);
  }
  return [...byKind.values()];
}

/** What one account may send into chats in a UTC day, in tokens: as for tokens saved. */
export const DAY_SENT = 200_000_000;

/** The arguments of record_app_events_capped, which also holds the account to the day's bounds. */
export function dailyCapArgs(userId: string, deviceId: string, events: AppEvent[]) {
  return { p_user: userId, p_device: deviceId, p_events: events, p_day_count: DAY_COUNT_PER_KIND, p_day_saved: DAY_SAVED, p_day_sent: DAY_SENT };
}

/** The five argument record_app_events_capped, from before migration 20261126100000_activity. */
export function legacyCapArgs(userId: string, deviceId: string, events: AppEvent[]) {
  return { p_user: userId, p_device: deviceId, p_events: mergeByKind(events), p_day_count: DAY_COUNT_PER_KIND, p_day_saved: DAY_SAVED };
}

/** The database call storeEvents makes: supabase-js's rpc, narrowed. */
export interface EventsDb {
  rpc(fn: string, args: Record<string, unknown>): PromiseLike<{ error: { code?: string } | null }>;
}

/** PostgREST's code, and Postgres's, for a function that is not there yet: a migration has not run. */
export const isMissingFunction = (error: { code?: string } | null | undefined): boolean => error?.code === "PGRST202" || error?.code === "42883";

/**
 * Stores a parsed batch. After migration 20261126100000_activity the six
 * argument record_app_events_capped takes every entry with its AI and
 * hour. Before it, the batch is merged by kind exactly as it was and goes
 * to the five argument one; before 20261125000000_proxy_settle, to
 * record_app_events with the per request caps alone. Null when stored.
 */
export async function storeEvents(db: EventsDb, userId: string, deviceId: string, events: AppEvent[]): Promise<{ code?: string } | null> {
  let { error } = await db.rpc("record_app_events_capped", dailyCapArgs(userId, deviceId, events));
  if (!isMissingFunction(error)) return error;
  const legacy = legacyCapArgs(userId, deviceId, events);
  ({ error } = await db.rpc("record_app_events_capped", legacy));
  if (!isMissingFunction(error)) return error;
  ({ error } = await db.rpc("record_app_events", { p_user: legacy.p_user, p_device: legacy.p_device, p_events: legacy.p_events }));
  return error;
}
