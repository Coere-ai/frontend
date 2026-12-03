import assert from "node:assert/strict";
import { test } from "node:test";

import { createDayLimiter, deleteAllowed, deleteUsageStatistics, readUsageChoice, saveUsageChoice, shareUsageAtSignUp, type UsageDb } from "./usage-choice";

// A stand in for the few supabase-js chains usage-choice.ts calls. Tables
// are arrays of rows; a table or column the migration has not made yet
// answers the error PostgREST gives for it.

type Row = Record<string, unknown>;
type Err = { code: string; message: string };

function fakeDb(tables: Record<string, Row[]>, missing: { tables?: string[]; columns?: string[] } = {}) {
  const calls: string[] = [];
  const noTable = (t: string): Err | null => (missing.tables?.includes(t) ? { code: "PGRST205", message: "no table" } : null);
  const noColumn = (names: string[]): Err | null => (names.some((c) => missing.columns?.includes(c)) ? { code: "42703", message: "no column" } : null);
  const db: UsageDb = {
    from(table: string) {
      const rows = () => tables[table] ?? [];
      return {
        select(columns: string) {
          const filters: Array<[string, unknown]> = [];
          const q = {
            eq(column: string, value: unknown) {
              filters.push([column, value]);
              return q;
            },
            async maybeSingle() {
              calls.push(`select ${table}`);
              const err = noTable(table) ?? noColumn(columns.split(",").map((c) => c.trim()));
              if (err) return { data: null, error: err };
              const hit = rows().find((r) => filters.every(([c, v]) => r[c] === v));
              return { data: hit ? Object.fromEntries(columns.split(",").map((c) => [c.trim(), hit[c.trim()]])) : null, error: null };
            },
          };
          return q;
        },
        update(values: Row) {
          return {
            async eq(column: string, value: unknown) {
              calls.push(`update ${table} ${Object.keys(values).join(",")}`);
              const err = noTable(table) ?? noColumn(Object.keys(values));
              if (err) return { error: err };
              for (const r of rows()) if (r[column] === value) Object.assign(r, values);
              return { error: null };
            },
          };
        },
        delete() {
          return {
            async eq(column: string, value: unknown) {
              calls.push(`delete ${table}`);
              const err = noTable(table);
              if (err) return { error: err };
              tables[table] = rows().filter((r) => r[column] !== value);
              return { error: null };
            },
          };
        },
      };
    },
  };
  return { db, calls, tables };
}

const MAYA = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";

test("the choice reads as stored, and On with saving off before the migration", async () => {
  const { db } = fakeDb({ profiles: [{ id: MAYA, share_usage: false, share_usage_at: "2026-11-20T10:00:00.000Z" }] });
  assert.deepEqual(await readUsageChoice(db, MAYA), { on: false, at: "2026-11-20T10:00:00.000Z", ready: true });

  const before = fakeDb({ profiles: [{ id: MAYA }] }, { columns: ["share_usage", "share_usage_at"] });
  assert.deepEqual(await readUsageChoice(before.db, MAYA), { on: true, at: null, ready: false });
  assert.deepEqual(await saveUsageChoice(before.db, MAYA, false), { ok: false, reason: "not_ready" });
});

test("saving writes the choice and its time to the person's own row only", async () => {
  const { db, tables } = fakeDb({ profiles: [{ id: MAYA, share_usage: true }, { id: OTHER, share_usage: true }] });
  const now = Date.parse("2026-11-26T09:00:00Z");
  assert.deepEqual(await saveUsageChoice(db, MAYA, false, now), { ok: true });
  assert.equal(tables.profiles[0].share_usage, false);
  assert.equal(tables.profiles[0].share_usage_at, "2026-11-26T09:00:00.000Z");
  assert.equal(tables.profiles[1].share_usage, true);
});

test("deleting removes the person's rollups, cuts them from the raw counts and zeroes their feature totals", async () => {
  const { db, tables } = fakeDb({
    activity_daily_user: [{ user_id: MAYA, day: "2026-11-25", uses: 4 }, { user_id: OTHER, day: "2026-11-25", uses: 9 }],
    activity_user_hours: [{ user_id: MAYA, month: "2026-11-01", uses: 4 }, { user_id: OTHER, month: "2026-11-01", uses: 9 }],
    growth_active_days: [{ user_id: MAYA, day: "2026-11-25" }, { user_id: OTHER, day: "2026-11-25" }],
    app_events: [{ id: 1, user_id: MAYA, device_id: "d1", kind: "transfer" }, { id: 2, user_id: OTHER, device_id: "d2", kind: "transfer" }],
    user_totals: [{ user_id: MAYA, transfers: 3, chats_saved: 7, cost_micros: 900 }, { user_id: OTHER, transfers: 5, chats_saved: 2, cost_micros: 100 }],
  });
  assert.deepEqual(await deleteUsageStatistics(db, MAYA), { ok: true });
  assert.deepEqual(tables.activity_daily_user.map((r) => r.user_id), [OTHER]);
  assert.deepEqual(tables.activity_user_hours.map((r) => r.user_id), [OTHER]);
  assert.deepEqual(tables.growth_active_days.map((r) => r.user_id), [OTHER], "their active days go too");
  assert.deepEqual(tables.app_events[0], { id: 1, user_id: null, device_id: null, kind: "transfer" });
  assert.equal(tables.app_events[1].user_id, OTHER);
  assert.equal(tables.user_totals[0].transfers, 0);
  assert.equal(tables.user_totals[0].chats_saved, 0);
  // Billing is not a usage statistic: the spend stays.
  assert.equal(tables.user_totals[0].cost_micros, 900);
  assert.equal(tables.user_totals[1].transfers, 5);
});

