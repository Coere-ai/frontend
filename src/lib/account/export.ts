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
];

/** PostgREST's and Postgres's answers for a table or a column a migration has not made yet. */
const NO_TABLE = new Set(["42P01", "PGRST205"]);
const NO_COLUMN = new Set(["42703", "PGRST204"]);

const PAGE = 1_000;
/** Pages read from one table before the export stops and says so. Two hundred pages is years of heavy use. */
const MAX_PAGES = 200;

type Row = Record<string, unknown>;
type Read = { rows: Row[] } | { missing: true };

async function readTable(db: ExportDb, spec: TableSpec, userId: string, columns: string[], cut: string[]): Promise<Read | { noColumn: true }> {
  const rows: Row[] = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    let q = db.from(spec.table).select(columns.join(", ")).eq(spec.key, userId);
    for (const c of spec.order) q = q.order(c, { ascending: true });
    const { data, error } = await q.range(page * PAGE, page * PAGE + PAGE - 1);
    if (error) {
      if (NO_TABLE.has(error.code ?? "")) return { missing: true };
      if (NO_COLUMN.has(error.code ?? "")) return { noColumn: true };
      throw new Error(`export read failed: ${spec.table} ${error.code ?? ""}`);
    }
    const got = Array.isArray(data) ? (data as Row[]) : [];
    rows.push(...got);
    if (got.length < PAGE) return { rows };
  }
  cut.push(spec.table);
  return { rows };
}

/** One table, retried without its later columns when the database lacks them. */
async function readSpec(db: ExportDb, spec: TableSpec, userId: string, cut: string[]): Promise<Read> {
  const first = await readTable(db, spec, userId, [...spec.columns, ...(spec.later ?? [])], cut);
  if (!("noColumn" in first)) return first;
  const second = await readTable(db, spec, userId, spec.columns, cut);
  return "noColumn" in second ? { missing: true } : second;
}

export type AccountExport = {
  format: "coere-account-export";
  version: 1;
  made_at: string;
  account: { username: string | null; display_name: string | null };
  organization: { id: string; name: string } | null;
  /** Each table's rows for this person, by table name. */
  tables: Record<string, Row[]>;
  /** Tables this database does not have yet. */
  left_out: string[];
  /** Tables cut at MAX_PAGES pages. */
  cut_short: string[];
  notes: string[];
};

const NOTES = [
  "This file holds every row coere.ai keeps for your account, as stored. Your chats are never on coere.ai, so none are here.",
  "Your memory copy is a separate file. Download it from your account page with Download memory file.",
  "Device tokens and connect codes are kept only as hashes, and this file leaves those out. Network addresses are kept only as a keyed hash.",
  "Times are UTC. Money is in micros: a million is one US dollar.",
];

export async function buildExport(db: ExportDb, userId: string, now = Date.now()): Promise<AccountExport> {
  const tables: Record<string, Row[]> = {};
  const leftOut: string[] = [];
  const cut: string[] = [];
  for (const spec of EXPORT_TABLES) {
    const read = await readSpec(db, spec, userId, cut);
    if ("missing" in read) leftOut.push(spec.table);
    else tables[spec.table] = read.rows;
  }
  const profile = tables.profiles?.[0] ?? {};
  const orgId = tables.org_members?.[0]?.org_id;
  let organization: AccountExport["organization"] = null;
  if (typeof orgId === "string") {
    const { data, error } = await db.from("organizations").select("id, name").eq("id", orgId).range(0, 0);
    if (error) throw new Error(`export read failed: organizations ${error.code ?? ""}`);
    const row = Array.isArray(data) ? (data[0] as { id?: unknown; name?: unknown } | undefined) : undefined;
    if (row && typeof row.name === "string") organization = { id: orgId, name: row.name };
  }
  return {
    format: "coere-account-export",
    version: 1,
    made_at: new Date(now).toISOString(),
    account: {
      username: typeof profile.username === "string" ? profile.username : null,
      display_name: typeof profile.display_name === "string" ? profile.display_name : null,
    },
    organization,
    tables,
    left_out: leftOut,
    cut_short: cut,
    notes: NOTES,
  };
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
  };
}
export type HourLimiter = ReturnType<typeof createHourLimiter>;

/** Download my data: five an hour per account. */
export const exportLimiter = createHourLimiter(5);
/** Download memory file: twenty an hour per account. Each one only signs a link. */
export const memoryFileLimiter = createHourLimiter(20);
export const MEMORY_LINK_SECONDS = 60;

const NO_STORE = { "cache-control": "no-store" };
const problem = (status: number, error: string, extra: Record<string, string> = {}) =>
  Response.json({ error }, { status, headers: { ...NO_STORE, ...extra } });

type SessionUser = () => Promise<{ id: string } | null>;

/** GET /api/account/export: the signed in person's export as a file. */
export async function exportResponse(deps: { user: SessionUser; db: () => ExportDb; limiter: HourLimiter; now?: () => number }): Promise<Response> {
  const user = await deps.user();
  if (!user) return problem(401, "signed_out");
  const room = deps.limiter.hit(user.id);
  if (!room.ok) return problem(429, "rate_limited", { "retry-after": String(room.retryAfterSeconds) });
  const now = deps.now?.() ?? Date.now();
  let file: AccountExport;
  try {
    file = await buildExport(deps.db(), user.id, now);
  } catch {
    console.error("account export failed");
    return problem(503, "unavailable");
  }
  const day = new Date(now).toISOString().slice(0, 10);
  return new Response(JSON.stringify(file, null, 2), {
    status: 200,
    headers: {
      ...NO_STORE,
      "content-type": "application/json; charset=utf-8",
      "content-disposition": `attachment; filename="coere-account-${day}.json"`,
      "x-content-type-options": "nosniff",
    },
  });
}

/** GET /api/account/memory-file: a redirect to a 60 second link for the stored .coere file. */
export async function memoryFileResponse(deps: { user: SessionUser; link: (userId: string, seconds: number) => Promise<string | null>; limiter: HourLimiter }): Promise<Response> {
  const user = await deps.user();
  if (!user) return problem(401, "signed_out");
  const room = deps.limiter.hit(user.id);
  if (!room.ok) return problem(429, "rate_limited", { "retry-after": String(room.retryAfterSeconds) });
  const url = await deps.link(user.id, MEMORY_LINK_SECONDS).catch(() => null);
  if (!url) return problem(404, "not_found");
  return new Response(null, { status: 302, headers: { ...NO_STORE, location: url } });
}
