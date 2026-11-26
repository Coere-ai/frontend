import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";

import {
  EXPORT_TABLES,
  MEMORY_LINK_SECONDS,
  buildExport,
  createHourLimiter,
  exportResponse,
  memoryFileResponse,
  readHeld,
  type ExportDb,
} from "./export";

// A stand in for the supabase-js chains export.ts calls: select, eq,
// order, range. A table the migration has not made yet answers PostgREST's
// error for it, and so does a column.

type Row = Record<string, unknown>;

function fakeDb(tables: Record<string, Row[]>, missing: { tables?: string[]; columns?: string[]; broken?: string[] } = {}) {
  const reads: Array<{ table: string; columns: string[]; filters: Array<[string, unknown]> }> = [];
  const db = {
    from(table: string) {
      return {
        select(columns: string) {
          const cols = columns.split(",").map((c) => c.trim());
          const filters: Array<[string, unknown]> = [];
          let window: [number, number] = [0, 999];
          let by: string | null = null;
          const run = async () => {
            reads.push({ table, columns: cols, filters: [...filters] });
            if (missing.broken?.includes(table)) return { data: null, error: { code: "57014", message: "timed out" } };
            if (missing.tables?.includes(table)) return { data: null, error: { code: "PGRST205", message: "no table" } };
            if (cols.some((c) => missing.columns?.includes(c))) return { data: null, error: { code: "42703", message: "no column" } };
            let rows = (tables[table] ?? []).filter((r) => filters.every(([c, v]) => r[c] === v));
            if (by) rows = [...rows].sort((a, b) => String(a[by!]).localeCompare(String(b[by!])));
            rows = rows.slice(window[0], window[1] + 1);
            return { data: rows.map((r) => Object.fromEntries(cols.map((c) => [c, r[c] ?? null]))), error: null };
          };
          const q = {
            eq(column: string, value: unknown) {
              filters.push([column, value]);
              return q;
            },
            order(column: string) {
              by = column;
              return q;
            },
            range(from: number, to: number) {
              window = [from, to];
              return q;
            },
            then<A, B>(ok: (v: { data: unknown; error: { code?: string } | null }) => A, bad?: (e: unknown) => B) {
              return run().then(ok, bad);
            },
          };
          return q;
        },
      };
    },
  } as unknown as ExportDb;
  return { db, reads };
}

const MAYA = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";

/** Every table keyed to a person, read from the migrations, so a new one fails here until the export takes it. */
function personTables(): string[] {
  const dir = path.join(process.cwd(), "supabase/migrations");
  const sql = ["20261103000000_coere.sql", "20261124000000_build_lane_holds.sql", "20261125000000_proxy_settle.sql", "20261126100000_activity.sql"]
    .map((f) => readFileSync(path.join(dir, f), "utf8"))
    .join("\n");
  const out: string[] = [];
  for (const m of sql.matchAll(/create table if not exists public\.(\w+) \(([\s\S]*?)\n\);/g)) {
    if (/^\s*user_id\s+uuid/m.test(m[2]) || m[1] === "profiles") out.push(m[1]);
  }
  return out;
}

function world(): Record<string, Row[]> {
  const rows: Record<string, Row[]> = {};
  for (const spec of EXPORT_TABLES) {
    const mine: Row = { [spec.key]: MAYA };
    const theirs: Row = { [spec.key]: OTHER };
    for (const c of [...spec.columns, ...(spec.later ?? [])]) {
      if (c === spec.key) continue;
      mine[c] = `maya ${c}`;
      theirs[c] = `other ${c}`;
    }
    rows[spec.table] = [mine, theirs];
  }
  rows.profiles[0].username = "maya";
  rows.profiles[0].email = "maya@users.coere.ai";
  rows.devices[0].token_hash = "a".repeat(64);
  rows.devices[0].token_hint = "x9Qa";
  rows.device_codes[0].code_hash = "b".repeat(64);
  rows.org_members[0].org_id = "33333333-3333-4333-8333-333333333333";
  rows.organizations = [{ id: "33333333-3333-4333-8333-333333333333", name: "Fernhill Creative" }];
  return rows;
}

test("every table keyed to a person is in the export", () => {
  const exported = new Set(EXPORT_TABLES.map((t) => t.table));
  for (const table of personTables()) assert.ok(exported.has(table), table);
});

test("the export holds the person's own rows, with no token hash, no placeholder address and no one else's row", async () => {
  const { db, reads } = fakeDb(world());
  const file = await buildExport(db, MAYA, Date.parse("2026-11-26T09:00:00Z"));
  assert.equal(file.account.username, "maya");
  assert.equal(file.made_at, "2026-11-26T09:00:00.000Z");
  assert.equal(file.organization?.name, "Fernhill Creative");
  for (const spec of EXPORT_TABLES) assert.equal(file.tables[spec.table]?.length, 1, spec.table);
  const text = JSON.stringify(file);
  assert.ok(!text.includes("token_hash") && !text.includes("a".repeat(64)), "device token hash");
  assert.ok(!text.includes("code_hash") && !text.includes("b".repeat(64)), "connect code hash");
  assert.ok(!text.includes("token_hint") && !text.includes("x9Qa"), "token hint");
  assert.ok(!text.includes("users.coere.ai"), "placeholder address");
  assert.ok(!text.includes("other "), "another person's row");
  for (const r of reads.filter((r) => r.table !== "organizations")) {
    const spec = EXPORT_TABLES.find((s) => s.table === r.table)!;
    assert.deepEqual(r.filters, [[spec.key, MAYA]], r.table);
  }
});

