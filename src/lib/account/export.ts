/**
 * Download my data and Download memory file on /account (docs/accounts.md
 * 7, privacy/P2 and P3). The export is one JSON file of every row coere.ai
 * keeps keyed to the signed in person, read with the secret key and every
 * query scoped to their own id. It names each column it takes, so a device
 * token's hash and hint, a connect code's hash, the made up sign in address
 * at users.coere.ai and another person's id (who invited or added them) are
 * never in it. A table or column a migration has not made yet is left out
 * and named in `left_out`, so the export works before the migration runs.
 *
 * The memory file itself stays a .coere file in Storage: Download memory
 * file sends the session to a signed link that lives 60 seconds, the same
 * link GET /api/v1/memory gives a device token, so a lost laptop does not
 * lock it away.
 *
 * Pure: the routes hand in the session, the database and the link, so the
 * tests stand in for each.
 */

export type DbError = { code?: string; message?: string };

type Page = PromiseLike<{ data: unknown; error: DbError | null }>;
interface Query extends Page {
  eq(column: string, value: unknown): Query;
  order(column: string, options?: { ascending?: boolean }): Query;
  range(from: number, to: number): Query;
}

/** The supabase-js chains this file calls, narrowed so a test can stand in for them. */
export interface ExportDb {
  from(table: string): { select(columns: string): Query };
}

export type TableSpec = {
  table: string;
  /** The name in the file, when one table is read twice by two keys (a referral as referrer and as friend). */
  name?: string;
  /** The column that holds the person's id. */
  key: string;
  columns: string[];
  /** Columns a later migration adds. Left out, with no error, when the database lacks them. */
  later?: string[];
  /** A unique order, so paging neither skips nor repeats a row. */
  order: string[];
};

/** Every table keyed to a person (export.test.ts reads the migrations to hold this complete). */
export const EXPORT_TABLES: TableSpec[] = [
  {
    table: "profiles",
    key: "id",
    columns: ["id", "username", "display_name", "plan_id", "monthly_limit_micros", "lifetime_limit_micros", "daily_limit_micros", "first_build_limit_micros", "first_build_at", "first_build_mark_micros", "status", "memory_sync", "include_sensitive", "created_at", "updated_at", "last_seen_at"],
    later: ["share_usage", "share_usage_at"],
    order: ["id"],
  },
  { table: "devices", key: "user_id", columns: ["id", "name", "extension_id", "extension_version", "created_at", "last_used_at", "revoked_at", "revoked_reason"], order: ["created_at", "id"] },
  { table: "device_codes", key: "user_id", columns: ["extension_id", "device_name", "created_at", "expires_at", "used_at"], order: ["created_at"] },
  { table: "org_members", key: "user_id", columns: ["org_id", "role", "access", "share_memory", "joined_at"], order: ["org_id"] },
  { table: "org_invites", key: "user_id", columns: ["id", "org_id", "role", "created_at", "expires_at", "accepted_at", "declined_at", "revoked_at"], order: ["created_at", "id"] },
  { table: "memory_files", key: "user_id", columns: ["bytes", "index_bytes", "digest", "format_version", "generator_version", "memories", "entities", "links", "chats", "documents", "sections", "includes_quotes", "includes_sensitive", "device_id", "uploaded_at"], order: ["user_id"] },
  { table: "user_settings", key: "user_id", columns: ["settings", "version", "updated_at", "updated_by"], order: ["user_id"] },
  { table: "usage_events", key: "user_id", columns: ["id", "device_id", "kind", "model", "input_tokens", "output_tokens", "cache_write_tokens", "cache_read_tokens", "cost_micros", "status", "duration_ms", "request_id", "created_at"], order: ["id"] },
  { table: "usage_monthly", key: "user_id", columns: ["month", "requests", "input_tokens", "output_tokens", "cost_micros", "updated_at"], order: ["month"] },
  { table: "usage_daily", key: "user_id", columns: ["day", "requests", "input_tokens", "output_tokens", "cache_write_tokens", "cache_read_tokens", "cost_micros", "updated_at"], order: ["day"] },
  { table: "ai_batches", key: "user_id", columns: ["id", "device_id", "request_count", "reserved_micros", "created_at", "metered_at"], order: ["created_at", "id"] },
  { table: "spend_holds", key: "user_id", columns: ["id", "amount_micros", "expires_at", "created_at"], later: ["expected_micros", "charge_micros"], order: ["created_at", "id"] },
  { table: "app_events", key: "user_id", columns: ["id", "device_id", "kind", "count", "tokens_saved", "created_at"], later: ["ai", "used_at", "tokens_sent"], order: ["id"] },
  { table: "security_events", key: "user_id", columns: ["id", "org_id", "kind", "ip_hash", "country", "created_at"], order: ["id"] },
  {
    table: "user_totals",
    key: "user_id",
    columns: ["requests", "input_tokens", "output_tokens", "cache_read_tokens", "cache_write_tokens", "cost_micros", "tokens_saved", "context_imports", "transfers", "extractions", "cori_chats", "action_runs", "memories", "entities", "links", "chats", "storage_bytes", "updated_at"],
    later: ["chats_saved", "memory_sent", "tokens_sent"],
    order: ["user_id"],
  },
  { table: "activity_daily_user", key: "user_id", columns: ["day", "kind", "ai", "uses", "tokens_saved", "tokens_sent"], order: ["day", "kind", "ai"] },
  { table: "activity_user_hours", key: "user_id", columns: ["month", "dow", "hour", "uses", "chats_saved", "memory_sent", "tokens_sent"], order: ["month", "dow", "hour"] },
  // Migration 20261210000000_growth. Never another person's id: a referral shows only its own side.
  { table: "growth_signups", key: "user_id", columns: ["source", "utm_source", "utm_medium", "utm_campaign", "created_at"], order: ["created_at"] },
  { table: "growth_referral_codes", key: "user_id", columns: ["code", "created_at"], order: ["created_at"] },
  { table: "growth_referrals", key: "referrer_user_id", columns: ["id", "status", "created_at", "qualified_at", "rewarded_at", "expired_at", "voided_at"], order: ["id"] },
  { table: "growth_referrals", name: "growth_referrals_as_friend", key: "referred_user_id", columns: ["status", "created_at", "qualified_at"], order: ["created_at"] },
  { table: "growth_credit_ledger", key: "user_id", columns: ["amount_micros", "reason", "created_at"], order: ["created_at", "id"] },
  { table: "growth_plan_grants", key: "user_id", columns: ["plan_id", "source", "starts_at", "ends_at", "ended_at", "end_reason"], order: ["created_at", "id"] },
  { table: "growth_invite_redemptions", key: "user_id", columns: ["via", "created_at"], order: ["created_at", "id"] },
  { table: "growth_installs", key: "user_id", columns: ["install_id", "version", "lang", "created_at", "linked_at", "uninstalled_at", "uninstall_reason", "uninstall_note"], order: ["created_at", "install_id"] },
  { table: "growth_events", key: "user_id", columns: ["kind", "reason", "created_at"], order: ["created_at", "id"] },
  { table: "growth_active_days", key: "user_id", columns: ["day"], order: ["day"] },
  { table: "activity_measure_user_day", key: "user_id", columns: ["day", "kind", "runs"], order: ["day", "kind"] },
];

