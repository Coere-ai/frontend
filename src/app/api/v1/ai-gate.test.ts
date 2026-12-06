import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { createServer, type IncomingMessage, type Server } from "node:http";
import { createRequire, register } from "node:module";
import { dirname, join, relative } from "node:path";
import { pathToFileURL } from "node:url";
import { after, before, beforeEach, describe, it } from "node:test";

import type { AnthropicOp } from "@/lib/v1/anthropic/paths";

// The proof that no AI route reaches a model provider without a spend hold
// (docs/accounts.md 8.10), in two parts.
//
// 1. Static: every file under src that names a provider's host or Coere's
//    key for it is listed below, and the import graph shows that only the
//    two AI routes, and the admin assistant held to the site's ceiling
//    (src/lib/admin/assistant/spend.ts), can reach one. A new route or server action that could
//    call a provider fails this test until it is added here and held.
// 2. Live: the two routes run as they do on the server, through the real
//    supabase-js client, against a stand in for PostgREST, with every
//    request to a provider's host caught. For every call that starts spend,
//    reserve_spend is asked first and the provider is never reached when it
//    refuses, whatever the refusal. The calls that start no spend are named,
//    and never ask for a hold. Every AI request also counts against the
//    shared per account and per address limits.
//
// The stand ins prove the site's order of checks. They prove nothing about
// the live providers or the live database; checks-spend-cap.mjs proves the
// database rule itself.

const local = createRequire(`${process.cwd()}/package.json`);
const serverOnly = local.resolve("server-only");
local.cache[serverOnly] = { id: serverOnly, filename: serverOnly, loaded: true, exports: {} } as NodeJS.Module;
register(
  `data:text/javascript,${encodeURIComponent(
    "export async function resolve(s, c, next) { return s === 'server-only' ? { url: 'data:text/javascript,', shortCircuit: true } : next(s, c); }",
  )}`,
);

const SRC = join(process.cwd(), "src");

// ---------------------------------------------------------------------------
// 1. Static

/** A provider's host, or the env name of Coere's key for one. */
const PROVIDER = /api\.anthropic\.com|api\.typesafe\.ai|ANTHROPIC_API_KEY|JEV_API_KEY|api\.openai\.com|generativelanguage\.googleapis\.com/;

/** Every file that names a provider, each reviewed: what it does with it. */
const PROVIDER_FILES: Record<string, string> = {
  "src/lib/v1/anthropic/proxy.ts": "reads Coere's Anthropic key; holds before every call that starts spend",
  "src/lib/v1/anthropic/paths.ts": "builds the upstream address",
  "src/lib/v1/anthropic/forward.ts": "the one forward, and a free batch cancel",
  "src/lib/v1/anthropic/batch-list.ts": "reads the caller's own batches, which is free",
  "src/lib/v1/jev-rules.ts": "Jev's address",
  "src/app/api/v1/jev/v1/systemone/route.ts": "reads Coere's Jev key; holds before every call",
  "src/lib/admin/assistant/handler.ts":
    "the admin assistant (admin session only): checks Coere's Anthropic key is set; before every call holds the assistant's own month to the site's monthly ceiling (assistant/spend.ts), and meters each call through record_usage",
};

/** The only routes that may reach a provider. */
const AI_ROUTES = ["src/app/api/v1/anthropic/[...path]/route.ts", "src/app/api/v1/jev/v1/systemone/route.ts", "src/app/api/admin/assistant/route.ts"];

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return walk(path);
    return /\.(ts|tsx|mjs|js)$/.test(name) && !/\.test\.ts$/.test(name) ? [path] : [];
  });
}

const rel = (path: string) => relative(process.cwd(), path).split("\\").join("/");

function resolveImport(from: string, spec: string): string | null {
  const base = spec.startsWith("@/") ? join(SRC, spec.slice(2)) : spec.startsWith(".") ? join(dirname(from), spec) : null;
  if (!base) return null;
  for (const candidate of [base, `${base}.ts`, `${base}.tsx`, join(base, "index.ts"), join(base, "index.tsx")]) {
    try {
      if (statSync(candidate).isFile()) return candidate;
    } catch {}
  }
  return null;
}