test("a table or column the migration has not made yet is left out, not a failure", async () => {
  const { db } = fakeDb(world(), { tables: ["activity_daily_user", "activity_user_hours"], columns: ["share_usage", "tokens_sent"] });
  const file = await buildExport(db, MAYA);
  assert.equal(file.tables.activity_daily_user, undefined);
  assert.deepEqual(file.left_out, ["activity_daily_user", "activity_user_hours"]);
  assert.equal(file.tables.profiles?.length, 1);
  assert.equal("share_usage" in (file.tables.profiles?.[0] ?? {}), false);
  assert.equal(file.tables.app_events?.length, 1);
});

test("a long table is read a page at a time to its end", async () => {
  const rows = world();
  rows.usage_events = Array.from({ length: 2_345 }, (_, i) => ({ user_id: MAYA, id: String(i).padStart(5, "0") }));
  const { db } = fakeDb(rows);
  const file = await buildExport(db, MAYA);
  assert.equal(file.tables.usage_events?.length, 2_345);
});

test("any other failed read fails the export", async () => {
  const { db } = fakeDb(world(), { broken: ["devices"] });
  await assert.rejects(() => buildExport(db, MAYA));
});

test("the export route answers 401 signed out, the file signed in, and 429 past five an hour", async () => {
  const { db } = fakeDb(world());
  let now = 0;
  const limiter = createHourLimiter(5, () => now);
  const out = await exportResponse({ user: async () => null, db: () => db, limiter });
  assert.equal(out.status, 401);

  const deps = { user: async () => ({ id: MAYA }), db: () => db, limiter, now: () => Date.parse("2026-11-26T09:00:00Z") };
  for (let i = 0; i < 5; i++) {
    const r = await exportResponse(deps);
    assert.equal(r.status, 200);
    assert.match(r.headers.get("content-disposition") ?? "", /^attachment; filename="coere-account-2026-11-26\.json"$/);
    assert.equal(r.headers.get("cache-control"), "no-store");
    const body = (await r.json()) as { account: { username: string } };
    assert.equal(body.account.username, "maya");
  }
  const over = await exportResponse(deps);
  assert.equal(over.status, 429);
  assert.ok(Number(over.headers.get("retry-after")) > 0);
  now = 3_600_000;
  assert.equal((await exportResponse(deps)).status, 200);
});

test("the memory file route sends the caller to a link that lives 60 seconds", async () => {
  const asked: Array<[string, number]> = [];
  const link = async (id: string, seconds: number) => {
    asked.push([id, seconds]);
    return id === MAYA ? "https://files.example.invalid/memory.coere?token=t" : null;
  };
  const limiter = createHourLimiter(20, () => 0);
  assert.equal((await memoryFileResponse({ user: async () => null, link, limiter })).status, 401);
  assert.deepEqual(asked, []);

  const r = await memoryFileResponse({ user: async () => ({ id: MAYA }), link, limiter });
  assert.equal(r.status, 302);
  assert.equal(r.headers.get("location"), "https://files.example.invalid/memory.coere?token=t");
  assert.equal(r.headers.get("cache-control"), "no-store");
  assert.deepEqual(asked, [[MAYA, MEMORY_LINK_SECONDS]]);
  assert.equal(MEMORY_LINK_SECONDS, 60);

  assert.equal((await memoryFileResponse({ user: async () => ({ id: OTHER }), link, limiter })).status, 404);
});

test("the memory file route stops past its hourly limit", async () => {
  const limiter = createHourLimiter(2, () => 0);
  const deps = { user: async () => ({ id: MAYA }), link: async () => "https://files.example.invalid/m", limiter };
  assert.equal((await memoryFileResponse(deps)).status, 302);
  assert.equal((await memoryFileResponse(deps)).status, 302);
  assert.equal((await memoryFileResponse(deps)).status, 429);
});

test("Your data reads what coere.ai holds, in counts", async () => {
  const rows = world();
  rows.profiles[0] = { id: MAYA, username: "maya", display_name: "Maya Collins", created_at: "2026-09-01T10:00:00Z", share_usage: true };
  rows.devices = [
    { user_id: MAYA, id: "d1", revoked_at: null },
    { user_id: MAYA, id: "d2", revoked_at: "2026-10-01T00:00:00Z" },
    { user_id: OTHER, id: "d3", revoked_at: null },
  ];
  rows.memory_files = [{ user_id: MAYA, bytes: 48_000, uploaded_at: "2026-11-25T08:00:00Z", memories: 120, chats: 40 }];
  rows.usage_monthly = [{ user_id: MAYA, month: "2026-11", requests: 12, input_tokens: 1000, output_tokens: 500 }];
  rows.user_settings = [{ user_id: MAYA, settings: { "coere.ais": {}, "coere.browser_use": { blocked: ["https://bank.example.invalid", "https://mail.example.invalid"] } }, updated_at: "2026-11-20T00:00:00Z" }];
  rows.user_totals = [{ user_id: MAYA, chats_saved: 9, memory_sent: 4, tokens_sent: 3_200 }];
  const { db } = fakeDb(rows);
  const held = await readHeld(db, MAYA, "2026-11");
  assert.deepEqual(held, {
    username: "maya",
    displayName: "Maya Collins",
    joined: "2026-09-01T10:00:00Z",
    browsers: 1,
    memory: { bytes: 48_000, at: "2026-11-25T08:00:00Z", memories: 120 },
    month: { requests: 12, tokens: 1_500 },
    settings: { keys: 2, blockedSites: 2, at: "2026-11-20T00:00:00Z" },
    activity: { chatsSaved: 9, memorySent: 4, tokensSent: 3_200 },
  });
});
