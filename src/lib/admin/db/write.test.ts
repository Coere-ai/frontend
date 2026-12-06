import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it, test } from "node:test";

import { parseOpenApi } from "./openapi";
import { parseRowsQuery, selectList, shapeRow } from "./rows-query";
import type { RowKey } from "./types";
import { logReason, planDelete, planInsert, planUpdate, UNKNOWN_TABLE } from "./write-plan";
import { NOT_LOGGED, runDelete, runInsert, runUpdate, type WriteDeps } from "./write-run";

// The table browser's reads and writes, without a database: the plan that
// checks every write, and the runner with the database and the security
// log handed in, so each call it would make is recorded.

const schema = parseOpenApi(JSON.parse(readFileSync(join(import.meta.dirname, "fixtures", "openapi.json"), "utf8")));
const table = (name: string) => schema.tables.find((t) => t.name === name)!;
const ID = "0b6f7c1e-2a3b-4c5d-8e9f-0a1b2c3d4e5f";

describe("the write plan", () => {
  it("refuses unknown tables, odd names and views", () => {
    for (const name of ["nope", "auth.users", "storage.objects", "profiles; drop table x", "", 3, null]) {
      assert.deepEqual(planUpdate(schema, { table: name, key: { id: ID }, changes: { username: "maya" } }), { ok: false, error: UNKNOWN_TABLE }, String(name));
    }
    assert.equal(planUpdate(schema, { table: "plan_names", key: { id: "free" }, changes: { name: "x" } }).ok, false);
  });

  it("refuses unknown columns, hidden columns, emails and key changes", () => {
    const up = (changes: object) => planUpdate(schema, { table: "devices", key: { id: ID }, changes });
    assert.deepEqual(up({ nope: "x" }), { ok: false, error: "devices has no column nope." });
    assert.deepEqual(up({ "name = 1; --": "x" }), { ok: false, error: "devices has no column by that name." });
    assert.deepEqual(up({ token_hash: "x" }), { ok: false, error: "token_hash is hidden and is not changed here." });
    assert.deepEqual(up({ id: ID }), { ok: false, error: "The primary key is not changed here." });
    assert.deepEqual(up({}), { ok: false, error: "Nothing changed." });
    assert.deepEqual(planUpdate(schema, { table: "profiles", key: { id: ID }, changes: { email: "x@y.example" } }), { ok: false, error: "email is an email and is not changed here." });
  });

  it("names a row by its whole primary key and nothing else", () => {
    const up = (key: unknown) => planUpdate(schema, { table: "usage_daily", key, changes: { requests: "3" } });
    assert.equal(up({ user_id: ID }).ok, false);
    assert.equal(up({ user_id: ID, day: "2026-12-04", requests: "1" }).ok, false);
    assert.equal(up({ user_id: "not a uuid", day: "2026-12-04" }).ok, false);
    assert.equal(up({ user_id: { $gt: "" }, day: "2026-12-04" }).ok, false);
    assert.deepEqual(up({ user_id: ID.toUpperCase(), day: "2026-12-04" }), { ok: true, op: "update", table: "usage_daily", match: { user_id: ID, day: "2026-12-04" }, changes: { requests: "3" } });
  });

  it("checks values and required columns on insert", () => {
    assert.equal(planInsert(schema, { table: "site_settings", values: { key: "x" } }).ok, false);
    assert.deepEqual(planInsert(schema, { table: "site_settings", values: { key: "x.y", value: '{"on":true}' } }), { ok: true, op: "insert", table: "site_settings", values: { key: "x.y", value: { on: true } } });
    assert.deepEqual(planInsert(schema, { table: "profiles", values: { username: "x" } }), { ok: false, error: "Accounts are made by signing up." });
    assert.equal(planInsert(schema, { table: "devices", values: { name: "x" } }).ok, false);
  });

  it("deletes by key, never an account, at most 50 at once", () => {
    assert.deepEqual(planDelete(schema, { table: "profiles", keys: [{ id: ID }] }), { ok: false, error: "Delete an account from its page." });
    assert.equal(planDelete(schema, { table: "devices", keys: [] }).ok, false);
    assert.equal(planDelete(schema, { table: "devices", keys: Array.from({ length: 51 }, () => ({ id: ID })) }).ok, false);
    assert.deepEqual(planDelete(schema, { table: "devices", keys: [{ id: ID }, { id: ID }] }), { ok: true, op: "delete", table: "devices", matches: [{ id: ID }] });
    assert.equal(planDelete(schema, { table: "security_events", keys: [{ id: 1 }] }).ok, false);
  });

  it("logs the table, the key and the column names, never a value", () => {
    assert.equal(logReason("update", "devices", { id: ID }, ["name", "revoked_at"]), `Updated public.devices id = ${ID}: name, revoked_at`);
    assert.equal(logReason("delete", "usage_daily", { user_id: ID, day: "2026-12-04" }, []), `Deleted public.usage_daily user_id = ${ID}, day = 2026-12-04`);
    assert.ok(logReason("insert", "site_settings", null, Array.from({ length: 80 }, (_, i) => `column_${i}`)).length <= 200);
  });
});

/** A database and a log that record what they were asked, in order. */
function fakeDeps(o: { logs?: boolean; changed?: number } = {}) {
  const calls: string[] = [];
  const updates: Array<{ table: string; match: RowKey; changes: Record<string, unknown> }> = [];
  const deps: WriteDeps = {
    schema: async () => schema,
    log: async (kind, reason) => {
      calls.push(`log ${kind} ${reason}`);
      return o.logs ?? true;
    },
    update: async (table, match, changes) => {
      calls.push(`update ${table}`);
      updates.push({ table, match, changes });
      return o.changed ?? 1;
    },
    insert: async (table, _values, pk) => {
      calls.push(`insert ${table}`);
      return { [pk[0]!]: "x.y" };
    },
    remove: async (table, match) => {
      calls.push(`delete ${table} ${JSON.stringify(match)}`);
      return 1;
    },
  };
  return { deps, calls, updates };
}