/** PostgREST's and Postgres's answers for a table or a column a migration has not made yet. */
const NO_TABLE = new Set(["42P01", "PGRST205"]);
const NO_COLUMN = new Set(["42703", "PGRST204"]);

const PAGE = 1_000;
/** Pages read from one table before the export stops and says so. Two hundred pages is years of heavy use. */
const MAX_PAGES = 200;

type Row = Record<string, unknown>;

/**
 * One table a page at a time: yields each page's rows, or `missing` once
 * when the database lacks the table. A later column the database lacks is
 * dropped on the first page and the table read again without it.
 */
async function* tablePages(db: ExportDb, spec: TableSpec, userId: string, cut: string[]): AsyncGenerator<Row[] | "missing"> {
  let columns = [...spec.columns, ...(spec.later ?? [])];
  for (let page = 0; page < MAX_PAGES; page++) {
    let q = db.from(spec.table).select(columns.join(", ")).eq(spec.key, userId);
    for (const c of spec.order) q = q.order(c, { ascending: true });
    const { data, error } = await q.range(page * PAGE, page * PAGE + PAGE - 1);
    if (error) {
      const code = error.code ?? "";
      if (page === 0 && NO_TABLE.has(code)) {
        yield "missing";
        return;
      }
      if (page === 0 && NO_COLUMN.has(code) && columns.length > spec.columns.length) {
        columns = spec.columns;
        page = -1;
        continue;
      }
      if (page === 0 && NO_COLUMN.has(code)) {
        yield "missing";
        return;
      }
      throw new Error(`export read failed: ${spec.table} ${code}`);
    }
    const got = Array.isArray(data) ? (data as Row[]) : [];
    yield got;
    if (got.length < PAGE) return;
  }
  cut.push(spec.name ?? spec.table);
}

