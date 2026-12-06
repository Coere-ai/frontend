import assert from "node:assert/strict";
import { gzipSync } from "node:zlib";
import { beforeEach, describe, it } from "node:test";

import { LIMITS, type LimitAnswer, type LimitName } from "@/lib/security/limit-core";

import type { Account, DeviceAccount, DeviceAuth } from "../device-auth";
import { createLimiter } from "../limiter";
import { checkService, parseServiceSecret, SERVICE_HEADER, SERVICE_USER_HEADER } from "../service-auth";
import { cloudDoor, doorFaultLine, HOP_HEADER, type DoorDeps } from "./door";
import { readRulesText, type RulesSnapshot } from "./rules";
import { APP_COOKIE, secretSha } from "./tickets";

// The front door of the cloud routes with every part it is handed made up
// here: the device check, the database's ticket and session functions, the
// shared limiter, the lanes and apps/cloud itself. The secret is 32 made up
// bytes used by no other test.

const SITE = "https://www.coere.ai";
const CLOUD = "https://cloud.fake";
const USER = "00000000-0000-4000-8000-00000000c0a1";
const DEVICE = "00000000-0000-4000-8000-00000000c0d1";
const TOKEN = `coere_dev_${"t".repeat(43)}`;
const SECRET_TEXT = "ICEiIyQlJicoKSorLC0uLzAxMjM0NTY3ODk6Ozw9Pj8";
const SECRET = parseServiceSecret(SECRET_TEXT)!;
const NOW = 1_765_000_000_000;

const ACCOUNT: Account = {
  deviceId: null, userId: USER, status: "active", planId: "free", storageLimitBytes: 1, requestsPerMinute: 60, memorySync: true,
  includeSensitive: false, orgId: null,
  monthlyLimitMicros: 1, lifetimeLimitMicros: null, monthCostMicros: 0, lifetimeCostMicros: 0, dailyLimitMicros: null, dayCostMicros: 0,
  firstBuildDone: true, firstBuildLimitMicros: 1, firstBuildCostMicros: 0,
} as Account;

const rulesDoc = (over: Record<string, unknown> = {}): RulesSnapshot =>
  readRulesText(
    JSON.stringify({
      schema: 1, seq: 41, issued: "2026-12-05T00:00:00Z", minVersion: "0.5.0",
      flags: { capture: true, autoCapture: true, import: true, sites: {} }, sites: {}, sig: { kid: "k", alg: "ES256", value: "AAAA" }, ...over,
    }),
  )!;

interface World {
  rules: RulesSnapshot | null;
  deviceAuth: DeviceAuth;
  status: "active" | "suspended";
  sessions: Map<string, { userId: string; deviceId: string }>;
  tickets: Map<string, { deviceId: string; used: boolean; expires: number }>;
  revoked: Set<string>;
  sessionUser: string | null;
  refuse: Set<LimitName>;
  hits: Array<{ name: LimitName; cost: number }>;
  upstream: Array<{ url: string; init: RequestInit; body: Uint8Array }>;
  answer: () => Response;
  notes: string[];
  /** Each note as "<kind> <key>". */
  noted: string[];
  /** The hits each shared limit answers, by name, where a test sets them. */
  hitsOf: Partial<Record<LimitName, number>>;
  frames: Array<{ sessionSha: string; userId: string }>;
  limiter: ReturnType<typeof createLimiter>;
}

let w: World;

beforeEach(() => {
  w = {
    rules: rulesDoc(),
    deviceAuth: { ok: true, account: { ...ACCOUNT, deviceId: DEVICE } as DeviceAccount },
    status: "active",
    sessions: new Map(),
    tickets: new Map(),
    revoked: new Set(),
    sessionUser: null,
    refuse: new Set(),
    hits: [],
    upstream: [],
    answer: () => new Response(JSON.stringify({ result: "fake" }), { status: 200, headers: { "content-type": "application/json", "set-cookie": "leak=1" } }),
    notes: [],
    noted: [],
    hitsOf: {},
    frames: [],
    limiter: createLimiter(() => NOW),
  };
});