describe("the write runner", () => {
  it("updates by primary key only, sending only the changed fields, after the log", async () => {
    const { deps, calls, updates } = fakeDeps();
    const r = await runUpdate(deps, { table: "devices", key: { id: ID }, changes: { name: "Work laptop" } });
    assert.deepEqual(r, { ok: true, notice: `Saved id = ${ID}.` });
    assert.deepEqual(updates, [{ table: "devices", match: { id: ID }, changes: { name: "Work laptop" } }]);
    assert.deepEqual(calls, [`log admin_row_updated Updated public.devices id = ${ID}: name`, "update devices"]);
    assert.ok(!calls[0]!.includes("Work laptop"));
  });

  it("writes nothing when the log does not take the row", async () => {
    const { deps, calls } = fakeDeps({ logs: false });
    assert.deepEqual(await runUpdate(deps, { table: "devices", key: { id: ID }, changes: { name: "x" } }), { ok: false, error: NOT_LOGGED });
    assert.deepEqual(await runInsert(deps, { table: "site_settings", values: { key: "x.y", value: "1" } }), { ok: false, error: NOT_LOGGED });
    assert.deepEqual(await runDelete(deps, { table: "devices", keys: [{ id: ID }] }), { ok: false, error: NOT_LOGGED });
    assert.ok(calls.every((c) => c.startsWith("log ")));
  });

  it("refuses before the log or the database for anything unknown", async () => {
    const { deps, calls } = fakeDeps();
    assert.equal((await runUpdate(deps, { table: "nope", key: { id: ID }, changes: { a: 1 } })).ok, false);
    assert.equal((await runUpdate(deps, { table: "devices", key: { id: ID }, changes: { token_hash: "x" } })).ok, false);
    assert.equal((await runDelete(deps, { table: "profiles", keys: [{ id: ID }] })).ok, false);
    assert.deepEqual(calls, []);
  });

  it("says when the row is gone", async () => {
    const { deps } = fakeDeps({ changed: 0 });
    assert.deepEqual(await runUpdate(deps, { table: "devices", key: { id: ID }, changes: { name: "x" } }), { ok: false, error: "That row is gone. Reload and try again." });
  });

  it("logs and deletes each row in turn", async () => {
    const { deps, calls } = fakeDeps();
    const other = "1b6f7c1e-2a3b-4c5d-8e9f-0a1b2c3d4e5f";
    assert.deepEqual(await runDelete(deps, { table: "devices", keys: [{ id: ID }, { id: other }] }), { ok: true, notice: "Deleted 2 rows." });
    assert.deepEqual(calls.map((c) => c.split(" ")[0]), ["log", "delete", "log", "delete"]);
  });

  it("inserts and names the new key", async () => {
    const { deps } = fakeDeps();
    assert.deepEqual(await runInsert(deps, { table: "site_settings", values: { key: "x.y", value: "1" } }), { ok: true, notice: "Added key = x.y." });
  });
});

test("reads never select hidden columns, and mask emails and cut long text", () => {
  assert.ok(!selectList(table("devices")).split(",").includes("token_hash"));
  assert.ok(selectList(table("devices")).split(",").includes("name"));
  const row = shapeRow(table("profiles"), { id: ID, email: "maya@fernhill.example", username: "maya_c", display_name: "x".repeat(2000), plan_id: "ultra" });
  assert.deepEqual(row.key, { id: ID });
  assert.deepEqual(row.cells.email, { $masked: "email", text: "ma••@fernhill.example" });
  assert.deepEqual((row.cells.display_name as { $cut: boolean; length: number }).length, 2000);
  assert.equal(shapeRow(table("profiles"), { id: ID, email: "maya@fernhill.example" }, { reveal: "email" }).cells.email, "maya@fernhill.example");
  // A hidden value the database handed back anyway is dropped, and a hidden key is never sent.
  const d = shapeRow(table("devices"), { id: ID, token_hash: "abc" });
  assert.equal("token_hash" in d.cells, false);
  assert.equal(shapeRow(table("rate_limits"), { bucket: "a", key: "b", window_start: "2026-12-04" }).key, null);
});

test("row queries refuse hidden columns and filters that do not fit", () => {
  const q = (t: string, s: string) => parseRowsQuery(table(t), new URLSearchParams(s));
  assert.deepEqual(q("devices", ""), { ok: true, query: { table: "devices", page: 0, sort: "created_at", desc: true, filter: null } });
  assert.equal(q("devices", "sort=token_hash").ok, false);
  assert.equal(q("devices", "col=token_hash&op=eq&val=abc").ok, false);
  assert.equal(q("devices", "col=name&op=contains&val=lap").ok, true);
  assert.equal(q("devices", "col=id&op=eq&val=nope").ok, false);
  assert.equal(q("devices", "col=id&op=contains&val=a").ok, false);
  assert.equal(q("devices", "page=-1").ok, false);
  assert.equal(q("user_settings", "col=settings&op=eq&val=1").ok, false);
  assert.equal(q("user_settings", "col=settings&op=null").ok, true);
  assert.deepEqual(q("usage_daily", ""), { ok: true, query: { table: "usage_daily", page: 0, sort: "user_id", desc: false, filter: null } });
});
