import assert from "node:assert/strict";
import { createServer, type IncomingMessage, type Server } from "node:http";
import { createRequire, register } from "node:module";
import { after, before, beforeEach, describe, it } from "node:test";

// The page session on the account routes the web Console calls (coere-v2
// docs/design/v4-thin.md 3.2, page-auth.ts): a thin v4 frame's coere_app
// cookie, from this site's own pages only, with the device token's rules
// after it. The routes run through the real supabase-js client against a
// stand in for PostgREST. The cookie is made up for this test.

const local = createRequire(`${process.cwd()}/package.json`);
const serverOnly = local.resolve("server-only");
local.cache[serverOnly] = { id: serverOnly, filename: serverOnly, loaded: true, exports: {} } as NodeJS.Module;
register(
  `data:text/javascript,${encodeURIComponent(
    "export async function resolve(s, c, next) { return s === 'server-only' ? { url: 'data:text/javascript,', shortCircuit: true } : next(s, c); }",
  )}`,
);

const USER = "00000000-0000-4000-8000-0000000007a1";
const DEVICE = "00000000-0000-4000-8000-0000000007d1";
const OTHER = "00000000-0000-4000-8000-0000000007d2";
const COOKIE = `coere_app=${"A".repeat(43)}`;

const ACCOUNT_ROW = {
  device_id: null, user_id: USER, status: "active", plan_id: "ultra", monthly_limit_micros: 5_000_000, lifetime_limit_micros: null,
  storage_limit_bytes: 1_000_000, requests_per_minute: 600, month_cost_micros: 0, lifetime_cost_micros: 0, memory_sync: true,
  include_sensitive: false, org_id: null, daily_limit_micros: null, day_cost_micros: 0, first_build_done: true,
  first_build_limit_micros: 10_000_000, first_build_cost_micros: 0,
};

const db = { rpcs: [] as string[], session: true, filters: [] as string[] };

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
    await read(req);
    const send = (status: number, body?: unknown) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(body === undefined ? "" : JSON.stringify(body));
    };
    if (url.pathname === "/rest/v1/devices") {
      db.filters.push(url.searchParams.toString());
      return send(200, [
        { id: DEVICE, name: "Chrome on macOS", token_hint: "ab12", extension_version: "4.0.0", created_at: "2026-12-01T00:00:00Z", last_used_at: null, revoked_at: null },
        { id: OTHER, name: "Chrome on Windows", token_hint: "cd34", extension_version: "4.0.0", created_at: "2026-11-01T00:00:00Z", last_used_at: null, revoked_at: null },
      ]);
    }
    if (!url.pathname.startsWith("/rest/v1/rpc/")) return send(200, []);
    const fn = url.pathname.slice("/rest/v1/rpc/".length);
    db.rpcs.push(fn);
    if (fn === "cloud_app_session") return send(200, db.session ? [{ user_id: USER, device_id: DEVICE, expires_at: "2099-01-01T00:00:00Z" }] : []);
    if (fn === "cloud_service_account") return send(200, [ACCOUNT_ROW]);
    if (fn === "device_auth") return send(200, []);
    return send(200, null);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("no port");
  process.env.SUPABASE_URL = `http://127.0.0.1:${address.port}`;
  process.env.SUPABASE_SECRET_KEY = "sb_secret_page_test_000000000000";
  delete process.env.SUPABASE_PUBLISHABLE_KEY;
});

after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

beforeEach(() => {
  db.rpcs = [];
  db.filters = [];
  db.session = true;
});

async function devices(headers: Record<string, string>): Promise<Response> {
  const { GET } = (await import("./devices/route")) as { GET: (req: Request) => Promise<Response> };
  return GET(new Request("https://www.coere.ai/api/v1/devices", { headers }));
}

describe("the page session on the account routes", () => {
  it("lists the browsers for a frame's cookie from this site, the frame's own device current", async () => {
    const res = await devices({ cookie: COOKIE, "sec-fetch-site": "same-origin" });
    assert.equal(res.status, 200);
    const body = (await res.json()) as { devices: Array<{ id: string; current: boolean }> };
    assert.equal(body.devices.find((d) => d.id === DEVICE)?.current, true);
    assert.equal(body.devices.find((d) => d.id === OTHER)?.current, false);
    assert.deepEqual(db.rpcs.slice(0, 2), ["cloud_app_session", "cloud_service_account"]);
    assert.match(db.filters[0] ?? "", new RegExp(USER));
  });

  it("never spends the cookie from another site, and asks the database nothing then", async () => {
    const asked: Array<Record<string, string>> = [{ cookie: COOKIE, "sec-fetch-site": "cross-site" }, { cookie: COOKIE, origin: "https://evil.example" }, { cookie: COOKIE }];
    for (const headers of asked) {
      const res = await devices(headers);
      assert.equal(res.status, 401, JSON.stringify(headers));
    }
    assert.deepEqual(db.rpcs, []);
  });

  it("answers signed out for a cookie with no session, and takes a bearer token as before", async () => {
    db.session = false;
    assert.equal((await devices({ cookie: COOKIE, "sec-fetch-site": "same-origin" })).status, 401);
    db.rpcs = [];
    assert.equal((await devices({ cookie: COOKIE, "sec-fetch-site": "same-origin", authorization: `Bearer coere_dev_${"x".repeat(43)}` })).status, 401);
    assert.deepEqual(db.rpcs, ["device_auth"]);
  });

  it("still refuses what a device token may never do", async () => {
    const { POST } = (await import("./account/memory/route")) as { POST: (req: Request) => Promise<Response> };
    const res = await POST(new Request("https://www.coere.ai/api/v1/account/memory", {
      method: "POST",
      headers: { cookie: COOKIE, origin: "https://www.coere.ai", "content-type": "application/json" },
      body: JSON.stringify({ sync: true }),
    }));
    assert.equal(res.status, 409);
    assert.equal(((await res.json()) as { reason?: string }).reason, "web_session");
  });
});