/** A small table read whole, for the head of the file. */
async function readWhole(db: ExportDb, spec: TableSpec, userId: string, cut: string[]): Promise<Row[] | "missing"> {
  const rows: Row[] = [];
  for await (const page of tablePages(db, spec, userId, cut)) {
    if (page === "missing") return "missing";
    rows.push(...page);
  }
  return rows;
}

export type AccountExport = {
  format: "coere-account-export";
  version: 1;
  made_at: string;
  account: { username: string | null; display_name: string | null };
  organization: { id: string; name: string } | null;
  notes: string[];
  /** Each table's rows for this person, by table name. */
  tables: Record<string, Row[]>;
  /** Tables this database does not have yet. */
  left_out: string[];
  /** Tables cut at MAX_PAGES pages. */
  cut_short: string[];
};

const NOTES = [
  "This file holds every row coere.ai keeps for your account, as stored. Your chats are never on coere.ai, so none are here.",
  "Your memory copy is a separate file. Download it from your account page with Download memory file.",
  "Device tokens and connect codes are kept only as hashes, and this file leaves those out. Network addresses are kept only as a keyed hash.",
  "Times are UTC. Money is in micros: a million is one US dollar.",
];

/** The head of the file reads these first, so it can name the account and its organization. */
const HEAD_TABLES = new Set(["profiles", "org_members"]);

/**
 * The export as JSON text, one piece per page of rows, so the answer
 * streams and never sits whole in memory. A Vercel function's buffered
 * answer stops at 4.5 MB, and an active account's usage_events alone passes
 * that (about 350 bytes a row). The first piece comes only after the
 * profile and organization are read, so a failed start throws before any
 * byte is sent. A read that fails later throws mid stream, and the download
 * breaks rather than ending as a file that looks whole.
 */
export async function* exportPieces(db: ExportDb, userId: string, now = Date.now()): AsyncGenerator<string> {
  const leftOut: string[] = [];
  const cut: string[] = [];
  const head = new Map<string, Row[] | "missing">();
  for (const spec of EXPORT_TABLES) if (HEAD_TABLES.has(spec.table)) head.set(spec.table, await readWhole(db, spec, userId, cut));
  const profiles = head.get("profiles");
  const members = head.get("org_members");
  const profile = (Array.isArray(profiles) ? profiles[0] : undefined) ?? {};
  const orgId = Array.isArray(members) ? members[0]?.org_id : undefined;
  let organization: AccountExport["organization"] = null;
  if (typeof orgId === "string") {
    const { data, error } = await db.from("organizations").select("id, name").eq("id", orgId).range(0, 0);
    if (error) throw new Error(`export read failed: organizations ${error.code ?? ""}`);
    const row = Array.isArray(data) ? (data[0] as { id?: unknown; name?: unknown } | undefined) : undefined;
    if (row && typeof row.name === "string") organization = { id: orgId, name: row.name };
  }
  const top = {
    format: "coere-account-export",
    version: 1,
    made_at: new Date(now).toISOString(),
    account: {
      username: typeof profile.username === "string" ? profile.username : null,
      display_name: typeof profile.display_name === "string" ? profile.display_name : null,
    },
    organization,
    notes: NOTES,
  };
  const open = JSON.stringify(top, null, 2);
  yield `${open.slice(0, -2)},\n  "tables": {`;

  let firstTable = true;
  const rowsText = (rows: Row[]) => rows.map((r) => `      ${JSON.stringify(r)}`).join(",\n");
  for (const spec of EXPORT_TABLES) {
    const known = head.get(spec.table);
    const pages: AsyncIterable<Row[] | "missing"> = known === undefined ? tablePages(db, spec, userId, cut) : (async function* () { yield known; })();
    let started = false;
    let any = false;
    for await (const page of pages) {
      if (page === "missing") {
        leftOut.push(spec.name ?? spec.table);
        break;
      }
      let text = "";
      if (!started) {
        text += `${firstTable ? "" : ","}\n    ${JSON.stringify(spec.name ?? spec.table)}: [`;
        started = true;
        firstTable = false;
      }
      if (page.length) {
        text += `${any ? "," : ""}\n${rowsText(page)}`;
        any = true;
      }
      yield text;
    }
    if (started) yield any ? "\n    ]" : "]";
  }
  yield `${firstTable ? "" : "\n  "}},\n  "left_out": ${JSON.stringify(leftOut)},\n  "cut_short": ${JSON.stringify(cut)}\n}\n`;
}

