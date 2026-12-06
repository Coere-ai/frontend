import assert from "node:assert/strict";
import { createServer, type IncomingMessage, type Server } from "node:http";
import { createRequire, register } from "node:module";
import { after, before, beforeEach, describe, it } from "node:test";

import { parseServiceSecret, signService } from "@/lib/v1/service-auth";

// The gate's service path (coere-v2 docs/design/v4-thin.md 7.2): thin v4's
// cloud calls the two AI routes for an account with the service
// credential instead of a device token. The routes run as they do on the
// server, through the real supabase-js client, against a stand in for
// PostgREST, with every request to a provider caught. The secrets are made
// up for this test and used nowhere else.

const local = createRequire(`${process.cwd()}/package.json`);
const serverOnly = local.resolve("server-only");
local.cache[serverOnly] = { id: serverOnly, filename: serverOnly, loaded: true, exports: {} } as NodeJS.Module;
register(
  `data:text/javascript,${encodeURIComponent(
    "export async function resolve(s, c, next) { return s === 'server-only' ? { url: 'data:text/javascript,', shortCircuit: true } : next(s, c); }",
  )}`,
);

const USER = "00000000-0000-4000-8000-0000000005e1";
const SECRET_TEXT = "QEFCQ0RFRkdISUpLTE1OT1BRUlNUVVZXWFlaW1xdXl8";
const SECRET = parseServiceSecret(SECRET_TEXT)!;
const WRONG = parseServiceSecret("YGFiY2RlZmdoaWprbG1ub3BxcnN0dXZ3eHl6e3x9fn8")!;
const HOLD = "00000000-0000-4000-8000-0000000005b1";

const ACCOUNT_ROW = {
  device_id: null, user_id: USER, status: "active", plan_id: "ultra", monthly_limit_micros: 5_000_000, lifetime_limit_micros: null,
  storage_limit_bytes: 1_000_000, requests_per_minute: 600, month_cost_micros: 0, lifetime_cost_micros: 0, memory_sync: true,
  include_sensitive: false, org_id: null, daily_limit_micros: null, day_cost_micros: 0, first_build_done: true,
  first_build_limit_micros: 10_000_000, first_build_cost_micros: 0,
};

interface Step {
  what: "rpc" | "provider";
  name: string;
  args?: Record<string, unknown>;
}

const db = { steps: [] as Step[], status: "active", account: true };

const read = (req: IncomingMessage): Promise<string> =>
  new Promise((resolve) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
  });

let server: Server;
const realFetch = globalThis.fetch;

before(async () => {
  server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://fake");
    const send = (status: number, body?: unknown) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(body === undefined ? "" : JSON.stringify(body));
    };
    const body = await read(req);
    if (!url.pathname.startsWith("/rest/v1/rpc/")) return send(204);
    const fn = url.pathname.slice("/rest/v1/rpc/".length);
    const args = JSON.parse(body || "{}") as Record<string, unknown>;
    db.steps.push({ what: "rpc", name: fn, args });
    if (fn === "cloud_service_account") return send(200, db.account ? [{ ...ACCOUNT_ROW, status: db.status }] : []);
    if (fn === "device_auth") return send(200, []);
    if (fn === "rate_limit_hit") return send(200, { allowed: true, hits: 1, retry_after: 0 });
    if (fn === "reserve_spend") return send(200, [{ hold_id: HOLD, refused: null }]);
    if (fn === "cloud_call_replay_begin") return send(200, [{ state: "new", sealed: null }]);
    if (fn === "settle_call" || fn === "cloud_call_replay_done") return send(200, true);
    return send(204);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("no port");
  process.env.SUPABASE_URL = `http://127.0.0.1:${address.port}`;
  process.env.SUPABASE_SECRET_KEY = "sb_secret_service_test_000000000000";
  process.env.ANTHROPIC_API_KEY = "sk-ant-service-test";
  process.env.JEV_API_KEY = "jev-service-test";
  process.env.COERE_SERVICE_SECRET = SECRET_TEXT;

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    if (url.host === "api.anthropic.com" || url.host === "api.typesafe.ai") {
      db.steps.push({ what: "provider", name: `${url.host}${url.pathname}` });
      const answer = url.host === "api.typesafe.ai"
        ? { model: "jev-1.14.0", usage: { input_tokens: 12 }, labels: [] }
        : { id: "msg_1", type: "message", model: "claude-haiku-5-5", content: [], usage: { input_tokens: 10, output_tokens: 5 } };
      return new Response(JSON.stringify(answer), { status: 200, headers: { "content-type": "application/json", "request-id": "req_service" } });
    }
    return realFetch(input, init);
  }) as typeof fetch;
});