test("before the migration deleting still cuts the raw counts and zeroes the older totals", async () => {
  const { db, tables } = fakeDb(
    { app_events: [{ id: 1, user_id: MAYA, device_id: "d1" }], user_totals: [{ user_id: MAYA, transfers: 3 }] },
    { tables: ["activity_daily_user", "activity_user_hours", "growth_active_days"], columns: ["chats_saved", "memory_sent", "tokens_sent"] },
  );
  assert.deepEqual(await deleteUsageStatistics(db, MAYA), { ok: true });
  assert.equal(tables.app_events[0].user_id, null);
  assert.equal(tables.user_totals[0].transfers, 0);
});

test("a failed write answers a plain failure", async () => {
  const { db } = fakeDb({ app_events: [] }, { tables: ["app_events"] });
  assert.deepEqual(await deleteUsageStatistics(db, MAYA), { ok: false });
});

test("the delete limit allows three a day per account", () => {
  let now = 0;
  const limiter = createDayLimiter(3, () => now);
  assert.equal(limiter.hit(MAYA), true);
  assert.equal(limiter.hit(MAYA), true);
  assert.equal(limiter.hit(MAYA), true);
  assert.equal(limiter.hit(MAYA), false);
  assert.equal(limiter.hit(OTHER), true);
  now = 24 * 3_600_000;
  assert.equal(limiter.hit(MAYA), true);
});

test("a sign up with Global Privacy Control starts with usage statistics off", () => {
  assert.equal(shareUsageAtSignUp(new Headers()), true);
  assert.equal(shareUsageAtSignUp(new Headers({ "Sec-GPC": "1" })), false);
  assert.equal(shareUsageAtSignUp(new Headers({ "Sec-GPC": "0" })), true);
});

/** A stand in for hit_sign_up_limit: one fixed window counter per key, shared by every server instance. */
function sharedCounter(fails = false) {
  const rows = new Map<string, { start: number; attempts: number }>();
  const asked: Array<Record<string, unknown>> = [];
  let clock = 0;
  return {
    asked,
    tick(ms: number) {
      clock += ms;
    },
    async rpc(name: string, args: { p_hash: string; p_max: number; p_window_seconds: number }) {
      asked.push({ name, ...args });
      if (fails) return { data: null, error: { code: "PGRST202", message: "no function" } };
      const row = rows.get(args.p_hash);
      if (!row || row.start <= clock - args.p_window_seconds * 1000) rows.set(args.p_hash, { start: clock, attempts: 1 });
      else row.attempts += 1;
      return { data: rows.get(args.p_hash)!.attempts > args.p_max, error: null };
    },
  };
}

test("the delete limit holds across server instances, three a UTC day per account", async () => {
  const shared = sharedCounter();
  let now = Date.parse("2026-11-26T09:00:00Z");
  const instance = () => ({ rpc: shared.rpc, limiter: createDayLimiter(3, () => now), now: () => now });
  const MAYA = "11111111-1111-4111-8111-111111111111";
  // Each press lands on a fresh instance, as a script spread over cold starts would.
  for (let i = 0; i < 3; i++) assert.equal(await deleteAllowed(instance(), MAYA), true, `press ${i + 1}`);
  assert.equal(await deleteAllowed(instance(), MAYA), false, "fourth press on a new instance");
  assert.equal(await deleteAllowed(instance(), "22222222-2222-4222-8222-222222222222"), true, "another account");
  const keys = new Set(shared.asked.map((a) => a.p_hash));
  assert.ok([...keys].every((k) => /^[0-9a-f]{64}$/.test(String(k)) && !String(k).includes(MAYA)), "the key is a hash, not the id");
  assert.ok(shared.asked.every((a) => a.name === "hit_sign_up_limit" && a.p_max === 3));
  // The next UTC day is a new key, so the room comes back at midnight UTC.
  now = Date.parse("2026-11-27T00:00:01Z");
  assert.equal(await deleteAllowed(instance(), MAYA), true);
});

test("with the database limit unreachable the instance's own limit still holds", async () => {
  const shared = sharedCounter(true);
  const now = Date.parse("2026-11-26T09:00:00Z");
  const deps = { rpc: shared.rpc, limiter: createDayLimiter(3, () => now), now: () => now };
  for (let i = 0; i < 3; i++) assert.equal(await deleteAllowed(deps, "u1"), true);
  assert.equal(await deleteAllowed(deps, "u1"), false);
});