function deps(over: Partial<DoorDeps> = {}): DoorDeps {
  return {
    now: () => NOW,
    rules: async () => w.rules,
    device: async (req) => (req.headers.get("authorization") === `Bearer ${TOKEN}` ? w.deviceAuth : { ok: false, reason: "signed_out" }),
    account: async (userId) => (userId === USER ? { ...ACCOUNT, status: w.status } : null),
    appSession: async (sha) => {
      const s = w.sessions.get(sha);
      return s && !w.revoked.has(s.deviceId) ? s : null;
    },
    sessionUser: async () => w.sessionUser,
    issueTicket: async (deviceId, sha) => {
      if (w.revoked.has(deviceId)) return null;
      w.tickets.set(sha, { deviceId, used: false, expires: NOW + 60_000 });
      return new Date(NOW + 60_000).toISOString().replace("Z", "+00:00");
    },
    redeemTicket: async (ticketSha, sessionSha) => {
      const t = w.tickets.get(ticketSha);
      if (!t || t.used || t.expires <= NOW || w.revoked.has(t.deviceId)) return null;
      t.used = true;
      w.sessions.set(sessionSha, { userId: USER, deviceId: t.deviceId });
      return { userId: USER, deviceId: t.deviceId, expiresAt: new Date(NOW + 12 * 3600_000).toISOString() };
    },
    shared: async (name, _subject, cost = 1): Promise<LimitAnswer> => {
      w.hits.push({ name, cost });
      if (w.refuse.has(name)) return { allowed: false, hits: 99, retryAfterSeconds: 40 };
      const hits = w.hitsOf[name];
      return hits !== undefined && hits > LIMITS[name].max ? { allowed: false, hits, retryAfterSeconds: 40 } : { allowed: true, hits: hits ?? 1 };
    },
    lane: (key, limit) => w.limiter.hit(key, limit),
    upstream: async (url, init) => {
      const body = init.body ? new Uint8Array(init.body as Uint8Array) : new Uint8Array(0);
      w.upstream.push({ url, init, body });
      return w.answer();
    },
    cloudOrigin: CLOUD,
    secret: SECRET,
    note: (key, kind) => {
      w.notes.push(key);
      w.noted.push(`${kind} ${key}`);
    },
    frameSession: (sessionSha, userId) => void w.frames.push({ sessionSha, userId }),
    ...over,
  };
}

function call(method: string, path: string, o: { headers?: Record<string, string>; body?: BodyInit } = {}): Promise<Response> {
  return cloudDoor(new Request(`${SITE}${path}`, { method, headers: o.headers, body: o.body }), deps());
}

const device = (extra: Record<string, string> = {}) => ({ authorization: `Bearer ${TOKEN}`, "content-type": "application/json", ...extra });
const json = (v: unknown) => JSON.stringify(v);

async function problemCode(res: Response): Promise<string> {
  assert.equal(res.headers.get("content-type"), "application/problem+json");
  return ((await res.json()) as { code: string }).code;
}

describe("the device token", () => {
  it("refuses a call with no token, or a bad one, and never reaches apps/cloud", async () => {
    assert.equal(await problemCode(await call("GET", "/api/v1/cloud/state")), "signed_out");
    assert.equal((await call("GET", "/api/v1/cloud/state", { headers: { authorization: "Bearer coere_dev_wrong" } })).status, 401);
    assert.equal(w.upstream.length, 0);
  });

  it("answers 503 when the token cannot be checked", async () => {
    w.deviceAuth = { ok: false, reason: "unavailable" };
    assert.equal((await call("GET", "/api/v1/cloud/state", { headers: device() })).status, 503);
  });

  it("refuses a suspended account", async () => {
    w.deviceAuth = { ok: true, account: { ...ACCOUNT, deviceId: DEVICE, status: "suspended" } as DeviceAccount };
    assert.equal(await problemCode(await call("POST", "/api/v1/cloud/context", { headers: device(), body: "{}" })), "suspended");
  });

  it("refuses an unknown route with a 404 problem", async () => {
    assert.equal(await problemCode(await call("POST", "/api/v1/cloud/nothing", { headers: device() })), "not_found");
    assert.equal((await call("GET", "/api/v1/cloud/chats", { headers: device() })).status, 404);
  });
});

