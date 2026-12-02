import assert from "node:assert/strict";
import { test } from "node:test";

import { ceilingInForce, ceilingOf, checkClear, isLimitKind, isPlanId, LIMIT_COLUMNS, readAccountLimits, readCeiling, readDailyForAll, readPlanLimits } from "./limit-input";

const form = (values: Record<string, string>) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(values)) fd.set(k, v);
  return (name: string) => fd.get(name);
};

test("an account's limits are dollars with cents, and blank means the plan's", () => {
  assert.deepEqual(readAccountLimits(form({ daily: "2.50", firstBuild: "$10", monthly: "", lifetime: " " })), {
    ok: true,
    limits: { daily: 2_500_000, first_build: 10_000_000, monthly: null, lifetime: null },
  });
  assert.deepEqual(readAccountLimits(form({})), { ok: true, limits: { daily: null, first_build: null, monthly: null, lifetime: null } });
  // Zero is a limit (nothing may be spent), not the plan's.
  assert.deepEqual(readAccountLimits(form({ daily: "0" })), { ok: true, limits: { daily: 0, first_build: null, monthly: null, lifetime: null } });
});

test("a bad amount is refused, naming the field", () => {
  assert.deepEqual(readAccountLimits(form({ daily: "-1" })), { ok: false, error: "Daily limit: Type an amount in dollars, like 25 or 12.50." });
  assert.equal(readAccountLimits(form({ firstBuild: "1.234" })).ok, false);
  assert.match((readAccountLimits(form({ firstBuild: "abc" })) as { error: string }).error, /^First build allowance:/);
  assert.match((readAccountLimits(form({ monthly: "100001" })) as { error: string }).error, /^Monthly limit: A limit can be at most/);
});

test("a plan needs a first build and monthly amount, and may have no daily or lifetime limit", () => {
  assert.deepEqual(readPlanLimits(form({ daily: "2", firstBuild: "10", monthly: "5", lifetime: "" })), {
    ok: true,
    limits: { daily: 2_000_000, first_build: 10_000_000, monthly: 5_000_000, lifetime: null },
  });
  assert.deepEqual(readPlanLimits(form({ daily: "", firstBuild: "10", monthly: "5" })), {
    ok: true,
    limits: { daily: null, first_build: 10_000_000, monthly: 5_000_000, lifetime: null },
  });
  assert.match((readPlanLimits(form({ daily: "x", firstBuild: "10", monthly: "5" })) as { error: string }).error, /^Daily limit:/);
  assert.match((readPlanLimits(form({ daily: "2", firstBuild: "", monthly: "5" })) as { error: string }).error, /^First build allowance:/);
  assert.match((readPlanLimits(form({ daily: "2", firstBuild: "10", monthly: "" })) as { error: string }).error, /^Monthly limit:/);
  assert.match((readPlanLimits(form({ daily: "2", firstBuild: "10", monthly: "5", lifetime: "x" })) as { error: string }).error, /^Lifetime limit:/);
});

test("the daily limit for every plan is an amount, or blank for off", () => {
  assert.deepEqual(readDailyForAll("3.25"), { ok: true, micros: 3_250_000 });
  assert.deepEqual(readDailyForAll(""), { ok: true, micros: null });
  assert.deepEqual(readDailyForAll(null), { ok: true, micros: null });
  assert.deepEqual(readDailyForAll("0"), { ok: true, micros: 0 });
  assert.match((readDailyForAll("-2") as { error: string }).error, /^Daily limit:/);
});

test("only the four kinds can be cleared, each by its own column", () => {
  for (const kind of ["daily", "first_build", "monthly", "lifetime"]) assert.ok(isLimitKind(kind), kind);
  for (const bad of ["status", "plan_id", "", null, 1, "daily_limit_micros"]) assert.equal(isLimitKind(bad), false, String(bad));
  assert.deepEqual(Object.values(LIMIT_COLUMNS), ["daily_limit_micros", "first_build_limit_micros", "monthly_limit_micros", "lifetime_limit_micros"]);
});

test("a plan id is the shape the plans table holds", () => {
  assert.ok(isPlanId("free"));
  assert.ok(isPlanId("team_2"));
  for (const bad of ["", "Free", "a b", "x".repeat(41), null, "free;drop"]) assert.equal(isPlanId(bad), false, String(bad));
});

test("clearing every override needs a known kind and the operator's confirm", () => {
  assert.deepEqual(checkClear("daily", true), { ok: true, column: "daily_limit_micros" });
  assert.deepEqual(checkClear("first_build", true), { ok: true, column: "first_build_limit_micros" });
  assert.equal(checkClear("daily", false).ok, false);
  assert.equal(checkClear("daily", "true").ok, false);
  assert.equal(checkClear("status", true).ok, false);
  assert.equal(checkClear(undefined, true).ok, false);
});

test("the monthly ceiling is an amount from nothing to $1,000, never blank", () => {
  assert.deepEqual(readCeiling("10"), { ok: true, micros: 10_000_000 });
  assert.deepEqual(readCeiling("$12.50"), { ok: true, micros: 12_500_000 });
  assert.deepEqual(readCeiling("0"), { ok: true, micros: 0 });
  assert.deepEqual(readCeiling("1000"), { ok: true, micros: 1_000_000_000 });
  assert.equal(readCeiling("1000.01").ok, false);
  assert.equal(readCeiling("").ok, false);
  assert.equal(readCeiling(null).ok, false);
  assert.match((readCeiling("-5") as { error: string }).error, /^Monthly ceiling:/);
});

test("a stored ceiling reads as the database reads it", () => {
  assert.deepEqual(ceilingOf({ micros: 20_000_000 }), { micros: 20_000_000, stored: true });
  assert.deepEqual(ceilingOf({ micros: 5e15 }), { micros: 1_000_000_000, stored: true });
  assert.deepEqual(ceilingOf({ micros: "lots" }), { micros: 10_000_000, stored: false });
  assert.deepEqual(ceilingOf(null), { micros: 10_000_000, stored: false });
  assert.deepEqual(ceilingOf({ micros: -1 }), { micros: 10_000_000, stored: false });
});

test("the ceiling is in force only once the migration that enforces it has run", () => {
  // Before 20261203200000_spend_cap, spend_ceiling_micros is not there and reserve_spend ignores the row, even once it is saved.
  const missing = { data: null, error: { code: "PGRST202" } };
  assert.deepEqual(ceilingInForce({ micros: 12_500_000 }, missing), { micros: 12_500_000, stored: true, enforced: false });
  assert.deepEqual(ceilingInForce(null, missing), { micros: 10_000_000, stored: false, enforced: false });
  // After it, the database's own reading is the figure shown.
  assert.deepEqual(ceilingInForce({ micros: 12_500_000 }, { data: 12_500_000, error: null }), { micros: 12_500_000, stored: true, enforced: true });
  assert.deepEqual(ceilingInForce({ micros: "lots" }, { data: "10000000", error: null }), { micros: 10_000_000, stored: false, enforced: true });
  assert.throws(() => ceilingInForce(null, { data: null, error: { code: "XX000" } }));
});
