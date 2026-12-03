import assert from "node:assert/strict";
import { createServer, type IncomingMessage, type Server } from "node:http";
import { createRequire, register } from "node:module";
import { after, before, beforeEach, describe, it } from "node:test";

import { NextRequest } from "next/server";

// The growth routes run as on the server, through the real supabase-js
// client and the shared limiter, against a stand in for PostgREST.
// `server-only` throws outside a server bundle, so it loads as an empty
// module here.
const local = createRequire(`${process.cwd()}/package.json`);
const serverOnly = local.resolve("server-only");
local.cache[serverOnly] = { id: serverOnly, filename: serverOnly, loaded: true, exports: {} } as NodeJS.Module;
register(
  `data:text/javascript,${encodeURIComponent(
    "export async function resolve(s, c, next) { return s === 'server-only' ? { url: 'data:text/javascript,', shortCircuit: true } : next(s, c); }",
  )}`,
);

interface Call {
  fn: string;
  args: Record<string, unknown>;
}

const db = {
  calls: [] as Call[],
  /** How many hits of each bucket are allowed before the limiter says no. */
  allow: new Map<string, number>(),
  hits: new Map<string, number>(),
  missing: new Set<string>(),
  answers: new Map<string, unknown>(),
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
    const fn = url.pathname.slice("/rest/v1/rpc/".length);
    const args = JSON.parse((await read(req)) || "{}") as Record<string, unknown>;
    if (fn === "rate_limit_hit") {
      const bucket = String(args.p_bucket);
      const n = (db.hits.get(bucket) ?? 0) + Number(args.p_cost);
      db.hits.set(bucket, n);
      const allowed = n <= (db.allow.get(bucket) ?? Number(args.p_max));
      return send(200, allowed ? { allowed, hits: n } : { allowed, hits: n, retry_after: 42 });
    }
    db.calls.push({ fn, args });
    if (db.missing.has(fn)) return send(404, { code: "PGRST202", message: "Could not find the function" });
    return send(200, db.answers.has(fn) ? db.answers.get(fn) : null);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("no port");
  process.env.SUPABASE_URL = `http://127.0.0.1:${address.port}`;
  process.env.SUPABASE_SECRET_KEY = "sb_secret_route_test_0000000000000000";
  process.env.SECURITY_SALT = "growth-route-test-salt-0000000000000000";
});

after(() => new Promise<void>((resolve) => server.close(() => resolve())));

beforeEach(() => {
  db.calls = [];
  db.allow.clear();
  db.hits.clear();
  db.missing.clear();
  db.answers.clear();
  delete process.env.COERE_STORE_URL;
});

