/**
 * The admin Builds tab's shapes and words (coere-v2 docs/design/v4-thin.md
 * 8.8; docs/admin.md, Dev): thin v4's memory builds read from build_runs,
 * build_steps and build_events, which hold counts, states, classes and
 * token counts only. No chat, memory or model text reaches the tab, ever.
 * Pure and client safe, so the page, the copy text and the tests share it.
 */

export const BUILD_STATES = ["queued", "running", "waiting", "paused", "stopped", "done", "failed"] as const;
export type BuildState = (typeof BUILD_STATES)[number];

/** The states of a run that still has work; the rest have ended. */
export const ACTIVE_STATES: ReadonlySet<BuildState> = new Set(["queued", "running", "waiting", "paused"]);

/** build_events.class; `ok` is an event with no class, a job that went through. */
export const EVENT_CLASSES = ["http", "refused", "parse", "validate", "max_tokens", "empty", "stale", "limit", "ok"] as const;
export type EventClass = (typeof EVENT_CLASSES)[number];

export interface BuildRun {
  id: string;
  userId: string;
  username: string | null;
  /** The profile picture, added by the loader; null shows the initials. */
  avatarUrl?: string | null;
  kind: "first" | "update";
  state: BuildState;
  waitReason: string | null;
  stopClass: string | null;
  chats: number;
  jobsPlanned: number;
  jobsDone: number;
  jobsFailed: number;
  jobsRefused: number;
  memoriesAdded: number;
  costMicros: number;
  steps: number;
  /** Events by class, `ok` for a job that went through. */
  classes: Partial<Record<EventClass, number>>;
  startedAt: string;
  endedAt: string | null;
  updatedAt: string;
}

export interface BuildSummary {
  runs: number;
  active: number;
  costMicros: number;
  memories: number;
  /** Ended runs that cost money and saved no memory. */
  costlyEmpty: number;
  failed: number;
}

export interface BuildsPayload {
  needsMigration: boolean;
  days: number;
  summary: BuildSummary;
  runs: BuildRun[];
}

export interface BuildStep {
  seq: number;
  startedAt: string;
  endedAt: string | null;
  jobsDone: number;
  jobsFailed: number;
  calls: number;
  costMicros: number;
  endReason: string | null;
}

/** The events of one job kind, stage, class and stop reason together. */
export interface BuildEventGroup {
  jobKind: string;
  stage: string;
  class: EventClass;
  stopReason: string | null;
  n: number;
  statuses: number[];
  maxOutputTokens: number | null;
  avgOutputTokens: number | null;
  firstAt: string;
  lastAt: string;
}

export interface BuildRunDetail {
  needsMigration: boolean;
  steps: BuildStep[];
  events: BuildEventGroup[];
}

export const EMPTY_SUMMARY: BuildSummary = {
  runs: 0,
  active: 0,
  costMicros: 0,
  memories: 0,
  costlyEmpty: 0,
  failed: 0,
};
export const EMPTY_BUILDS: BuildsPayload = {
  needsMigration: false,
  days: 30,
  summary: EMPTY_SUMMARY,
  runs: [],
};

/** The ranges the tab offers, in days. */
export const BUILD_WINDOWS = [7, 30, 90] as const;