/** The whole export as one object. For tests and small reads; the route streams exportPieces. */
export async function buildExport(db: ExportDb, userId: string, now = Date.now()): Promise<AccountExport> {
  let text = "";
  for await (const piece of exportPieces(db, userId, now)) text += piece;
  return JSON.parse(text) as AccountExport;
}

/** What /account's Your data shows: counts and dates only. */
export type Held = {
  username: string | null;
  displayName: string | null;
  joined: string | null;
  browsers: number;
  memory: { bytes: number; at: string | null; memories: number } | null;
  month: { requests: number; tokens: number };
  settings: { keys: number; blockedSites: number; at: string | null } | null;
  /** Null when the person does not share usage statistics, or before the migration. */
  activity: { chatsSaved: number; memorySent: number; tokensSent: number } | null;
};

const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && /^\d+$/.test(v) ? Number(v) : 0);
const str = (v: unknown): string | null => (typeof v === "string" ? v : null);

async function rowsOf(db: ExportDb, table: string, columns: string, filters: Array<[string, unknown]>, limit = PAGE): Promise<{ rows: Row[]; error: DbError | null }> {
  let q = db.from(table).select(columns);
  for (const [c, v] of filters) q = q.eq(c, v);
  const { data, error } = await q.range(0, limit - 1);
  return { rows: Array.isArray(data) ? (data as Row[]) : [], error };
}

/** The summary of what coere.ai holds for `userId`, for the month key `month` (its first day, as monthKey gives it). A failed read throws. */
export async function readHeld(db: ExportDb, userId: string, month: string): Promise<Held> {
  const must = (r: { rows: Row[]; error: DbError | null }, table: string) => {
    if (r.error) throw new Error(`your data read failed: ${table} ${r.error.code ?? ""}`);
    return r.rows;
  };
  let profile = await rowsOf(db, "profiles", "username, display_name, created_at, share_usage", [["id", userId]], 1);
  if (profile.error && NO_COLUMN.has(profile.error.code ?? "")) profile = await rowsOf(db, "profiles", "username, display_name, created_at", [["id", userId]], 1);
  const [devices, memory, usage, settings] = await Promise.all([
    rowsOf(db, "devices", "id, revoked_at", [["user_id", userId]]),
    rowsOf(db, "memory_files", "bytes, uploaded_at, memories", [["user_id", userId]], 1),
    rowsOf(db, "usage_monthly", "requests, input_tokens, output_tokens", [["user_id", userId], ["month", month]], 1),
    rowsOf(db, "user_settings", "settings, updated_at", [["user_id", userId]], 1),
  ]);
  const p = must(profile, "profiles")[0] ?? {};
  const m = must(memory, "memory_files")[0];
  const u = must(usage, "usage_monthly")[0] ?? {};
  const s = must(settings, "user_settings")[0];
  const values = s && typeof s.settings === "object" && s.settings !== null ? (s.settings as Record<string, unknown>) : null;
  const browserUse = values?.["coere.browser_use"];
  const blocked = browserUse && typeof browserUse === "object" ? (browserUse as { blocked?: unknown }).blocked : undefined;

  let activity: Held["activity"] = null;
  if (p.share_usage === true) {
    const totals = await rowsOf(db, "user_totals", "chats_saved, memory_sent, tokens_sent", [["user_id", userId]], 1);
    if (!totals.error) {
      const t = totals.rows[0] ?? {};
      activity = { chatsSaved: num(t.chats_saved), memorySent: num(t.memory_sent), tokensSent: num(t.tokens_sent) };
    } else if (!NO_COLUMN.has(totals.error.code ?? "")) must(totals, "user_totals");
  }
  return {
    username: str(p.username),
    displayName: str(p.display_name),
    joined: str(p.created_at),
    browsers: must(devices, "devices").filter((d) => !d.revoked_at).length,
    memory: m ? { bytes: num(m.bytes), at: str(m.uploaded_at), memories: num(m.memories) } : null,
    month: { requests: num(u.requests), tokens: num(u.input_tokens) + num(u.output_tokens) },
    settings: values ? { keys: Object.keys(values).length, blockedSites: Array.isArray(blocked) ? blocked.length : 0, at: str(s?.updated_at) } : null,
    activity,
  };
}

