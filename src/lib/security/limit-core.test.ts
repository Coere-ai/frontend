import assert from "node:assert/strict";
import { test } from "node:test";

import { createAttemptLimiter } from "../auth/attempts";
import { parseIp } from "./ip";
import { createSharedLimiter, ipSubject, limitKey, LIMITS, readAnswer, type LimitRpc } from "./limit-core";

/** A stand in for rate_limit_hit: one table every "server instance" shares, as Postgres is. */
function fakeDatabase() {
  const rows = new Map<string, number>();
  const calls: Array<{ p_bucket: string; p_key: string }> = [];
  const rpc: LimitRpc = async (_fn, a) => {
    calls.push({ p_bucket: a.p_bucket, p_key: a.p_key });
    const id = `${a.p_bucket}|${a.p_key}`;
    const hits = Math.max(0, (rows.get(id) ?? 0) + a.p_cost);
    rows.set(id, hits);
    return { data: { allowed: hits <= a.p_max, hits, retry_after: hits <= a.p_max ? 0 : 42 }, error: null };
  };
  return { rpc, calls, rows };
}

test("the old limiter in memory gave every server instance its own budget", () => {
  // Two instances of what guard.ts kept before: together they let twice the limit through.
  const a = createAttemptLimiter({ max: 10, windowMs: 900_000 });
  const b = createAttemptLimiter({ max: 10, windowMs: 900_000 });
  let through = 0;
  for (let i = 0; i < 20; i++) if (!(i % 2 ? a : b).hit("ip:203.0.113.7")) through += 1;
  assert.equal(through, 20);
});

test("two server instances share one budget through the database", async () => {
  const db = fakeDatabase();
  const one = createSharedLimiter({ rpc: db.rpc, secret: () => "s" });
  const two = createSharedLimiter({ rpc: db.rpc, secret: () => "s" });
  let through = 0;
  for (let i = 0; i < 20; i++) if ((await (i % 2 ? one : two).hit("sign_in.ip", "ip:203.0.113.7")).allowed) through += 1;
  assert.equal(through, LIMITS["sign_in.ip"].max);
});

test("a refusal carries the database's retry time", async () => {
  const db = fakeDatabase();
  const l = createSharedLimiter({ rpc: db.rpc, secret: () => "s" });
  for (let i = 0; i < 5; i++) await l.hit("waitlist.ip", "ip:1.2.3.4");
  assert.deepEqual(await l.hit("waitlist.ip", "ip:1.2.3.4"), { allowed: false, hits: 6, retryAfterSeconds: 42 });
});

test("the key is a keyed hash, the same in every bucket, never the address", async () => {
  const db = fakeDatabase();
  const l = createSharedLimiter({ rpc: db.rpc, secret: () => "s" });
  await l.hit("sign_in.ip", "ip:203.0.113.7");
  await l.hit("sign_up.ip", "ip:203.0.113.7");
  assert.equal(db.calls[0].p_key, db.calls[1].p_key);
  assert.equal(db.calls[0].p_key, limitKey("ip:203.0.113.7", "s"));
  assert.match(db.calls[0].p_key, /^[0-9a-f]{32}$/);
  assert.ok(!db.calls[0].p_key.includes("203"));
  assert.notEqual(limitKey("ip:203.0.113.7", "other secret"), db.calls[0].p_key);
});

test("a refund gives a hit back", async () => {
  const db = fakeDatabase();
  const l = createSharedLimiter({ rpc: db.rpc, secret: () => "s" });
  await l.hit("export.user", "user:u1");
  await l.refund("export.user", "user:u1");
  assert.equal([...db.rows.values()][0], 0);
});

test("without the database the rule holds in memory, never open", async () => {
  let heard = "";
  const broken: LimitRpc = async () => ({ data: null, error: { code: "PGRST202" } });
  const l = createSharedLimiter({ rpc: broken, secret: () => "s", onFallback: (_n, code) => (heard = code) });
  const answers = [];
  for (let i = 0; i < 7; i++) answers.push((await l.hit("interest.ip", "ip:1.2.3.4")).allowed);
  assert.deepEqual(answers, [true, true, true, true, true, false, false]);
  assert.equal(heard, "PGRST202");
  const none = createSharedLimiter({ rpc: null, secret: () => "s" });
  for (let i = 0; i < 5; i++) await none.hit("interest.ip", "ip:1.2.3.4");
  assert.equal((await none.hit("interest.ip", "ip:1.2.3.4")).allowed, false);
  const throws: LimitRpc = () => Promise.reject(new Error("down"));
  const t = createSharedLimiter({ rpc: throws, secret: () => "s" });
  assert.equal((await t.hit("interest.ip", "ip:1.2.3.4")).allowed, true);
});

test("the memory windows end and start again", async () => {
  let now = 0;
  const l = createSharedLimiter({ rpc: null, secret: () => "s", now: () => now });
  for (let i = 0; i < 6; i++) await l.hit("waitlist.ip", "ip:1.2.3.4");
  assert.equal((await l.hit("waitlist.ip", "ip:1.2.3.4")).allowed, false);
  now = 61_000;
  assert.equal((await l.hit("waitlist.ip", "ip:1.2.3.4")).allowed, true);
});

test("only a well formed answer is trusted", () => {
  assert.equal(readAnswer(null), null);
  assert.equal(readAnswer({ allowed: "yes", hits: 1 }), null);
  assert.deepEqual(readAnswer({ allowed: false, hits: 3, retry_after: 0 }), { allowed: false, hits: 3, retryAfterSeconds: 1 });
});

test("the address subject is one spelling per limit unit, so a raw header cannot mint fresh budgets", () => {
  assert.equal(ipSubject("203.0.113.7"), ipSubject(" ::ffff:203.0.113.7"));
  assert.equal(ipSubject("2001:db8:1:2::1"), ipSubject("2001:DB8:1:2:0:0:0:9999"), "addresses in one IPv6 /64 share one budget");
  assert.equal(ipSubject("not an address"), ipSubject(null), "a header that is not an address falls in the shared unknown bucket");
  assert.equal(ipSubject("1.2.3.4, 5.6.7.8"), "ip:unknown");
});

test("a lift typed in the console's spelling clears the key the limiter counts for the mapped form", () => {
  // The console's lift action keys by parseIp(raw).text; the limiter keys by the raw header.
  const typed = parseIp("203.0.113.7")!.text;
  assert.equal(limitKey(ipSubject(typed), "s"), limitKey(ipSubject("::ffff:203.0.113.7"), "s"));
  assert.equal(limitKey(ipSubject(parseIp("2001:db8:1:2::1")!.text), "s"), limitKey(ipSubject("2001:0db8:0001:0002:0000:0000:0000:0042"), "s"));
});

test("a peek reads the count and adds nothing", async () => {
  const db = fakeDatabase();
  const limiter = createSharedLimiter({ rpc: db.rpc, secret: () => "s" });
  await limiter.hit("admin_sign_in.all", "all");
  await limiter.hit("admin_sign_in.all", "all");
  assert.equal((await limiter.peek("admin_sign_in.all", "all")).hits, 2);
  assert.equal((await limiter.peek("admin_sign_in.all", "all")).hits, 2);
});
