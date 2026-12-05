import assert from "node:assert/strict";
import { createServer, type IncomingMessage, type Server } from "node:http";
import { createRequire, register } from "node:module";
import { after, before, beforeEach, describe, it } from "node:test";

// The route and readAccount run as they do on the server, through the real
// supabase-js client, against a stand in for PostgREST that can lack what
// migration 20261126100000_activity adds: a column (42703) or a function
// (PGRST202, or Postgres's 42883). `server-only` throws outside a server
// bundle, so it loads as an empty module here, for require and for import.
const local = createRequire(`${process.cwd()}/package.json`);
const serverOnly = local.resolve("server-only");
local.cache[serverOnly] = { id: serverOnly, filename: serverOnly, loaded: true, exports: {} } as NodeJS.Module;
register(
  `data:text/javascript,${encodeURIComponent(
    "export async function resolve(s, c, next) { return s === 'server-only' ? { url: 'data:text/javascript,', shortCircuit: true } : next(s, c); }",
  )}`,
);

const USER = "00000000-0000-4000-8000-0000000000a1";
const DEVICE = "00000000-0000-4000-8000-0000000000d1";
const TOKEN = `coere_dev_${"a".repeat(43)}`;

interface Call {
  fn: string;
  args: Record<string, unknown>;
}

const db = {
  /** "name/argument count" of functions that are not there. */
  missing: new Set<string>(),
  missingCode: "PGRST202",
  /** Columns of profiles that are not there. */
  missingColumns: new Set<string>(),
  shareUsage: true as boolean,
  calls: [] as Call[],
};

const DEVICE_ROW = {
  device_id: DEVICE, user_id: USER, status: "active", plan_id: "free", monthly_limit_micros: 5_000_000, lifetime_limit_micros: null,
  storage_limit_bytes: 1_000_000, requests_per_minute: 600, month_cost_micros: 0, lifetime_cost_micros: 0, memory_sync: true,
  include_sensitive: false, org_id: null, daily_limit_micros: null, day_cost_micros: 0, first_build_done: true,
  first_build_limit_micros: 0, first_build_cost_micros: 0,
};

const TABLES: Record<string, Record<string, unknown> | null> = {
  plans: { id: "free", name: "Free", storage_limit_bytes: 1_000_000 },
  usage_monthly: null,
  memory_files: null,
  devices: { id: DEVICE, name: "Chrome" },
  org_members: null,
  user_totals: { tokens_saved: 0, input_tokens: 0, output_tokens: 0, cost_micros: 0, memories: 0, chats: 0 },
  user_settings: null,
};

const read = (req: IncomingMessage): Promise<string> =>
  new Promise((resolve) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
  });

let server: Server;

before(async () => {
  server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://fake");
    const send = (status: number, body?: unknown) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(body === undefined ? "" : JSON.stringify(body));
    };
    const one = (row: Record<string, unknown> | null) => {
      const wantsObject = String(req.headers.accept ?? "").includes("vnd.pgrst.object");
      send(200, wantsObject ? row : row ? [row] : []);
    };
    if (url.pathname.startsWith("/rest/v1/rpc/")) {
      const fn = url.pathname.slice("/rest/v1/rpc/".length);
      const args = JSON.parse((await read(req)) || "{}") as Record<string, unknown>;
      db.calls.push({ fn, args });
      if (db.missing.has(`${fn}/${Object.keys(args).length}`)) return send(404, { code: db.missingCode, message: "Could not find the function" });
      if (fn === "device_auth") return send(200, [DEVICE_ROW]);
      if (fn === "purge_expired") return send(200, { ran: true, more: false });
      res.writeHead(204);
      return res.end();
    }
    const table = url.pathname.slice("/rest/v1/".length);
    const select = url.searchParams.get("select") ?? "";
    if (table === "profiles") {
      const asked = select.split(",").map((c) => c.trim());
      const absent = asked.find((c) => db.missingColumns.has(c));
      if (absent) return send(400, { code: "42703", message: `column profiles.${absent} does not exist` });
      if (select === "share_usage") return one({ share_usage: db.shareUsage });
      return one({ id: USER, email: "maya_c@users.coere.ai", username: "maya_c", created_at: "2026-11-01T00:00:00Z", memory_sync: true, include_sensitive: false });
    }
    if (table in TABLES) return one(TABLES[table]);
    send(404, { code: "PGRST205", message: "no such table" });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("no port");
  process.env.SUPABASE_URL = `http://127.0.0.1:${address.port}`;
  process.env.SUPABASE_SECRET_KEY = "sb_secret_route_test_0000000000000000";
});

after(() => new Promise<void>((resolve) => server.close(() => resolve())));

beforeEach(() => {
  db.missing.clear();
  db.missingColumns.clear();
  db.missingCode = "PGRST202";
  db.shareUsage = true;
  db.calls = [];
});