const idAt = (ms: number) => {
  const hex = ms.toString(16).padStart(12, "0");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-7d3e-9b1a-4f0c2d8e6a15`;
};
const FRESH = idAt(Date.now() - 60_000);
const INVITE = "Abcdefghijklmnopqrstu9";
const HUMAN = "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";
const BOT = "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)";

const ping = async (body: unknown, raw?: string) => {
  const { POST } = await import("../v1/install/route");
  return POST(new Request("https://www.coere.ai/api/v1/install", {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": "203.0.113.7" },
    body: raw ?? JSON.stringify(body),
  }));
};
const good = { installId: FRESH, version: "1.2.0", lang: "en-US", reason: "install" };

describe("POST /api/v1/install", () => {
  it("stores a ping and answers 204, again for the same id", async () => {
    db.answers.set("growth_install_ping", true);
    const res = await ping(good);
    assert.equal(res.status, 204);
    assert.equal(res.headers.get("cache-control"), "no-store");
    assert.deepEqual(db.calls.find((c) => c.fn === "growth_install_ping")?.args, { p_install: FRESH, p_version: "1.2.0", p_lang: "en-us", p_reason: "install" });
    db.answers.set("growth_install_ping", false);
    assert.equal((await ping(good)).status, 204);
  });

  it("refuses bad shapes and ids outside their window", async () => {
    for (const bad of [
      { ...good, installId: "x" },
      { ...good, installId: idAt(Date.now() - 31 * 86_400_000) },
      { ...good, installId: idAt(Date.now() + 25 * 3_600_000) },
      { ...good, version: "1.2.0-beta" },
      { ...good, lang: "english please" },
      { ...good, reason: "reinstall" },
      { ...good, email: "maya@fernhill.example" },
      [],
    ]) {
      assert.equal((await ping(bad)).status, 400, JSON.stringify(bad));
    }
    assert.equal((await ping(null, "{")).status, 400);
    assert.equal((await ping({ ...good, reason: "update", installId: idAt(Date.UTC(2026, 2, 1)) })).status, 204);
  });

  it("takes a ping from a computer whose clock runs up to a day fast", async () => {
    assert.equal((await ping({ ...good, installId: idAt(Date.now() + 15 * 60_000) })).status, 204);
    assert.equal((await ping({ ...good, installId: idAt(Date.now() + 23 * 3_600_000) })).status, 204);
  });

  it("answers 413 past 1 KiB", async () => {
    assert.equal((await ping(null, JSON.stringify({ ...good, pad: "x".repeat(2000) }))).status, 413);
  });

  it("answers 429 with Retry-After past 30 an hour", async () => {
    db.allow.set("install.ip", 1);
    assert.equal((await ping(good)).status, 204);
    const res = await ping(good);
    assert.equal(res.status, 429);
    assert.equal(res.headers.get("retry-after"), "42");
  });

  it("answers 503 before the migration", async () => {
    db.missing.add("growth_install_ping");
    assert.equal((await ping(good)).status, 503);
  });
});

const open = async (body: unknown, ua = HUMAN) => {
  const { POST } = await import("./open/route");
  return POST(new NextRequest("https://www.coere.ai/api/growth/open", {
    method: "POST",
    headers: { "content-type": "application/json", "user-agent": ua, "x-forwarded-for": "203.0.113.8" },
    body: JSON.stringify(body),
  }));
};

describe("POST /api/growth/open", () => {
  it("counts a live invite and keeps it in the growth cookie", async () => {
    db.answers.set("growth_invite_open", "live");
    const res = await open({ kind: "invite", code: INVITE, utm: { source: "Newsletter" } });
    assert.equal(res.status, 204);
    assert.deepEqual(db.calls.find((c) => c.fn === "growth_invite_open")?.args, { p_code: INVITE, p_started: false });
    const cookie = res.headers.get("set-cookie") ?? "";
    assert.match(cookie, /^coere_growth=/);
    assert.match(cookie, /HttpOnly/i);
    assert.match(cookie, /SameSite=lax/i);
    assert.ok(!cookie.includes(INVITE));
  });

  it("answers 204 with no cookie for an unknown code, and counts nothing for a bot", async () => {
    db.answers.set("growth_invite_open", "unknown");
    const res = await open({ kind: "invite", code: INVITE });
    assert.equal(res.status, 204);
    assert.equal(res.headers.get("set-cookie"), null);
    db.calls = [];
    const bot = await open({ kind: "invite", code: INVITE }, BOT);
    assert.equal(bot.status, 204);
    assert.equal(db.calls.length, 0);
  });

  it("answers 204 and reads nothing for a malformed body or code", async () => {
    assert.equal((await open({ kind: "referral", code: INVITE })).status, 204);
    assert.equal((await open({ kind: "invite", code: "short" })).status, 204);
    assert.equal(db.calls.length, 0);
  });

  it("a long campaign never costs the open or the cookie", async () => {
    db.answers.set("growth_invite_open", "live");
    // An older page, or a hand made address, can still send a campaign past 40 characters: it is dropped, the open is not.
    const utm = { source: "newsletter", medium: "email", campaign: "spring_launch_".repeat(20) };
    const body = { kind: "invite", code: INVITE, utm };
    assert.ok(JSON.stringify(body).length > 256 && JSON.stringify(body).length < 1024);
    const res = await open(body);
    assert.equal(db.calls.filter((c) => c.fn === "growth_invite_open").length, 1);
    assert.match(res.headers.get("set-cookie") ?? "", /^coere_growth=/);
  });

  it("counts nothing past 60 opens a minute", async () => {
    db.allow.set("growth_open.ip", 0);
    assert.equal((await open({ kind: "invite", code: INVITE })).status, 204);
    assert.equal(db.calls.length, 0);
  });
});

describe("GET /api/growth/start", () => {
  const start = async (q: string) => {
    const { GET } = await import("./start/route");
    return GET(new NextRequest(`https://www.coere.ai/api/growth/start?${q}`, { headers: { "user-agent": HUMAN } }));
  };

  it("sets the cookie and goes to /install until the store listing is live", async () => {
    db.answers.set("growth_invite_open", "live");
    const res = await start(`invite=${INVITE}`);
    assert.equal(res.status, 303);
    assert.equal(res.headers.get("location"), "https://www.coere.ai/install");
    assert.match(res.headers.get("set-cookie") ?? "", /^coere_growth=/);
    assert.deepEqual(db.calls[0]?.args, { p_code: INVITE, p_started: true });
  });

  it("goes to the store when COERE_STORE_URL is set, and a malformed code still goes", async () => {
    process.env.COERE_STORE_URL = "https://chromewebstore.google.com/detail/coere/abc";
    const res = await start("invite=nope");
    assert.equal(res.headers.get("location"), "https://chromewebstore.google.com/detail/coere/abc");
    assert.equal(res.headers.get("set-cookie"), null);
    assert.equal(db.calls.length, 0);
  });
});

describe("GET /r/<code>", () => {
  const visit = async (code: string, q = "", ua = HUMAN) => {
    const { GET } = await import("../../r/[code]/route");
    return GET(new NextRequest(`https://www.coere.ai/r/${code}${q}`, { headers: { "user-agent": ua } }), { params: Promise.resolve({ code }) });
  };

  it("keeps a known code in the cookie and goes home, or to /install", async () => {
    db.answers.set("growth_referral_open", true);
    const res = await visit("ABCD-2345", "?utm_source=friends");
    assert.equal(res.status, 307);
    assert.equal(res.headers.get("location"), "https://www.coere.ai/");
    assert.match(res.headers.get("set-cookie") ?? "", /^coere_growth=/);
    assert.deepEqual(db.calls[0]?.args, { p_code: "abcd2345" });
    assert.equal((await visit("abcd2345", "?to=install")).headers.get("location"), "https://www.coere.ai/install");
    assert.equal((await visit("abcd2345", "?to=elsewhere")).headers.get("location"), "https://www.coere.ai/");
  });

  it("an unknown code, a bad code or a bot goes home with nothing written", async () => {
    db.answers.set("growth_referral_open", false);
    assert.equal((await visit("abcd2345")).headers.get("set-cookie"), null);
    db.calls = [];
    assert.equal((await visit("not-a-code!")).headers.get("location"), "https://www.coere.ai/");
    assert.equal((await visit("abcd2345", "", BOT)).headers.get("set-cookie"), null);
    assert.equal(db.calls.length, 0);
  });

  it("a malformed escape goes home like an unknown code, never a 500", async () => {
    for (const code of ["%", "%E0%A4%A", "abc%zz45"]) {
      const res = await visit(code);
      assert.equal(res.status, 307, code);
      assert.equal(res.headers.get("location"), "https://www.coere.ai/", code);
    }
    assert.equal(db.calls.length, 0);
  });
});