const IMPORT = /(?:from|import)\s*\(?\s*["']([^"']+)["']/g;

function importsOf(file: string): string[] {
  const text = readFileSync(file, "utf8");
  return [...text.matchAll(IMPORT)].map((m) => resolveImport(file, m[1])).filter((f): f is string => f !== null);
}

describe("which code can reach a model provider", () => {
  const files = walk(SRC);
  const providers = new Set(files.filter((f) => PROVIDER.test(readFileSync(f, "utf8"))).map(rel));

  it("only the reviewed files name a provider or Coere's key for one", () => {
    assert.deepEqual([...providers].sort(), Object.keys(PROVIDER_FILES).sort());
  });

  const reaches = (() => {
    const memo = new Map<string, boolean>();
    const visit = (file: string, path: Set<string>): boolean => {
      const known = memo.get(file);
      if (known !== undefined) return known;
      if (path.has(file)) return false;
      path.add(file);
      const hit = providers.has(rel(file)) || importsOf(file).some((dep) => visit(dep, path));
      path.delete(file);
      memo.set(file, hit);
      return hit;
    };
    return (file: string) => visit(file, new Set());
  })();

  it("only the two AI routes and the admin assistant can reach one", () => {
    const routes = files.filter((f) => /\/route\.tsx?$/.test(f)).filter(reaches).map(rel).sort();
    assert.deepEqual(routes, [...AI_ROUTES].sort());
  });

  it("no server action, page or the request proxy can reach one", () => {
    const entries = files.filter((f) => !/\/route\.tsx?$/.test(f) && (/["']use server["']/.test(readFileSync(f, "utf8")) || /\/(page|layout)\.tsx$/.test(f) || rel(f) === "src/proxy.ts"));
    assert.ok(entries.length > 10, "the walk found the entries");
    assert.deepEqual(entries.filter(reaches).map(rel), []);
  });
});

// ---------------------------------------------------------------------------
// 2. Live

const USER = "00000000-0000-4000-8000-0000000000a7";
const DEVICE = "00000000-0000-4000-8000-0000000000d7";
const TOKEN = `coere_dev_${"g".repeat(43)}`;
const HOLD = "00000000-0000-4000-8000-0000000000b1";
const BATCH = "msgbatch_01gate";

const DEVICE_ROW = {
  device_id: DEVICE, user_id: USER, status: "active", plan_id: "free", monthly_limit_micros: 5_000_000, lifetime_limit_micros: null,
  storage_limit_bytes: 1_000_000, requests_per_minute: 600, month_cost_micros: 0, lifetime_cost_micros: 0, memory_sync: true,
  include_sensitive: false, org_id: null, daily_limit_micros: null, day_cost_micros: 0, first_build_done: true,
  first_build_limit_micros: 10_000_000, first_build_cost_micros: 0,
};

type Reserve =
  | { grant: true }
  | { refused: string }
  | { error: { status: number; code: string; message: string } };

/** Everything that happened, in order: database calls and provider requests. */
interface Step {
  what: "rpc" | "table" | "provider";
  name: string;
  args?: Record<string, unknown>;
}

const db = {
  reserve: { grant: true } as Reserve,
  /**
   * The account's plan. The test prompt is not one of Coere's pinned ones,
   * which only a paid plan's report mode lets through (prepare.ts rulesFor),
   * so the hold checks run on Ultra; the free plan's refusal is checked on its own.
   */
  plan: "ultra",
  /** Buckets rate_limit_hit refuses. */
  refuse: new Set<string>(),
  steps: [] as Step[],
  /** How long a provider takes to answer. Its request ends early if the signal it was sent with aborts. */
  providerDelayMs: 0,
};

const read = (req: IncomingMessage): Promise<string> =>
  new Promise((resolve) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
  });

/** A provider still working: it answers after `ms`, unless the request's signal aborts it first. */
function providerWait(ms: number, signal: AbortSignal | undefined): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new DOMException("aborted", "AbortError"));
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => {
      clearTimeout(timer);
      reject(new DOMException("aborted", "AbortError"));
    }, { once: true });
  });
}

let server: Server;
const realFetch = globalThis.fetch;