describe("the forward to apps/cloud", () => {
  it("signs the call with the service credential over the method, the path, the account and the exact body", async () => {
    const body = json({ platform: "claude", tail: "fake tail" });
    const res = await call("POST", "/api/v1/cloud/context?x=1", { headers: device({ cookie: "sb=1", "x-coere-version": "0.6.0" }), body });
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { result: "fake" });
    const sent = w.upstream[0]!;
    assert.equal(sent.url, `${CLOUD}/api/v1/cloud/context?x=1`);
    const h = new Headers(sent.init.headers);
    assert.equal(h.get("authorization"), null, "the device token never leaves the site");
    assert.equal(h.get("cookie"), null);
    assert.equal(h.get("x-coere-version"), "0.6.0");
    assert.equal(h.get(HOP_HEADER), "1");
    const check = checkService([SECRET], { method: "POST", path: "/api/v1/cloud/context?x=1", body: sent.body, header: h.get(SERVICE_HEADER), user: h.get(SERVICE_USER_HEADER) }, NOW);
    assert.deepEqual(check, { ok: true, userId: USER });
    assert.equal(new TextDecoder().decode(sent.body), body);
  });

  it("passes a gzip upload on byte for byte with its encoding", async () => {
    const gz = gzipSync(Buffer.from(json({ chats: [] })));
    await call("POST", "/api/v1/cloud/chats", { headers: device({ "content-encoding": "gzip" }), body: gz });
    const sent = w.upstream[0]!;
    assert.equal(new Headers(sent.init.headers).get("content-encoding"), "gzip");
    assert.deepEqual(Buffer.from(sent.body), gz);
  });

  it("passes the answer back with the site's headers and the rules seq, never a cookie of apps/cloud", async () => {
    const res = await call("GET", "/api/v1/cloud/state", { headers: device() });
    assert.equal(res.headers.get("cache-control"), "no-store");
    assert.equal(res.headers.get("x-coere-rules-seq"), "41");
    assert.equal(res.headers.get("set-cookie"), null);
  });

  it("keeps apps/cloud's own seq and status", async () => {
    w.answer = () => new Response(json({ type: "x", code: "conflict" }), { status: 409, headers: { "content-type": "application/problem+json", "x-coere-rules-seq": "42" } });
    const res = await call("POST", "/api/v1/cloud/build", { headers: device(), body: "{}" });
    assert.equal(res.status, 409);
    assert.equal(res.headers.get("x-coere-rules-seq"), "42");
  });

  it("never follows or passes on a redirect", async () => {
    w.answer = () => new Response(null, { status: 302, headers: { location: "https://elsewhere.fake/" } });
    const res = await call("GET", "/api/v1/cloud/state", { headers: device() });
    assert.equal(res.status, 503);
    assert.equal(res.headers.get("location"), null);
  });

  it("answers 503 with no origin or no secret, and when apps/cloud cannot be reached, and says why in one line", async () => {
    const cases: Array<[Partial<DoorDeps>, string]> = [
      [{ cloudOrigin: null }, "no_cloud"],
      [{ secret: null }, "no_secret"],
      [{ upstream: async () => Promise.reject(new Error("down")) }, "upstream_threw:Error: down"],
      [{ upstream: async () => new Response(null, { status: 307 }) }, "upstream_redirect:307"],
    ];
    for (const [over, said] of cases) {
      const faults: string[] = [];
      const res = await cloudDoor(new Request(`${SITE}/api/v1/cloud/state`, { headers: device() }), deps({ ...over, fault: (k, detail) => void faults.push(detail ? `${k}:${detail}` : k) }));
      assert.equal(res.status, 503);
      assert.deepEqual(faults, [said]);
    }
  });

  it("names a refused service secret's problem in the log line, never the value", () => {
    const line = (value: string | undefined) => doorFaultLine("no_secret", undefined, { COERE_SERVICE_SECRET: value });
    assert.match(line(undefined), /is not set for this deployment/);
    const padded = Buffer.alloc(32, 7).toString("base64");
    assert.match(line(padded), /is not unpadded base64url/);
    assert.ok(!line(padded).includes(padded));
    assert.match(line("AAAA"), /shorter than 32 bytes/);
    assert.match(doorFaultLine("no_cloud", undefined, {}), /vendor\/coere-cloud\/cloud\.mjs/);
  });

  it("refuses a request that came round in a loop", async () => {
    const res = await call("GET", "/api/v1/cloud/state", { headers: device({ [HOP_HEADER]: "1" }) });
    assert.equal(res.status, 503);
    assert.equal(w.upstream.length, 0);
  });

  it("refuses a body over 4 MiB before reading it", async () => {
    const res = await call("POST", "/api/v1/cloud/chats", { headers: device({ "content-length": String(5 * 1024 * 1024) }), body: "x" });
    assert.equal(await problemCode(res), "too_large");
    assert.equal(w.upstream.length, 0);
  });

  it("passes the tick on as sent, with its secret and no service credential", async () => {
    await call("POST", "/api/v1/cloud/build/tick", { headers: { authorization: "Bearer tick-fake", "content-type": "application/json" }, body: "{}" });
    const h = new Headers(w.upstream[0]!.init.headers);
    assert.equal(h.get("authorization"), "Bearer tick-fake");
    assert.equal(h.get(SERVICE_HEADER), null);
  });
});