/** A range as the route reads it: one of BUILD_WINDOWS, 30 for anything else. */
export function buildDays(raw: unknown): number {
  const n = Number(raw);
  return (BUILD_WINDOWS as readonly number[]).includes(n) ? n : 30;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isRunId = (v: unknown): v is string => typeof v === "string" && UUID.test(v);

const num = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const numOrNull = (v: unknown): number | null => (v === null || v === undefined || !Number.isFinite(Number(v)) ? null : Number(v));
const str = (v: unknown): string | null => (typeof v === "string" ? v : null);
/** A short word from the database (a class, a reason), kept only when it is one: never free text. */
const word = (v: unknown): string | null => (typeof v === "string" && /^[a-z_.]{1,40}$/.test(v) ? v : null);
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

function classesOf(v: unknown): Partial<Record<EventClass, number>> {
  const out: Partial<Record<EventClass, number>> = {};
  if (!isObject(v)) return out;
  for (const c of EVENT_CLASSES) if (num(v[c]) > 0) out[c] = num(v[c]);
  return out;
}

/** One row of admin_build_runs. Null for a row that is not one. */
export function toBuildRun(r: unknown): BuildRun | null {
  if (!isObject(r) || !isRunId(r.id) || typeof r.user_id !== "string") return null;
  const state = (BUILD_STATES as readonly string[]).includes(String(r.state)) ? (r.state as BuildState) : null;
  if (!state) return null;
  return {
    id: r.id,
    userId: r.user_id,
    username: str(r.username),
    kind: r.kind === "update" ? "update" : "first",
    state,
    waitReason: word(r.wait_reason),
    stopClass: word(r.stop_class),
    chats: num(r.chats),
    jobsPlanned: num(r.jobs_planned),
    jobsDone: num(r.jobs_done),
    jobsFailed: num(r.jobs_failed),
    jobsRefused: num(r.jobs_refused),
    memoriesAdded: num(r.memories_added),
    costMicros: num(r.cost_micros),
    steps: num(r.steps),
    classes: classesOf(r.classes),
    startedAt: str(r.started_at) ?? "",
    endedAt: str(r.ended_at),
    updatedAt: str(r.updated_at) ?? str(r.started_at) ?? "",
  };
}

export function toBuildSummary(r: unknown): BuildSummary {
  const row = Array.isArray(r) ? r[0] : r;
  if (!isObject(row)) return EMPTY_SUMMARY;
  return {
    runs: num(row.runs),
    active: num(row.active),
    costMicros: num(row.cost_micros),
    memories: num(row.memories),
    costlyEmpty: num(row.costly_empty),
    failed: num(row.failed),
  };
}

/** admin_build_run's answer. */
export function toBuildRunDetail(v: unknown): BuildRunDetail {
  const d = isObject(v) ? v : {};
  const steps = (Array.isArray(d.steps) ? d.steps : []).filter(isObject).map(
    (s): BuildStep => ({
      seq: num(s.seq),
      startedAt: str(s.startedAt) ?? "",
      endedAt: str(s.endedAt),
      jobsDone: num(s.jobsDone),
      jobsFailed: num(s.jobsFailed),
      calls: num(s.calls),
      costMicros: num(s.costMicros),
      endReason: word(s.endReason),
    }),
  );
  const events = (Array.isArray(d.events) ? d.events : []).filter(isObject).map(
    (e): BuildEventGroup => ({
      jobKind: word(e.jobKind) ?? "unknown",
      stage: word(e.stage) ?? "unknown",
      class: (EVENT_CLASSES as readonly string[]).includes(String(e.class)) ? (e.class as EventClass) : "ok",
      stopReason: word(e.stopReason),
      n: num(e.n),
      statuses: (Array.isArray(e.statuses) ? e.statuses : []).map(Number).filter((s) => Number.isInteger(s) && s >= 0 && s <= 999),
      maxOutputTokens: numOrNull(e.maxOutputTokens),
      avgOutputTokens: numOrNull(e.avgOutputTokens),
      firstAt: str(e.firstAt) ?? "",
      lastAt: str(e.lastAt) ?? "",
    }),
  );
  return { needsMigration: false, steps, events };
}

/** The flag doc 8.8 asks for: a run that cost money and saved no memory. An active run is not flagged until it ends. */
export const costlyEmpty = (r: Pick<BuildRun, "costMicros" | "memoriesAdded" | "state">): boolean => r.costMicros > 0 && r.memoriesAdded === 0 && !ACTIVE_STATES.has(r.state);

export type RunTone = "negative" | "warning" | "positive" | "active" | "quiet";

/** The dot's tone: red for a failed run or one that saved nothing for money, amber for a wait, blue while it runs, green when done. */
export function runTone(r: Pick<BuildRun, "costMicros" | "memoriesAdded" | "state">): RunTone {
  if (r.state === "failed" || costlyEmpty(r)) return "negative";
  if (r.state === "waiting" || r.state === "paused") return "warning";
  if (r.state === "queued" || r.state === "running") return "active";
  if (r.state === "done") return "positive";
  return "quiet";
}

export const STATE_WORD: Record<BuildState, string> = {
  queued: "Queued",
  running: "Running",
  waiting: "Waiting",
  paused: "Paused",
  stopped: "Stopped",
  done: "Done",
  failed: "Failed",
};

export const KIND_WORD: Record<BuildRun["kind"], string> = {
  first: "First build",
  update: "Update",
};

/** Plain words for each event class, as the detail's list shows them. */
export const CLASS_WORD: Record<EventClass, string> = {
  http: "HTTP error",
  refused: "Refused",
  parse: "Did not parse",
  validate: "Failed validation",
  max_tokens: "Hit max tokens",
  empty: "Empty answer",
  stale: "Stale",
  limit: "Limit",
  ok: "Went through",
};

/** The failure classes of a run, most first, without `ok`. */
export function failureClasses(classes: BuildRun["classes"]): Array<{ cls: EventClass; n: number }> {
  return EVENT_CLASSES.filter((c) => c !== "ok" && (classes[c] ?? 0) > 0)
    .map((cls) => ({ cls, n: classes[cls] ?? 0 }))
    .sort((a, b) => b.n - a.n || a.cls.localeCompare(b.cls));
}

/** The line's failure column: the top class with its count, and how many more classes. Empty with none. */
export function failureLine(classes: BuildRun["classes"]): string {
  const all = failureClasses(classes);
  if (!all.length) return "";
  const [top, ...rest] = all;
  return `${top!.cls} ${top!.n.toLocaleString("en-US")}${rest.length ? ` +${rest.length}` : ""}`;
}

/** The state as the line says it, with why a waiting run waits or why a stopped run stopped. */
export function stateLine(r: Pick<BuildRun, "state" | "waitReason" | "stopClass">): string {
  const reason = r.state === "waiting" || r.state === "paused" ? r.waitReason : r.state === "stopped" || r.state === "failed" ? r.stopClass : null;
  return reason ? `${STATE_WORD[r.state]}, ${reason.replace(/_/g, " ")}` : STATE_WORD[r.state];
}

export type BuildFilter = "all" | "empty" | "active" | "failed";

/** The runs a filter and, when one is picked, an account keep. */
export function filterRuns(runs: readonly BuildRun[], filter: BuildFilter, userId: string | null): BuildRun[] {
  return runs.filter((r) => {
    if (userId && r.userId !== userId) return false;
    if (filter === "empty") return costlyEmpty(r);
    if (filter === "active") return ACTIVE_STATES.has(r.state);
    if (filter === "failed") return r.state === "failed";
    return true;
  });
}

const usd = (micros: number): string => `$${(micros / 1_000_000).toFixed(2)}`;

/** A run as plain text for the clipboard: ids, counts, states and classes only. */
export function runText(r: BuildRun, detail?: BuildRunDetail | null): string {
  const lines = [
    `Run ${r.id}`,
    `Account ${r.username ?? r.userId} (${r.userId})`,
    `${KIND_WORD[r.kind]}, ${stateLine(r)}`,
    `Started ${r.startedAt}${r.endedAt ? `, ended ${r.endedAt}` : ""}`,
    `Chats ${r.chats}, jobs ${r.jobsDone} done of ${r.jobsPlanned}, ${r.jobsFailed} failed, ${r.jobsRefused} refused`,
    `Memories added ${r.memoriesAdded}, cost ${usd(r.costMicros)}, steps ${r.steps}`,
  ];
  if (costlyEmpty(r)) lines.push("Cost money and saved no memory");
  const fails = failureClasses(r.classes);
  if (fails.length) lines.push(`Failures: ${fails.map((f) => `${f.cls} ${f.n}`).join(", ")}`);
  if (detail?.events.length) {
    lines.push("Events:");
    for (const g of detail.events) {
      const tokens = g.maxOutputTokens !== null ? `, output tokens max ${g.maxOutputTokens} avg ${g.avgOutputTokens ?? 0}` : "";
      lines.push(`  ${g.n} x ${g.jobKind} ${g.stage} ${g.class}${g.stopReason ? ` stop ${g.stopReason}` : ""}${g.statuses.length ? ` status ${g.statuses.join("/")}` : ""}${tokens}`);
    }
  }
  return lines.join("\n");
}

/** How long a step took, as "4 min 30 s", "50 s", or "running". */
export function stepTime(s: Pick<BuildStep, "startedAt" | "endedAt">): string {
  if (!s.endedAt) return "running";
  const secs = Math.max(0, Math.round((Date.parse(s.endedAt) - Date.parse(s.startedAt)) / 1000));
  if (!Number.isFinite(secs)) return "";
  const m = Math.floor(secs / 60);
  return m ? `${m} min${secs % 60 ? ` ${secs % 60} s` : ""}` : `${secs} s`;
}
