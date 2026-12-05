import assert from "node:assert/strict";
import { test } from "node:test";

import { fingerprintOf, handleIngest, MAX_EVENTS, parseBatch, type IngestDeps, type StoredRow } from "./ingest";
import { groupKey } from "./scrub";

const CHROME = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const EXT = `chrome-extension://${"a".repeat(32)}`;
const U1 = "0b6f7c1e-2a3b-4c5d-8e9f-0a1b2c3d4e5f";

const event = (o: Record<string, unknown> = {}) => ({ kind: "error", message: "TypeError: x is undefined", stack: "TypeError: x\n    at f (https://www.coere.ai/a.js:1:2)", ...o });
const batch = (o: Record<string, unknown> = {}) => ({ v: 1, source: "site", page: "/pricing", app: "a1b2c3d", events: [event()], ...o });

function post(body: unknown, headers: Record<string, string> = {}): Request {
  const text = typeof body === "string" ? body : JSON.stringify(body);
  return new Request("https://www.coere.ai/api/dev-errors", {
    method: "POST",
    body: text,
    headers: { host: "www.coere.ai", origin: "https://www.coere.ai", "user-agent": CHROME, "content-type": "application/json", ...headers },
  });
}

function deps(o: Partial<{ limited: boolean; user: string | null; stored: boolean }> = {}) {
  const stored: StoredRow[][] = [];
  const accounts: string[] = [];
  const d: IngestDeps = {
    limited: async () => o.limited ?? false,
    account: async (_req, source) => {
      accounts.push(source);
      return o.user ?? null;
    },
    store: async (rows) => {
      stored.push(rows);
      return o.stored ?? true;
    },
  };
  return { d, stored, accounts };
}

test("a good batch is stored with its scrubbed fields, browser, os and account", async () => {
  const { d, stored } = deps({ user: U1 });
  const res = await handleIngest(post(batch({ events: [event({ message: "no account for maya@fernhill.example", repeats: 3 })] })), d);
  assert.equal(res.status, 204);
  const [row] = stored[0]!;
  assert.equal(row!.message, "no account for <email>");
  assert.equal(row!.browser, "Chrome");
  assert.equal(row!.os, "macOS");
  assert.equal(row!.user_id, U1);
  assert.equal(row!.repeats, 3);
  assert.equal(row!.page, "/pricing");
  assert.equal(row!.app_version, "a1b2c3d");
  assert.equal(row!.fingerprint, fingerprintOf(groupKey("error", "no account for <email>", row!.stack)));
  assert.match(row!.fingerprint, /^[0-9a-f]{16}$/);
});

test("the server scrubs again whatever the page sent", async () => {
  const { d, stored } = deps();
  await handleIngest(post(batch({ page: "/r/x7Kp2mQ9vT4wZ1?code=1", events: [event({ message: "x".repeat(2000), stack: `at f (https://www.coere.ai/a.js?token=${"z9".repeat(20)}:1:1)` })] })), d);
  const [row] = stored[0]!;
  assert.equal(row!.page, "/r/:id");
  assert.equal(row!.message.length, 300);
  assert.equal(row!.stack, "at f (https://www.coere.ai/a.js:1:1)");
});

test("a bot or a missing user agent is refused before anything is read", async () => {
  const { d, stored } = deps();
  assert.equal((await handleIngest(post(batch(), { "user-agent": "Mozilla/5.0 (compatible; Googlebot/2.1)" }), d)).status, 403);
  assert.equal((await handleIngest(post(batch(), { "user-agent": "" }), d)).status, 403);
  assert.equal((await handleIngest(post(batch(), { "user-agent": "HeadlessChrome/131" }), d)).status, 403);
  assert.equal(stored.length, 0);
});

test("over the limit answers 429 and stores nothing", async () => {
  const { d, stored } = deps({ limited: true });
  const res = await handleIngest(post(batch()), d);
  assert.equal(res.status, 429);
  assert.equal(res.headers.get("retry-after"), "60");
  assert.equal(stored.length, 0);
});