describe("the limits", () => {
  it("turns a call with no token and no cookie away with no count", async () => {
    await call("GET", "/api/v1/cloud/state");
    assert.deepEqual(w.hits, []);
  });

  it("counts every call per address, per account a minute and a day", async () => {
    await call("GET", "/api/v1/cloud/state", { headers: device() });
    assert.deepEqual(w.hits.map((h) => h.name).sort(), ["cloud.ip", "cloud.user", "cloud.user_day"]);
  });

  for (const name of ["cloud.ip", "cloud.user", "cloud.user_day"] as const) {
    it(`answers 429 with a wait when ${name} is spent, and notes it`, async () => {
      w.refuse.add(name);
      const res = await call("GET", "/api/v1/cloud/state", { headers: device() });
      assert.equal(await problemCode(res), "rate_limited");
      assert.ok(Number(res.headers.get("retry-after")) >= 1);
      assert.equal(w.notes.length, 1);
      assert.match(w.noted[0]!, /^cloud_rate_limited /);
      assert.equal(w.upstream.length, 0);
    });
  }

  it("counts an upload's KiB against the day's 2 GiB, and refuses once it is spent", async () => {
    await call("POST", "/api/v1/cloud/chats", { headers: device(), body: "x".repeat(3000) });
    assert.deepEqual(w.hits.find((h) => h.name === "cloud.chats.user_day"), { name: "cloud.chats.user_day", cost: 3 });
    w.refuse.add("cloud.chats.user_day");
    assert.equal((await call("POST", "/api/v1/cloud/chats", { headers: device(), body: "x" })).status, 429);
  });

  it("holds each lane to its count a minute per device", async () => {
    for (let i = 0; i < 120; i++) assert.equal((await call("POST", "/api/v1/cloud/chats", { headers: device(), body: "{}" })).status, 200);
    const res = await call("POST", "/api/v1/cloud/chats", { headers: device(), body: "{}" });
    assert.equal(res.status, 429);
    assert.ok(Number(res.headers.get("retry-after")) <= 30);
    // Another lane of the same device is untouched.
    assert.equal((await call("POST", "/api/v1/cloud/recall", { headers: device(), body: "{}" })).status, 200);
  });
});

