import assert from "node:assert/strict";
import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import Module from "node:module";
import path from "node:path";
import { after, before, beforeEach, test } from "node:test";

import { makeChoice, serializeChoice } from "@/lib/consent/consent";

// The beacon route against a stand in for Supabase that records every write.
// The route is a Server module, so `server-only` resolves to its empty build
// here, as it does in the server bundle.
const loader = Module as unknown as { _resolveFilename: (request: string, ...rest: unknown[]) => string };
const resolve = loader._resolveFilename;
const empty = path.join(process.cwd(), "node_modules/server-only/empty.js");
loader._resolveFilename = function (request: string, ...rest: unknown[]) {
  return request === "server-only" ? empty : resolve.call(this, request, ...rest);
};

type Write = { method: string; url: string; body: string };
let writes: Write[] = [];
const server = createServer((req: IncomingMessage, res) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    writes.push({ method: req.method ?? "", url: req.url ?? "", body });
    res.writeHead(201, { "content-type": "application/json" }).end("[]");
  });
});

let POST: (req: Request) => Promise<Response>;

before(async () => {
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  process.env.SUPABASE_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  process.env.SUPABASE_SECRET_KEY = "local";
  ({ POST } = await import("./route"));
});
after(() => server.close());
beforeEach(() => {
  writes = [];
});

const SESSION = "6f1c3a2e-6c1b-4a51-9b0e-5d7c8f0a1b2c";
const VISITOR = "0f8fad5b-d9cb-469f-a165-70867728950e";
let ip = 0;

function beacon(headers: Record<string, string>, body: Record<string, unknown> = {}): Request {
  // A fresh address each time, so the per address limit never answers for the gate.
  ip += 1;
  return new Request("https://www.coere.ai/api/site/track", {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": `198.51.100.${ip}`, "user-agent": "Mozilla/5.0 (Macintosh) Chrome/131.0", ...headers },
    body: JSON.stringify({ type: "view", sessionId: SESSION, visitorId: VISITOR, path: "/pricing", referrer: null, ...body }),
  });
}

const choice = (analytics: boolean) => `coere_consent=${serializeChoice(makeChoice({ analytics, booking: false }, Date.now()))}`;

test("with analytics consent the view is written, with no raw user agent and coarse coordinates", async () => {
  const res = await POST(beacon({ cookie: choice(true), "x-vercel-ip-country": "NL", "x-vercel-ip-latitude": "52.37403", "x-vercel-ip-longitude": "4.88969" }));
  assert.equal(res.status, 204);
  assert.equal(writes.length, 1);
  assert.match(writes[0].url, /site_visits/);
  const row = JSON.parse(writes[0].body);
  const visit = Array.isArray(row) ? row[0] : row;
  assert.equal(visit.visitor_id, VISITOR);
  assert.equal(visit.user_agent, null, "the raw user agent is not kept");
  assert.equal(visit.browser, "Chrome", "the browser family is still read from it");
  assert.equal(visit.latitude, 52.4);
  assert.equal(visit.longitude, 4.9);
});

test("204 and no write without the consent cookie", async () => {
  const res = await POST(beacon({}));
  assert.equal(res.status, 204);
  assert.deepEqual(writes, []);
});

test("204 and no write with analytics refused", async () => {
  const res = await POST(beacon({ cookie: choice(false) }));
  assert.equal(res.status, 204);
  assert.deepEqual(writes, []);
});

test("204 and no write with a malformed or expired choice", async () => {
  for (const value of ["1.1", "9.1.1.1764158400", `1.1.0.${Math.floor(Date.now() / 1000) - 181 * 86400}`]) {
    const res = await POST(beacon({ cookie: `coere_consent=${value}` }));
    assert.equal(res.status, 204);
  }
  assert.deepEqual(writes, []);
});

test("204 and no write with Sec-GPC: 1 or DNT: 1, even after a yes", async () => {
  for (const signal of [{ "sec-gpc": "1" }, { dnt: "1" }] as Record<string, string>[]) {
    const res = await POST(beacon({ cookie: choice(true), ...signal }));
    assert.equal(res.status, 204);
  }
  assert.deepEqual(writes, []);
});

test("every beacon type is gated, not only the view", async () => {
  for (const body of [
    { type: "heartbeat", durationSeconds: 12, maxScroll: 40 },
    { type: "sections", sections: [{ id: "pricing", seconds: 3, label: "Plans", position: 1 }] },
    { type: "event", kind: "cta", label: "Start", href: "/sign-up" },
  ]) {
    await POST(beacon({ cookie: choice(false) }, body));
    await POST(beacon({ "sec-gpc": "1", cookie: choice(true) }, body));
  }
  assert.deepEqual(writes, []);
});