test("junk is refused", async () => {
  const { d, stored } = deps();
  for (const body of [
    "not json",
    [],
    { v: 2, source: "site", page: "/", events: [event()] },
    batch({ source: "server" }),
    batch({ page: "https://evil.example/" }),
    batch({ page: "//evil.example" }),
    batch({ events: [] }),
    batch({ events: Array.from({ length: MAX_EVENTS + 1 }, () => event()) }),
    batch({ events: [event({ kind: "info" }), event({ message: "" }), event({ message: 42 })] }),
    { v: 1, source: "extension", page: "content", events: [event()] },
  ]) {
    assert.equal((await handleIngest(post(body), d)).status, 400, JSON.stringify(body).slice(0, 80));
  }
  assert.equal(stored.length, 0);
});

test("a body over 16 KB is refused as too large", async () => {
  const { d } = deps();
  const res = await handleIngest(post(batch({ events: [event({ message: "x".repeat(20_000) })] })), d);
  assert.equal(res.status, 413);
});

test("a site batch from another site is refused; an extension batch comes from an extension", async () => {
  const { d, stored } = deps();
  assert.equal((await handleIngest(post(batch(), { origin: "https://evil.example" }), d)).status, 403);
  assert.equal((await handleIngest(post(batch({ source: "extension", page: "console" }), { origin: "https://evil.example" }), d)).status, 403);
  assert.equal((await handleIngest(post(batch({ source: "extension", page: "console" }), { origin: EXT }), d)).status, 204);
  assert.equal(stored.length, 1);
  assert.equal(stored[0]![0]!.source, "extension");
  assert.equal(stored[0]![0]!.page, "console");
});

test("the account lookup is told the source, and a failed lookup is anonymous", async () => {
  const { d, accounts, stored } = deps();
  await handleIngest(post(batch({ source: "extension", page: "worker" }), { origin: EXT }), d);
  assert.deepEqual(accounts, ["extension"]);
  const failing: IngestDeps = { ...d, account: async () => Promise.reject(new Error("down")) };
  assert.equal((await handleIngest(post(batch()), failing)).status, 204);
  assert.equal(stored[1]![0]!.user_id, null);
});

test("storage that fails answers 503", async () => {
  const { d } = deps({ stored: false });
  assert.equal((await handleIngest(post(batch()), d)).status, 503);
});

test("a bad event is dropped alone, repeats are clamped and a bad version is dropped", () => {
  const b = parseBatch(batch({ app: "<script>", events: [event({ repeats: 1e9 }), event({ kind: "nope" }), event({ kind: "warning", repeats: -4, page: "/about" })] }));
  assert.ok(b);
  assert.equal(b.app, null);
  assert.deepEqual(b.events.map((e) => [e.kind, e.repeats, e.page]), [["error", 1000, "/pricing"], ["warning", 1, "/about"]]);
});

test("a thin extension's rules refusal is stored and reported once per refusal; a site page's line is not", async () => {
  const { d } = deps({ user: U1 });
  const seen: Array<{ reasons: string[]; userId: string | null }> = [];
  d.rulesRefused = (reasons, userId) => void seen.push({ reasons, userId });
  const lines = ["Coere rules refused: bad_sig", "Coere rules refused: bad_sig", "Coere rules refused: rollback", "Coere rules refused: Bad Sig", "TypeError: x"];
  const res = await handleIngest(post(batch({ source: "extension", page: "worker", events: lines.map((message) => event({ kind: "warning", message })) }), { origin: EXT, authorization: "Bearer coere_dev_x" }), d);
  assert.equal(res.status, 204);
  assert.deepEqual(seen, [{ reasons: ["bad_sig", "rollback"], userId: U1 }]);
  await handleIngest(post(batch({ events: [event({ kind: "warning", message: "Coere rules refused: bad_sig" })] })), d);
  assert.equal(seen.length, 1, "a site page cannot report one");
  const { d: failing } = deps({ stored: false });
  failing.rulesRefused = () => assert.fail("nothing is reported when nothing was stored");
  await handleIngest(post(batch({ source: "extension", page: "worker", events: [event({ kind: "warning", message: "Coere rules refused: bad_sig" })] }), { origin: EXT }), failing);
});