describe("the rules' switches and the minimum version", () => {
  it("serves the signed document as published, cacheable five minutes", async () => {
    const res = await call("GET", "/api/v1/cloud/rules");
    assert.equal(res.status, 200);
    assert.equal(await res.text(), w.rules!.text);
    assert.equal(res.headers.get("cache-control"), "public, max-age=300");
    assert.equal(res.headers.get("x-coere-rules-seq"), "41");
    w.rules = null;
    assert.equal((await call("GET", "/api/v1/cloud/rules")).status, 404);
  });

  it("turns capture's upload off with the capture switch, and leaves importing on", async () => {
    w.rules = rulesDoc({ flags: { capture: false, autoCapture: true, import: true, sites: {} } });
    assert.equal(await problemCode(await call("POST", "/api/v1/cloud/chats", { headers: device(), body: "{}" })), "disabled");
    assert.equal((await call("POST", "/api/v1/cloud/context", { headers: device(), body: "{}" })).status, 200);
  });

  it("turns importing off for every site or for one, and still records a send", async () => {
    w.rules = rulesDoc({ flags: { capture: true, autoCapture: true, import: true, sites: { claude: { capture: true, import: false } } } });
    assert.equal((await call("POST", "/api/v1/cloud/context", { headers: device(), body: json({ platform: "claude" }) })).status, 403);
    assert.equal((await call("POST", "/api/v1/cloud/context", { headers: device(), body: json({ platform: "gemini" }) })).status, 200);
    w.rules = rulesDoc({ flags: { capture: true, autoCapture: true, import: false, sites: {} } });
    assert.equal((await call("POST", "/api/v1/cloud/context/warm", { headers: device(), body: "{}" })).status, 403);
    assert.equal((await call("POST", "/api/v1/cloud/context/sent", { headers: device(), body: "{}" })).status, 200);
  });

  it("asks an extension below minVersion to update, on capture and importing only", async () => {
    const old = device({ "x-coere-version": "0.4.9" });
    assert.equal(await problemCode(await call("POST", "/api/v1/cloud/chats", { headers: old, body: "{}" })), "update_required");
    assert.equal((await call("POST", "/api/v1/cloud/recall", { headers: old, body: "{}" })).status, 426);
    assert.equal((await call("GET", "/api/v1/cloud/state", { headers: old })).status, 200);
    assert.equal((await call("POST", "/api/v1/cloud/chats", { headers: device({ "x-coere-version": "0.5.0" }), body: "{}" })).status, 200);
    assert.equal((await call("POST", "/api/v1/cloud/chats", { headers: device(), body: "{}" })).status, 200, "no version, no check");
  });
});