/** What the providers answer, by path. */
function providerAnswer(url: URL, method: string): Response {
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "request-id": "req_gate" } });
  if (url.host === "api.typesafe.ai") return json({ model: "jev-1.14.0", usage: { input_tokens: 12 }, labels: [] });
  const path = url.pathname;
  if (path === "/v1/messages") return json({ id: "msg_1", type: "message", model: "claude-haiku-5-5", content: [], usage: { input_tokens: 10, output_tokens: 5 } });
  if (path === "/v1/messages/count_tokens") return json({ input_tokens: 10 });
  if (path === "/v1/messages/batches" && method === "POST") return json({ id: BATCH, type: "message_batch", processing_status: "in_progress" });
  if (path.endsWith("/results")) return new Response("", { status: 200, headers: { "content-type": "application/x-jsonl" } });
  return json({ id: BATCH, type: "message_batch", processing_status: "ended" });
}

before(async () => {
  server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://fake");
    const send = (status: number, body?: unknown) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(body === undefined ? "" : JSON.stringify(body));
    };
    const body = await read(req);
    if (url.pathname.startsWith("/rest/v1/rpc/")) {
      const fn = url.pathname.slice("/rest/v1/rpc/".length);
      const args = JSON.parse(body || "{}") as Record<string, unknown>;
      db.steps.push({ what: "rpc", name: fn, args });
      if (fn === "device_auth") return send(200, [{ ...DEVICE_ROW, plan_id: db.plan }]);
      if (fn === "rate_limit_hit") {
        const allowed = !db.refuse.has(String(args.p_bucket));
        return send(200, { allowed, hits: allowed ? 1 : 99, retry_after: allowed ? 0 : 20 });
      }
      if (fn === "reserve_spend") {
        const r = db.reserve;
        if ("grant" in r) return send(200, [{ hold_id: HOLD, refused: null }]);
        if ("refused" in r) return send(200, [{ hold_id: null, refused: r.refused }]);
        return send(r.error.status, { code: r.error.code, message: r.error.message });
      }
      if (fn === "settle_call" || fn === "store_batch" || fn === "meter_batch") return send(200, true);
      res.writeHead(204);
      return res.end();
    }
    const table = url.pathname.slice("/rest/v1/".length);
    db.steps.push({ what: "table", name: `${req.method} ${table}` });
    if (table === "ai_batches" && req.method === "GET") {
      const wantsObject = String(req.headers.accept ?? "").includes("vnd.pgrst.object");
      const row = { id: BATCH, created_at: new Date().toISOString() };
      return send(200, wantsObject ? row : [row]);
    }
    res.writeHead(204);
    res.end();
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("no port");
  process.env.SUPABASE_URL = `http://127.0.0.1:${address.port}`;
  process.env.SUPABASE_SECRET_KEY = "sb_secret_gate_test_00000000000000000";
  process.env.ANTHROPIC_API_KEY = "sk-ant-gate-test";
  process.env.JEV_API_KEY = "jev-gate-test";

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    if (url.host === "api.anthropic.com" || url.host === "api.typesafe.ai") {
      const method = init?.method ?? (input instanceof Request ? input.method : "GET");
      db.steps.push({ what: "provider", name: `${method} ${url.host}${url.pathname}` });
      if (db.providerDelayMs > 0) await providerWait(db.providerDelayMs, init?.signal ?? undefined);
      return providerAnswer(url, method);
    }
    return realFetch(input, init);
  }) as typeof fetch;
});