/** A fixed one hour window per key, in this server instance's memory. */
export function createHourLimiter(limit: number, now: () => number = Date.now) {
  const windows = new Map<string, { count: number; resetAt: number }>();
  return {
    hit(key: string): { ok: true } | { ok: false; retryAfterSeconds: number } {
      const t = now();
      const w = windows.get(key);
      if (!w || t >= w.resetAt) {
        if (windows.size > 10_000) for (const [k, v] of windows) if (t >= v.resetAt) windows.delete(k);
        windows.set(key, { count: 1, resetAt: t + 3_600_000 });
        return limit >= 1 ? { ok: true } : { ok: false, retryAfterSeconds: 3600 };
      }
      w.count += 1;
      return w.count <= limit ? { ok: true } : { ok: false, retryAfterSeconds: Math.max(1, Math.ceil((w.resetAt - t) / 1000)) };
    },
    /** Gives back one press that made no file, so a failure does not use up the hour. */
    refund(key: string): void {
      const w = windows.get(key);
      if (w && now() < w.resetAt && w.count > 0) w.count -= 1;
    },
  };
}
/**
 * What the two routes count presses with. The routes hand them the shared
 * limiter (LIMITS["export.user"], five an hour, and LIMITS["memory_file.user"],
 * twenty an hour, each one only signs a link), which holds across server
 * instances; the tests hand them createHourLimiter.
 */
export interface HourLimiter {
  hit(key: string): { ok: true } | { ok: false; retryAfterSeconds: number } | Promise<{ ok: true } | { ok: false; retryAfterSeconds: number }>;
  refund(key: string): void | Promise<void>;
}
export const MEMORY_LINK_SECONDS = 60;

const NO_STORE = { "cache-control": "no-store" };
const problem = (status: number, error: string, extra: Record<string, string> = {}) =>
  Response.json({ error }, { status, headers: { ...NO_STORE, ...extra } });

type SessionUser = () => Promise<{ id: string } | null>;

/**
 * GET /api/account/export: the signed in person's export as a file. The
 * body streams a page of rows at a time (exportPieces), so its size has no
 * bound from the host. A press that makes no file, because the start or a
 * later read failed, is given back to the limiter.
 */
export async function exportResponse(deps: { user: SessionUser; db: () => ExportDb; limiter: HourLimiter; now?: () => number }): Promise<Response> {
  const user = await deps.user();
  if (!user) return problem(401, "signed_out");
  const room = await deps.limiter.hit(user.id);
  if (!room.ok) return problem(429, "rate_limited", { "retry-after": String(room.retryAfterSeconds) });
  const now = deps.now?.() ?? Date.now();
  const failed = () => {
    void deps.limiter.refund(user.id);
    console.error("account export failed");
  };
  const pieces = exportPieces(deps.db(), user.id, now);
  let first: IteratorResult<string>;
  try {
    first = await pieces.next();
  } catch {
    failed();
    return problem(503, "unavailable");
  }
  const encoder = new TextEncoder();
  let pending: string | null = first.done ? null : first.value;
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      if (pending !== null) {
        controller.enqueue(encoder.encode(pending));
        pending = null;
        return;
      }
      try {
        const next = await pieces.next();
        if (next.done) controller.close();
        else controller.enqueue(encoder.encode(next.value));
      } catch {
        failed();
        controller.error(new Error("account export failed"));
      }
    },
    async cancel() {
      await pieces.return(undefined);
    },
  });
  const day = new Date(now).toISOString().slice(0, 10);
  return new Response(body, {
    status: 200,
    headers: {
      ...NO_STORE,
      "content-type": "application/json; charset=utf-8",
      "content-disposition": `attachment; filename="coere-account-${day}.json"`,
      "x-content-type-options": "nosniff",
    },
  });
}

/**
 * GET /api/account/memory-file: a redirect to a 60 second link for the
 * stored .coere file. With `json` (the account page's button, ?link=1) the
 * link comes back as JSON instead, so the page can show why when there is
 * none. A press that finds no file is given back to the limiter.
 */
export async function memoryFileResponse(deps: {
  user: SessionUser;
  link: (userId: string, seconds: number) => Promise<string | null>;
  limiter: HourLimiter;
  json?: boolean;
}): Promise<Response> {
  const user = await deps.user();
  if (!user) return problem(401, "signed_out");
  const room = await deps.limiter.hit(user.id);
  if (!room.ok) return problem(429, "rate_limited", { "retry-after": String(room.retryAfterSeconds) });
  const url = await deps.link(user.id, MEMORY_LINK_SECONDS).catch(() => null);
  if (!url) {
    await deps.limiter.refund(user.id);
    return problem(404, "not_found");
  }
  if (deps.json) return Response.json({ url, seconds: MEMORY_LINK_SECONDS }, { headers: NO_STORE });
  return new Response(null, { status: 302, headers: { ...NO_STORE, location: url } });
}
