import assert from "node:assert/strict";
import { test } from "node:test";

import { createSharedLimiter, LIMITS, type LimitRpc } from "../security/limit-core";
import { adminSignInFailed, adminSignInGate, checkSignInLimit, rememberSignIn } from "./sign-in-limit";

/** One shared table, as Postgres is for every server instance. */
function limiter() {
  const rows = new Map<string, number>();
  const rpc: LimitRpc = async (_fn, a) => {
    const id = `${a.p_bucket}|${a.p_key}`;
    const hits = Math.max(0, (rows.get(id) ?? 0) + a.p_cost);
    rows.set(id, hits);
    return { data: { allowed: hits <= a.p_max, hits, retry_after: hits <= a.p_max ? 0 : 60 }, error: null };
  };
  return createSharedLimiter({ rpc, secret: () => "s" });
}

const v6 = (i: number) => `2001:db8:${(i >> 16) & 0xffff}:${i & 0xffff}::1`;

test("a username whose budget others spent still lets its owner in from a network it used before", async () => {
  const d = limiter();
  await rememberSignIn(d, "198.51.100.20", "ana");
  // Six attacking addresses, each inside its own 10, spend the username's 50.
  for (let i = 0; i < 60; i++) await checkSignInLimit(d, `203.0.113.${i % 6}`, "ana");
  assert.deepEqual(await checkSignInLimit(d, "203.0.113.9", "ana"), { spent: true, reason: "username" }, "a new address is refused");
  assert.deepEqual(await checkSignInLimit(d, "198.51.100.20", "ana"), { spent: false }, "the owner's own network is not");
  assert.deepEqual(await checkSignInLimit(d, "garbage", "ana"), { spent: true, reason: "username" }, "an address that does not parse is never known");
});

test("the address limit still holds for a known network", async () => {
  const d = limiter();
  await rememberSignIn(d, "198.51.100.20", "ana");
  for (let i = 0; i < LIMITS["sign_in.ip"].max; i++) assert.equal((await checkSignInLimit(d, "198.51.100.20", "ana")).spent, false);
  assert.deepEqual(await checkSignInLimit(d, "198.51.100.20", "ana"), { spent: true, reason: "address" });
});

test("rotating addresses inside one IPv6 /64 shares one address budget", async () => {
  const d = limiter();
  let through = 0;
  for (let i = 0; i < 40; i++) if (!(await checkSignInLimit(d, `2001:db8:1:2::${(i + 1).toString(16)}`, null)).spent) through++;
  assert.equal(through, LIMITS["sign_in.ip"].max);
});

test("admin sign in: failures from many addresses pause the form for everyone", async () => {
  const d = limiter();
  const max = LIMITS["admin_sign_in.all"].max;
  let tries = 0;
  for (let i = 0; i < 500; i++) {
    const address = v6(i * 0x10000);
    if ((await adminSignInGate(d, address, false)) !== "ok") continue;
    tries++;
    await adminSignInFailed(d);
  }
  assert.equal(tries, max, "rotating addresses gets no more guesses than the global budget");
  assert.equal(await adminSignInGate(d, "198.51.100.7", false), "all");
  assert.equal(await adminSignInGate(d, "198.51.100.8", true), "ok", "an address on SECURITY_ALLOW_IPS still reaches the form");
});

test("admin sign in: rotating inside one /64 hits the address limit", async () => {
  const d = limiter();
  let open = 0;
  for (let i = 0; i < 30; i++) if ((await adminSignInGate(d, `2001:db8:9:9::${(i + 1).toString(16)}`, false)) === "ok") open++;
  assert.equal(open, LIMITS["admin_sign_in.ip"].max);
});
