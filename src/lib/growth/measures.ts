import { isRecord } from "../v1/body";
import { aiOf, hourOf, type AppEventAi } from "../v1/events";

/**
 * Timings and sizes from the extension (docs/accounts.md 6.7 and 8.9): the
 * optional `measures` array of POST /api/v1/events, kept apart from the
 * counts so an older site ignores it and a bad measure never costs the
 * counts. Each entry is checked alone; a bad one is dropped, never the
 * request. Numbers only: no text ever rides in a measure.
 */

export const MEASURE_KINDS = ["chat_save", "extract_all", "memory_build", "context_import", "transfer"] as const;
export type MeasureKind = (typeof MEASURE_KINDS)[number];

export const MAX_MEASURES = 50;
/** What one account may add of one kind in a UTC day, across its devices. */
export const DAY_RUNS = 20_000;

type Field = "ms" | "hist" | "chars" | "chats" | "failures" | "memories" | "firstBuilds" | "sourceTokens" | "injectedTokens" | "tokensMoved";

export interface Measure {
  kind: MeasureKind;
  runs: number;
  ai?: AppEventAi;
  hour?: string;
  ms?: number;
  hist?: number[];
  chars?: number;
  chats?: number;
  failures?: number;
  memories?: number;
  firstBuilds?: number;
  sourceTokens?: number;
  injectedTokens?: number;
  tokensMoved?: number;
}

const DAY_MS = 604_800_000;

/** Each field a kind takes, with its most per run. */
const FIELDS: Record<MeasureKind, Partial<Record<Field, number>>> = {
  chat_save: { ms: 600_000, hist: 1, chars: 10_000_000 },
  extract_all: { ms: DAY_MS, hist: 1, chats: 100_000, failures: 100_000 },
  memory_build: { ms: DAY_MS, hist: 1, chats: 100_000, memories: 1_000_000, firstBuilds: 1 },
  context_import: { memories: 10_000, sourceTokens: 100_000_000, injectedTokens: 100_000_000 },
  transfer: { tokensMoved: 100_000_000 },
};

const ALL_FIELDS: readonly Field[] = ["ms", "hist", "chars", "chats", "failures", "memories", "firstBuilds", "sourceTokens", "injectedTokens", "tokensMoved"];
const KINDS: ReadonlySet<string> = new Set(MEASURE_KINDS);
const intIn = (v: unknown, min: number, max: number): v is number => typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;

/** One entry, or null when anything about it is off. */
function readOne(e: unknown, now: number): Measure | null {
  if (!isRecord(e) || typeof e.kind !== "string" || !KINDS.has(e.kind)) return null;
  const kind = e.kind as MeasureKind;
  if (!intIn(e.runs, 1, 10_000)) return null;
  const runs = e.runs;
  const allowed = FIELDS[kind];
  const out: Measure = { kind, runs };
  for (const key of Object.keys(e)) {
    if (key === "kind" || key === "runs" || key === "ai" || key === "hour") continue;
    if (!(ALL_FIELDS as readonly string[]).includes(key) || !(key in allowed)) return null;
  }
  for (const field of ALL_FIELDS) {
    const v = e[field];
    if (v === undefined) continue;
    if (field === "hist") {
      if (!Array.isArray(v) || v.length !== 12 || !v.every((n) => intIn(n, 0, runs))) return null;
      if ((v as number[]).reduce((a, b) => a + b, 0) > runs) return null;
      out.hist = [...(v as number[])];
      continue;
    }
    const per = allowed[field] as number;
    if (!intIn(v, 0, runs * per)) return null;
    out[field] = v;
  }
  const ai = kind === "memory_build" ? "" : aiOf(e.ai);
  if (ai) out.ai = ai;
  const hour = hourOf(e.hour, now);
  if (hour) out.hour = hour;
  return out;
}

const SUMMED: readonly Exclude<Field, "hist">[] = ["ms", "chars", "chats", "failures", "memories", "firstBuilds", "sourceTokens", "injectedTokens", "tokensMoved"];

/**
 * The valid entries of a body's `measures`, at most 50, with entries of one
 * kind, AI and hour summed into one, and how many were dropped. A body with
 * no `measures` answers none and drops none.
 */
export function parseMeasures(body: unknown, now = Date.now()): { measures: Measure[]; dropped: number } {
  if (!isRecord(body) || body.measures === undefined) return { measures: [], dropped: 0 };
  if (!Array.isArray(body.measures)) return { measures: [], dropped: 1 };
  const list = body.measures as unknown[];
  let dropped = Math.max(0, list.length - MAX_MEASURES);
  const byKey = new Map<string, Measure>();
  for (const raw of list.slice(0, MAX_MEASURES)) {
    const m = readOne(raw, now);
    if (!m) {
      dropped += 1;
      continue;
    }
    const key = `${m.kind}|${m.ai ?? ""}|${m.hour ?? ""}`;
    const was = byKey.get(key);
    if (!was) {
      byKey.set(key, m);
      continue;
    }
    was.runs += m.runs;
    for (const f of SUMMED) if (m[f] !== undefined) was[f] = (was[f] ?? 0) + (m[f] as number);
    if (m.hist) was.hist = (was.hist ?? new Array(12).fill(0)).map((n, i) => n + (m.hist as number[])[i]);
  }
  return { measures: [...byKey.values()], dropped };
}

/** Whether a body may carry an empty `events` list: only when it has measures to send. */
export function hasMeasures(body: unknown): boolean {
  return isRecord(body) && Array.isArray(body.measures) && body.measures.length > 0;
}