const post = async (events: unknown[], extra: Record<string, unknown> = {}) => {
  const { POST } = await import("./route");
  return POST(new Request("https://coere.ai/api/v1/events", {
    method: "POST",
    headers: { authorization: `Bearer ${TOKEN}`, "content-type": "application/json" },
    body: JSON.stringify({ events, ...extra }),
  }));
};
const stored = () => db.calls.filter((c) => c.fn.startsWith("record_app_events"));
const BATCH = [
  { kind: "extract_chat", count: 4, ai: "claude", hour: new Date().toISOString() },
  { kind: "extract_chat", count: 2, ai: "chatgpt" },
  { kind: "transfer", count: 1, tokensSaved: 0, tokensSent: 3000, ai: "gemini" },
];

describe("POST /api/v1/events", () => {
  it("stores every entry with its AI, hour and tokens sent once the migration has run", async () => {
    const res = await post(BATCH);
    assert.equal(res.status, 204);
    const calls = stored();
    assert.equal(calls.length, 1);
    assert.equal(calls[0].fn, "record_app_events_capped");
    assert.equal(Object.keys(calls[0].args).length, 6);
    const events = calls[0].args.p_events as Array<Record<string, unknown>>;
    assert.deepEqual(events.map((e) => [e.kind, e.ai, e.count]), [["extract_chat", "claude", 4], ["extract_chat", "chatgpt", 2], ["transfer", "gemini", 1]]);
    assert.equal(events[2].tokensSent, 3000);
    // The first batch of this server instance also asks for one bounded retention batch.
    await new Promise((resolve) => setTimeout(resolve, 200));
    assert.deepEqual(db.calls.filter((c) => c.fn === "purge_expired").map((c) => c.args), [{ p_limit: 5_000 }]);
  });

  it("answers 204 as today before the migration, the batch merged by kind", async () => {
    db.missing.add("record_app_events_capped/6");
    const res = await post(BATCH);
    assert.equal(res.status, 204);
    const calls = stored();
    assert.equal(calls.length, 2);
    assert.deepEqual(calls[1].args.p_events, [{ kind: "extract_chat", count: 6 }, { kind: "transfer", count: 1, tokensSaved: 0 }]);
  });

  it("answers 204 with Postgres's own missing function code too", async () => {
    db.missing.add("record_app_events_capped/6");
    db.missingCode = "42883";
    assert.equal((await post(BATCH)).status, 204);
  });

  it("answers 204 before both migrations, through record_app_events", async () => {
    db.missing.add("record_app_events_capped/6");
    db.missing.add("record_app_events_capped/5");
    assert.equal((await post(BATCH)).status, 204);
    assert.equal(stored().at(-1)?.fn, "record_app_events");
  });

  it("refuses tokens sent on a kind that sends none", async () => {
    assert.equal((await post([{ kind: "memory_search", count: 1, tokensSent: 5 }])).status, 400);
    assert.equal(stored().length, 0);
  });

  it("stores measures after the counts, and drops a bad one alone", async () => {
    const measures = [
      { kind: "chat_save", runs: 1, ms: 420, chars: 900, ai: "claude" },
      { kind: "chat_save", runs: 1, title: "My chat" },
    ];
    assert.equal((await post(BATCH, { measures })).status, 204);
    const call = db.calls.find((c) => c.fn === "record_app_measures");
    assert.deepEqual(call?.args.p_measures, [{ kind: "chat_save", runs: 1, ms: 420, chars: 900, ai: "claude" }]);
    assert.equal(call?.args.p_day_runs, 20_000);
    assert.equal(stored().length, 1);
  });

  it("takes an empty events list beside measures, and refuses one without", async () => {
    assert.equal((await post([], { measures: [{ kind: "transfer", runs: 1, tokensMoved: 50 }] })).status, 204);
    assert.equal(stored().length, 0);
    assert.equal(db.calls.filter((c) => c.fn === "record_app_measures").length, 1);
    assert.equal((await post([])).status, 400);
  });

  it("answers 204 when the measures function is not there yet", async () => {
    db.missing.add("record_app_measures/3");
    assert.equal((await post(BATCH, { measures: [{ kind: "transfer", runs: 1 }] })).status, 204);
  });

  it("asks for the retention purge at most once a day", async () => {
    await post(BATCH);
    await post(BATCH);
    await new Promise((resolve) => setTimeout(resolve, 200));
    // The first test's request already asked; this instance waits a day now.
    assert.equal(db.calls.filter((c) => c.fn === "purge_expired").length, 0);
  });
});

describe("readAccount", () => {
  const account = async () => {
    const { readAccount } = await import("@/lib/v1/account");
    const { toSpend } = await import("@/lib/v1/spend");
    return readAccount({
      ...toSpend(DEVICE_ROW), deviceId: DEVICE, userId: USER, status: "active", planId: "free", storageLimitBytes: 1_000_000,
      requestsPerMinute: 600, memorySync: true, includeSensitive: false, orgId: null,
    });
  };

  it("adds the usage statistics choice", async () => {
    db.shareUsage = false;
    const body = await account();
    assert.equal(body?.shareUsage, false);
    assert.equal(body?.user.username, "maya_c");
  });

  it("answers shareUsage true and never fails when the column is not there", async () => {
    db.missingColumns.add("share_usage");
    const body = await account();
    assert.ok(body);
    assert.equal(body.shareUsage, true);
    assert.equal(body.device?.id, DEVICE);
  });
});