after(async () => {
  globalThis.fetch = realFetch;
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

beforeEach(() => {
  db.steps = [];
  db.status = "active";
  db.account = true;
  process.env.COERE_SERVICE_SECRET = SECRET_TEXT;
});

const MESSAGE_PATH = "/api/v1/anthropic/v1/messages";
const MESSAGE = JSON.stringify({ model: "claude-haiku-5-5", max_tokens: 200, system: "You sort chats.", messages: [{ role: "user", content: "hello" }] });
const enc = (s: string) => new TextEncoder().encode(s);

interface Signed {
  secret?: Buffer;
  at?: number;
  path?: string;
  body?: string;
  user?: string;
  extra?: Record<string, string>;
}

/** One message call with the service headers, signed as `o` says, sent as the real request. */
async function message(o: Signed = {}, sent: string = MESSAGE): Promise<Response> {
  const headers = signService(o.secret ?? SECRET, { method: "POST", path: o.path ?? MESSAGE_PATH, userId: o.user ?? USER, body: enc(o.body ?? sent) }, o.at ?? Date.now());
  const { POST } = (await import("./anthropic/[...path]/route")) as { POST: (req: Request, ctx: unknown) => Promise<Response> };
  const req = new Request(`https://www.coere.ai${MESSAGE_PATH}`, {
    method: "POST",
    headers: { "content-type": "application/json", "anthropic-version": "2023-06-01", "x-forwarded-for": "198.51.100.40", ...headers, ...o.extra },
    body: sent,
  });
  const res = await POST(req, { params: Promise.resolve({ path: ["v1", "messages"] }) });
  await res.text().catch(() => "");
  return res;
}

const rpcs = (name: string) => db.steps.filter((s) => s.what === "rpc" && s.name === name);
const buckets = () => rpcs("rate_limit_hit").map((s) => s.args?.p_bucket);
const providerCalls = () => db.steps.filter((s) => s.what === "provider");

describe("the service credential on the Anthropic route", () => {
  it("accepts the cloud as the account, with every limit and the hold, and no device", async () => {
    const res = await message();
    assert.equal(res.status, 200);
    assert.deepEqual(rpcs("cloud_service_account").map((s) => s.args), [{ p_user: USER }]);
    assert.equal(rpcs("device_auth").length, 0, "no device token is looked up");
    assert.deepEqual(buckets().sort(), ["ai.user", "ai.user_day"], "the account's limits, and no per address one");
    assert.equal(rpcs("reserve_spend").length, 1);
    assert.equal(providerCalls().length, 1);
    assert.equal(rpcs("settle_call")[0]?.args?.p_device, null, "usage is the account's, with no device");
  });

  it("keeps the cloud's keyed calls per account, with no device", async () => {
    const res = await message({ extra: { "x-coere-call-key": "k".repeat(43), "x-coere-call-seal": "s".repeat(43) } });
    assert.equal(res.status, 200);
    assert.deepEqual(Object.keys(rpcs("cloud_call_replay_begin")[0]?.args ?? {}).sort(), ["p_body", "p_key", "p_user"]);
    assert.equal(rpcs("call_replay_begin").length, 0);
    assert.equal(rpcs("cloud_call_replay_done").length, 1);
  });

  const refused: Array<[string, Signed, string?]> = [
    ["a forged credential (another secret)", { secret: WRONG }],
    ["a stale credential (two minutes old)", { at: Date.now() - 120_000 }],
    ["a credential from the future", { at: Date.now() + 120_000 }],
    ["a credential made for another route", { path: "/api/v1/anthropic/v1/messages/count_tokens" }],
    ["a credential made for another body", { body: MESSAGE.replace("hello", "hellp") }],
    ["a credential made for another account", {}, "user"],
  ];
  for (const [name, o, special] of refused) {
    it(`refuses ${name} with a 401, before any account, hold or provider`, async () => {
      const res = special === "user" ? await message({ extra: { "x-coere-user": "00000000-0000-4000-8000-0000000005e2" } }) : await message(o);
      assert.equal(res.status, 401);
      assert.equal(rpcs("cloud_service_account").length, 0);
      assert.equal(rpcs("reserve_spend").length, 0);
      assert.deepEqual(providerCalls(), []);
    });
  }

  it("refuses a malformed header and a lone user header", async () => {
    assert.equal((await message({ extra: { "x-coere-service": "v1.1.short" } })).status, 401);
    const { POST } = (await import("./anthropic/[...path]/route")) as { POST: (req: Request, ctx: unknown) => Promise<Response> };
    const lone = new Request(`https://www.coere.ai${MESSAGE_PATH}`, { method: "POST", headers: { "content-type": "application/json", "x-coere-user": USER }, body: MESSAGE });
    assert.equal((await POST(lone, { params: Promise.resolve({ path: ["v1", "messages"] }) })).status, 401);
    assert.deepEqual(providerCalls(), []);
  });

  it("answers 503 when the site has no secret, so the cloud waits", async () => {
    delete process.env.COERE_SERVICE_SECRET;
    assert.equal((await message()).status, 503);
    assert.deepEqual(providerCalls(), []);
  });

  it("refuses an account that is gone or suspended", async () => {
    db.account = false;
    assert.equal((await message()).status, 401);
    db.account = true;
    db.status = "suspended";
    assert.equal((await message()).status, 403);
    assert.deepEqual(providerCalls(), []);
  });
});

describe("the service credential on the Jev route", () => {
  const JEV_PATH = "/api/v1/jev/v1/systemone";
  const JEV = JSON.stringify({ model: "jev-1.14.0", items: [{ text: "hello" }] });
  async function jev(secret: Buffer): Promise<Response> {
    const headers = signService(secret, { method: "POST", path: JEV_PATH, userId: USER, body: enc(JEV) }, Date.now());
    const { POST } = await import("./jev/v1/systemone/route");
    const res = await POST(new Request(`https://www.coere.ai${JEV_PATH}`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JEV }));
    await res.text().catch(() => "");
    return res;
  }

  it("accepts the cloud as the account and holds the call first", async () => {
    assert.equal((await jev(SECRET)).status, 200);
    assert.equal(rpcs("reserve_spend").length, 1);
    assert.equal(providerCalls().length, 1);
  });

  it("refuses a forged credential before any hold", async () => {
    assert.equal((await jev(WRONG)).status, 401);
    assert.equal(rpcs("reserve_spend").length, 0);
    assert.deepEqual(providerCalls(), []);
  });
});