after(async () => {
  globalThis.fetch = realFetch;
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

beforeEach(() => {
  db.reserve = { grant: true };
  db.plan = "ultra";
  db.refuse.clear();
  db.steps = [];
  db.providerDelayMs = 0;
});

const HEADERS = { authorization: `Bearer ${TOKEN}`, "content-type": "application/json", "anthropic-version": "2023-06-01", "x-forwarded-for": "198.51.100.23" };
const PARAMS = { model: "claude-haiku-5-5", max_tokens: 200, system: "You sort chats.", messages: [{ role: "user", content: "hello" }] };

/** One request per kind of Anthropic call. The Record makes a new kind fail to compile until it is listed. */
const CALLS: Record<AnthropicOp["op"], { method: string; path: string[]; body?: unknown }> = {
  message: { method: "POST", path: ["v1", "messages"], body: PARAMS },
  count_tokens: { method: "POST", path: ["v1", "messages", "count_tokens"], body: { model: PARAMS.model, messages: PARAMS.messages } },
  batch_create: { method: "POST", path: ["v1", "messages", "batches"], body: { requests: [{ custom_id: "a1", params: PARAMS }] } },
  batch_list: { method: "GET", path: ["v1", "messages", "batches"] },
  batch_get: { method: "GET", path: ["v1", "messages", "batches", BATCH] },
  batch_cancel: { method: "POST", path: ["v1", "messages", "batches", BATCH, "cancel"] },
  batch_delete: { method: "DELETE", path: ["v1", "messages", "batches", BATCH] },
  batch_results: { method: "GET", path: ["v1", "messages", "batches", BATCH, "results"] },
};

/** The calls that start spend. Every other one is free at Anthropic: a count, or a read, cancel or delete of a batch already held. */
const STARTS_SPEND: ReadonlySet<AnthropicOp["op"]> = new Set(["message", "batch_create"]);

async function anthropic(op: AnthropicOp["op"], o: { signal?: AbortSignal; headers?: Record<string, string> } = {}): Promise<Response> {
  const call = CALLS[op];
  const mod = (await import(pathToFileURL(join(SRC, "app/api/v1/anthropic/[...path]/route.ts")).href)) as Record<string, (req: Request, ctx: unknown) => Promise<Response>>;
  const url = `https://www.coere.ai/api/v1/anthropic/${call.path.join("/")}`;
  const req = new Request(url, { method: call.method, headers: o.headers ?? HEADERS, body: call.body === undefined ? undefined : JSON.stringify(call.body), signal: o.signal });
  const res = await mod[call.method](req, { params: Promise.resolve({ path: call.path }) });
  await res.text().catch(() => "");
  return res;
}

async function jev(o: { headers?: Record<string, string> } = {}): Promise<Response> {
  const { POST } = await import("./jev/v1/systemone/route");
  const res = await POST(
    new Request("https://www.coere.ai/api/v1/jev/v1/systemone", {
      method: "POST",
      headers: o.headers ?? HEADERS,
      body: JSON.stringify({ model: "jev-1.14.0", items: [{ text: "hello" }] }),
    }),
  );
  await res.text().catch(() => "");
  return res;
}

const providerCalls = () => db.steps.filter((s) => s.what === "provider");
const index = (pred: (s: Step) => boolean) => db.steps.findIndex(pred);
const isReserve = (s: Step) => s.what === "rpc" && s.name === "reserve_spend";
const isProvider = (s: Step) => s.what === "provider";

/** Every way reserve_spend can say no, and the status the caller then gets. */
const REFUSALS: Array<{ name: string; reserve: Reserve; status: number }> = [
  { name: "the monthly ceiling", reserve: { refused: "ceiling" }, status: 400 },
  { name: "the plan's month", reserve: { refused: "monthly" }, status: 400 },
  { name: "the lifetime limit", reserve: { refused: "lifetime" }, status: 400 },
  { name: "the daily limit", reserve: { refused: "daily" }, status: 400 },
  { name: "the first build allowance", reserve: { refused: "first_build" }, status: 400 },
  { name: "the site's first build budget", reserve: { refused: "site_budget" }, status: 400 },
  { name: "calls in flight", reserve: { refused: "pending" }, status: 429 },
  { name: "too many calls at once", reserve: { refused: "concurrency" }, status: 429 },
  { name: "a refusal it does not know", reserve: { refused: "something_new" }, status: 400 },
  { name: "the trigger on spend_holds", reserve: { error: { status: 400, code: "P0001", message: "spend_cap: ceiling" } }, status: 400 },
  { name: "a database error", reserve: { error: { status: 500, code: "XX000", message: "down" } }, status: 503 },
];

describe("the Anthropic route and the spend hold", () => {
  it("refuses a free account's message with a prompt that is not Coere's, before any hold or provider call", async () => {
    db.plan = "free";
    const res = await anthropic("message");
    assert.equal(res.status, 400);
    assert.equal(providerCalls().length, 0);
    assert.equal(index(isReserve), -1);
  });

  it("lists exactly two calls that start spend", () => {
    assert.deepEqual(Object.keys(CALLS).filter((op) => STARTS_SPEND.has(op as AnthropicOp["op"])).sort(), ["batch_create", "message"]);
  });

  for (const op of STARTS_SPEND) {
    it(`${op}: asks for a hold before it reaches Anthropic`, async () => {
      const res = await anthropic(op);
      assert.equal(res.status, 200);
      const held = index(isReserve);
      const sent = index(isProvider);
      assert.ok(held >= 0, "reserve_spend was asked");
      assert.ok(sent > held, "Anthropic was reached only after the hold");
    });

    for (const refusal of REFUSALS) {
      it(`${op}: never reaches Anthropic when the hold is refused by ${refusal.name}`, async () => {
        db.reserve = refusal.reserve;
        const res = await anthropic(op);
        assert.equal(res.status, refusal.status);
        assert.deepEqual(providerCalls(), []);
      });
    }
  }

  it("message: sees a call through to Anthropic's answer when its caller goes, so its real cost is settled", async () => {
    // Without this a caller could drop the connection a second in: the hold was kept and charged a few
    // cents while Anthropic billed the whole run, which let an account pass the monthly ceiling.
    db.providerDelayMs = 80;
    const caller = new AbortController();
    setTimeout(() => caller.abort(), 20);
    await anthropic("message", { signal: caller.signal });
    assert.ok(caller.signal.aborted, "the caller went before Anthropic answered");
    const settled = db.steps.find((s) => s.what === "rpc" && s.name === "settle_call");
    assert.equal(settled?.args?.p_hold, HOLD, "the call was settled with its hold");
    assert.equal(db.steps.some((s) => s.what === "table" && s.name === "PATCH spend_holds"), false, "no low charge was set on a kept hold");
  });

  for (const op of Object.keys(CALLS) as AnthropicOp["op"][]) {
    if (STARTS_SPEND.has(op)) continue;
    it(`${op}: starts no spend, so it asks for no hold`, async () => {
      db.reserve = { refused: "ceiling" };
      await anthropic(op);
      assert.equal(index(isReserve), -1);
    });
  }
});

describe("the Jev route and the spend hold", () => {
  it("asks for a hold before it reaches Jev, and settles the call with it", async () => {
    const res = await jev();
    assert.equal(res.status, 200);
    const held = index(isReserve);
    const sent = index(isProvider);
    assert.ok(held >= 0, "reserve_spend was asked");
    assert.ok(sent > held, "Jev was reached only after the hold");
    const settled = db.steps.find((s) => s.what === "rpc" && s.name === "settle_call");
    assert.equal(settled?.args?.p_kind, "jev");
    assert.equal(settled?.args?.p_hold, HOLD);
  });

  for (const refusal of REFUSALS) {
    it(`never reaches Jev when the hold is refused by ${refusal.name}`, async () => {
      db.reserve = refusal.reserve;
      const res = await jev();
      assert.notEqual(res.status, 200);
      assert.deepEqual(providerCalls(), []);
    });
  }
});

describe("the shared limits on every AI request", () => {
  const signedOut = { "content-type": "application/json", "anthropic-version": "2023-06-01", "x-forwarded-for": "198.51.100.24" };
  for (const [name, call] of [
    ["a message", () => anthropic("message", { headers: signedOut })],
    ["a Jev call", () => jev({ headers: signedOut })],
  ] as const) {
    it(`${name} with no token is turned away with no database write`, async () => {
      const res = await call();
      assert.equal(res.status, 401);
      assert.deepEqual(db.steps, []);
    });
  }

  const cases: Array<[string, () => Promise<Response>]> = [
    ["a message", () => anthropic("message")],
    ["a count", () => anthropic("count_tokens")],
    ["a batch read", () => anthropic("batch_get")],
    ["a Jev call", () => jev()],
  ];

  for (const [name, call] of cases) {
    it(`${name} counts against the account's and the address's limits`, async () => {
      await call();
      const buckets = db.steps.filter((s) => s.what === "rpc" && s.name === "rate_limit_hit").map((s) => s.args?.p_bucket);
      for (const bucket of ["ai.ip", "ai.user", "ai.user_day"]) assert.ok(buckets.includes(bucket), `${bucket} was counted`);
    });

    for (const bucket of ["ai.ip", "ai.user", "ai.user_day"]) {
      // The day's limit is a spent daily limit: Anthropic's 400 on the proxy, Jev's 429.
      const status = bucket === "ai.user_day" && name !== "a Jev call" ? 400 : 429;
      it(`${name} is refused with a ${status} once ${bucket} is spent, before any hold or provider`, async () => {
        db.refuse.add(bucket);
        const res = await call();
        assert.equal(res.status, status);
        assert.equal(index(isReserve), -1);
        assert.deepEqual(providerCalls(), []);
      });
    }
  }
});