describe("a page's calls", () => {
  const page = (extra: Record<string, string> = {}) => ({ origin: SITE, "content-type": "application/json", ...extra });

  it("takes the site's own session from this origin", async () => {
    w.sessionUser = USER;
    const res = await call("POST", "/api/v1/cloud/app/call", { headers: page(), body: json({ method: "memory.status" }) });
    assert.equal(res.status, 200);
    assert.equal(new Headers(w.upstream[0]!.init.headers).get(SERVICE_USER_HEADER), USER);
  });

  it("refuses a page call from another site, or with no sign of where it came from", async () => {
    w.sessionUser = USER;
    assert.equal((await call("POST", "/api/v1/cloud/app/call", { headers: page({ origin: "https://evil.fake" }), body: "{}" })).status, 401);
    assert.equal((await call("POST", "/api/v1/cloud/app/call", { headers: { "content-type": "application/json" }, body: "{}" })).status, 401);
    assert.equal((await call("GET", "/api/v1/cloud/build", { headers: { "sec-fetch-site": "cross-site" } })).status, 401);
    assert.equal((await call("GET", "/api/v1/cloud/build", { headers: { "sec-fetch-site": "same-origin" } })).status, 200);
    assert.equal(w.upstream.length, 1);
  });

  it("takes a page call behind a proxy, where the route's URL names the server's own address", async () => {
    w.sessionUser = USER;
    const behind = (origin: string) =>
      cloudDoor(new Request("https://localhost:3230/api/v1/cloud/app/call", { method: "POST", headers: { ...page({ origin }), "x-forwarded-host": new URL(SITE).host }, body: json({ method: "memory.status" }) }), deps());
    assert.equal((await behind(SITE)).status, 200);
    assert.equal((await behind("https://evil.fake")).status, 401);
    assert.equal((await behind(SITE.replace("https:", "http:"))).status, 401);
  });

  it("refuses a page with no session", async () => {
    assert.equal((await call("POST", "/api/v1/cloud/app/call", { headers: page(), body: "{}" })).status, 401);
  });

  it("refuses a device route to a page", async () => {
    w.sessionUser = USER;
    assert.equal((await call("POST", "/api/v1/cloud/context", { headers: page(), body: "{}" })).status, 401);
  });
});

describe("the ticket trade", () => {
  const trade = (ticket: string, headers: Record<string, string> = { origin: SITE }) =>
    call("POST", "/api/v1/cloud/app/session", { headers: { "content-type": "application/json", ...headers }, body: json({ ticket }) });

  async function ticket(): Promise<string> {
    const res = await call("POST", "/api/v1/cloud/app/ticket", { headers: device() });
    assert.equal(res.status, 200);
    const body = (await res.json()) as { ticket: string; expiresAt: string };
    assert.match(body.ticket, /^[A-Za-z0-9_-]{22}$/);
    assert.equal(body.expiresAt, new Date(NOW + 60_000).toISOString());
    return body.ticket;
  }

  it("makes a ticket for the device, kept only as its hash, and never asks apps/cloud", async () => {
    const t = await ticket();
    assert.ok(w.tickets.has(secretSha(t)));
    assert.equal([...w.tickets.keys()].includes(t), false);
    assert.equal(w.upstream.length, 0);
  });

  it("trades a ticket once for a partitioned cookie, which then signs the page in", async () => {
    const t = await ticket();
    const res = await trade(t);
    assert.equal(res.status, 200);
    const cookie = res.headers.get("set-cookie") ?? "";
    assert.match(cookie, /^coere_app=[A-Za-z0-9_-]{43}; Path=\/; Max-Age=43200; HttpOnly; Secure; SameSite=None; Partitioned$/);
    const value = cookie.split(";")[0]!.slice(APP_COOKIE.length + 1);
    assert.ok(w.sessions.has(secretSha(value)), "the session is kept as the cookie's hash");

    const again = await trade(t);
    assert.equal(again.status, 401, "a ticket works once");
    assert.equal(again.headers.get("set-cookie"), null);

    const called = await call("POST", "/api/v1/cloud/app/call", { headers: { origin: SITE, cookie: `${APP_COOKIE}=${value}` }, body: json({ method: "memory.status" }) });
    assert.equal(called.status, 200);
    assert.equal(new Headers(w.upstream[0]!.init.headers).get(SERVICE_USER_HEADER), USER);
  });

  it("hands the new session's hash to the frame session check, and nothing for a refused trade", async () => {
    const t = await ticket();
    const res = await trade(t);
    const value = (res.headers.get("set-cookie") ?? "").split(";")[0]!.slice(APP_COOKIE.length + 1);
    assert.deepEqual(w.frames, [{ sessionSha: secretSha(value), userId: USER }]);
    await trade(t);
    assert.equal(w.frames.length, 1);
  });

  it("refuses a late ticket, a made up one and a malformed body", async () => {
    const t = await ticket();
    w.tickets.get(secretSha(t))!.expires = NOW;
    assert.equal((await trade(t)).status, 401);
    assert.equal((await trade("A".repeat(22))).status, 401);
    assert.equal((await trade("short")).status, 400);
    assert.equal(new Set(w.notes.filter((n) => n.startsWith("cloud:ticket"))).size, 1, "noted under one key, so once a minute");
  });

  it("refuses a trade from another site", async () => {
    const t = await ticket();
    assert.equal((await trade(t, { origin: "https://evil.fake" })).status, 401);
    assert.equal(w.tickets.get(secretSha(t))!.used, false, "the ticket is still good for the real page");
  });

  it("limits trades per address", async () => {
    w.refuse.add("cloud.session.ip");
    assert.equal((await trade("A".repeat(22))).status, 429);
  });

  it("ends a frame session when its device is revoked", async () => {
    const t = await ticket();
    const value = ((await trade(t)).headers.get("set-cookie") ?? "").split(";")[0]!.slice(APP_COOKIE.length + 1);
    w.revoked.add(DEVICE);
    const res = await call("POST", "/api/v1/cloud/app/call", { headers: { origin: SITE, cookie: `${APP_COOKIE}=${value}` }, body: "{}" });
    assert.equal(res.status, 401);
    assert.equal((await call("POST", "/api/v1/cloud/app/ticket", { headers: device() })).status, 401, "a revoked device gets no ticket");
  });
});

describe("chat body reads", () => {
  const appCall = (method: string) => call("POST", "/api/v1/cloud/app/call", { headers: device(), body: json({ method }) });
  const marks = () => w.hits.filter((h) => h.name.startsWith("cloud.reads.")).map((h) => h.name).sort();

  it("counts a call that answers a chat's text in the account's and the fleet's marks", async () => {
    for (const method of ["getConversation", "getRawJson", "passage", "memory.quote"]) {
      w.hits = [];
      assert.equal((await appCall(method)).status, 200);
      assert.deepEqual(marks(), ["cloud.reads.all_day", "cloud.reads.user_day"], method);
    }
    w.hits = [];
    await call("POST", "/api/v1/cloud/transfer", { headers: device(), body: json({ key: "claude:x" }) });
    assert.deepEqual(marks(), ["cloud.reads.all_day", "cloud.reads.user_day"]);
  });

  it("does not count search, memory or a body that does not parse", async () => {
    for (const method of ["search", "memory.status", "listConversations"]) await appCall(method);
    await call("POST", "/api/v1/cloud/app/call", { headers: device(), body: "not json" });
    await call("POST", "/api/v1/cloud/recall", { headers: device(), body: json({ query: "fake" }) });
    assert.deepEqual(marks(), []);
  });

  it("writes cloud_bulk_read on the read that passes a bound, never refuses, and only once", async () => {
    w.hitsOf["cloud.reads.user_day"] = LIMITS["cloud.reads.user_day"].max;
    assert.equal((await appCall("getConversation")).status, 200);
    assert.deepEqual(w.noted, []);
    w.hitsOf["cloud.reads.user_day"] = LIMITS["cloud.reads.user_day"].max + 1;
    assert.equal((await appCall("getConversation")).status, 200, "a mark never refuses");
    assert.deepEqual(w.noted, [`cloud_bulk_read cloud:reads:${USER}`]);
    w.hitsOf["cloud.reads.user_day"] = LIMITS["cloud.reads.user_day"].max + 2;
    w.hitsOf["cloud.reads.all_day"] = LIMITS["cloud.reads.all_day"].max + 1;
    assert.equal((await appCall("getConversation")).status, 200);
    assert.deepEqual(w.noted, [`cloud_bulk_read cloud:reads:${USER}`, "cloud_bulk_read cloud:reads:all"]);
    assert.equal(w.upstream.length, 3);
  });
});
