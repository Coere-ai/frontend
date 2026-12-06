// Checks of migration 20261212000000_dev_round, section E (docs/admin.md,
// Dev): the two tables with their checks, Row Level Security and no
// policy, a batch grouped by fingerprint, a resolved group that comes back,
// resolve and reopen, the flood guard, an account that no longer exists
// stored as anonymous, the Dev page's reader, the 30 day upkeep, that only
// the server may run the functions, and that a rerun over real rows keeps
// them. Runs on a database of its own, after every migration.

import { checkSameFingerprint, schemaFingerprint } from "./checks-limits.mjs";
import { as, check, equal, one, refused } from "./harness.mjs";

const asServer = (db, fn) => as(db, "service_role", null, fn);
const srvOne = (db, name, sql, params = []) => asServer(db, () => one(db, name, sql, params));

const TABLES = ["dev_error_groups", "dev_error_events"];
const FUNCTIONS = ["dev_error_record(jsonb)", "dev_error_set_status(text, text)", "admin_dev_errors(integer, integer)", "dev_errors_upkeep()"];
const U1 = "00000000-0000-4000-8000-0000000000e1";
const GONE = "00000000-0000-4000-8000-0000000000e9";
const FP1 = "0123456789abcdef";
const FP2 = "fedcba9876543210";

const row = (o = {}) => ({
  fingerprint: FP1,
  kind: "error",
  message: "TypeError: Cannot read properties of undefined (reading 'name')",
  top_frame: "renderRow@chunks/<h>.js",
  stack: "TypeError: x\n    at renderRow (https://www.coere.ai/_next/static/chunks/a.js:1:20)",
  source: "site",
  page: "/pricing",
  browser: "Chrome",
  os: "macOS",
  app_version: "a1b2c3d",
  user_id: null,
  repeats: 1,
  ...o,
});

const record = (db, rows) => srvOne(db, "record", "select public.dev_error_record($1::jsonb)", [JSON.stringify(rows)]);
const setStatus = (db, fp, status) => srvOne(db, `status ${status}`, "select public.dev_error_set_status($1, $2)", [fp, status]);
const group = async (db, fp) => (await db.query("select status, came_back_at is not null as came_back, resolved_at is not null as resolved from public.dev_error_groups where fingerprint = $1", [fp])).rows[0];

async function boot(bootDatabase, sql) {
  const db = await bootDatabase();
  for (const file of sql) await db.exec(file);
  await db.query(`insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at) values ($1, 'maya@fernhill.example', '{"username":"maya_collins"}', now()) on conflict do nothing`, [U1]);
  return db;
}

async function checkShape(db) {
  for (const table of TABLES) {
    const t = (await db.query(
      `select c.relrowsecurity as rls, (select count(*)::int from pg_policies p where p.schemaname = 'public' and p.tablename = c.relname) as policies
         from pg_class c where c.relnamespace = 'public'::regnamespace and c.relname = $1`, [table])).rows[0];
    check(`${table} has Row Level Security on and no policy`, t?.rls === true && t?.policies === 0, JSON.stringify(t));
  }
  for (const role of ["anon", "authenticated"]) {
    await as(db, role, role === "authenticated" ? U1 : null, async () => {
      for (const table of TABLES) await refused(db, `${role} cannot read ${table}`, `select * from public.${table}`, /permission denied/);
      for (const fn of FUNCTIONS) {
        const call = fn.replace(/\(.*\)$/, "") + "(" + (fn.includes("jsonb") ? "'[]'::jsonb" : fn.includes("text, text") ? "'x', 'open'" : fn.includes("integer") ? "1, 1" : "") + ")";
        await refused(db, `${role} cannot run ${fn}`, `select public.${call}`, /permission denied/);
      }
    });
  }
  await db.exec("begin");
  await refused(db, "a fingerprint must be 16 hex characters", `insert into public.dev_error_groups (fingerprint, kind, message) values ('nothex', 'error', 'x')`, /dev_error_groups_fingerprint_sane/);
  await db.exec("rollback");
  await db.exec("begin");
  await refused(db, "an unknown kind is refused", `insert into public.dev_error_groups (fingerprint, kind, message) values ('${FP2}', 'info', 'x')`, /dev_error_groups_kind_known/);
  await db.exec("rollback");
  await db.exec("begin");
  await refused(db, "a long message is refused", `insert into public.dev_error_groups (fingerprint, kind, message) values ('${FP2}', 'error', repeat('x', 301))`, /dev_error_groups_message_short/);
  await db.exec("rollback");
}

async function checkRecord(db) {
  equal("a batch of three is taken", await record(db, [row(), row({ user_id: U1, page: "/account" }), row({ fingerprint: FP2, kind: "warning", message: "Warning: Each child in a list should have a unique key", top_frame: "", repeats: 3 })]), 3);
  equal("two groups, one a fingerprint", await one(db, "groups", "select count(*)::int from public.dev_error_groups"), 2);
  equal("three events", await one(db, "events", "select count(*)::int from public.dev_error_events"), 3);
  equal("an empty top frame is stored as none", await one(db, "frame", "select top_frame from public.dev_error_groups where fingerprint = $1", [FP2]), null);
  equal("an account that no longer exists is stored as anonymous", await record(db, [row({ user_id: GONE })]), 1);
  equal("its user is none", await one(db, "gone", "select count(*)::int from public.dev_error_events where user_id is null and fingerprint = $1", [FP1]), 2);
  equal("a server row is taken, its page the route", await record(db, [row({ source: "server", page: "/api/v1/cloud/app/call", browser: null, os: null })]), 1);
  await db.query("delete from public.dev_error_events where source = 'server'");
  equal("anything but an array is nothing", await record(db, { fingerprint: FP1 }), 0);

  // Resolve, then the same fingerprint again: it opens and says it came back.
  equal("resolve answers true", await setStatus(db, FP1, "resolved"), true);
  equal("resolved", await group(db, FP1), { status: "resolved", came_back: false, resolved: true });
  await record(db, [row()]);
  equal("a new event opens it and marks it as come back", await group(db, FP1), { status: "open", came_back: true, resolved: false });
  equal("reopen by hand clears came back", [await setStatus(db, FP1, "resolved"), await setStatus(db, FP1, "open"), await group(db, FP1)], [true, true, { status: "open", came_back: false, resolved: false }]);
  equal("an unknown group answers false", await setStatus(db, "aaaaaaaaaaaaaaaa", "resolved"), false);
  await asServer(db, () => refused(db, "an unknown status is refused", "select public.dev_error_set_status($1, 'gone')", /unknown status/, [FP1]));

  // The flood guard: past 200 events an hour, the newest event's repeats take the rest.
  await db.query(`insert into public.dev_error_events (fingerprint, kind, message, source, page)
                  select $1, 'error', 'x', 'site', '/pricing' from generate_series(1, 200)`, [FP1]);
  const before = await one(db, "count", "select count(*)::int from public.dev_error_events where fingerprint = $1", [FP1]);
  await record(db, [row({ repeats: 5 })]);
  equal("past the guard no row is added", await one(db, "count after", "select count(*)::int from public.dev_error_events where fingerprint = $1", [FP1]), before);
  equal("the repeats are folded into the newest event", await one(db, "sum", "select sum(repeats)::int from public.dev_error_events where fingerprint = $1", [FP1]), before + 5);
  await db.query("delete from public.dev_error_events where message = 'x'");
}

async function checkReader(db) {
  const page = await srvOne(db, "reader", "select public.admin_dev_errors(200, 500)");
  equal("today counts errors and warnings with repeats", [page?.today?.errors, page?.today?.warnings], [4, 3]);
  equal("today counts signed in and anonymous events", [page?.today?.signed_in, page?.today?.anonymous], [1, 6]);
  equal("both groups are open", [page?.open_groups, page?.resolved_groups], [2, 0]);
  const g = page?.groups?.find((x) => x.fingerprint === FP1);
  equal("a group carries its count, users and anonymous events", [g?.count, g?.users, g?.anonymous], [4, 1, 3]);
  equal("its accounts are named by username", g?.accounts?.map((a) => [a.id, a.username, a.n]), [[U1, "maya_collins", 1]]);
  equal("its sources are counted by page", g?.sources?.map((s) => `${s.source}:${s.page}:${s.n}`), ["site:/pricing:3", "site:/account:1"]);
  equal("its newest events come with it", g?.recent?.length, 4);
  equal("the event list holds every event, newest first", page?.events?.length, 5);
  equal("an event carries its group's status", page?.events?.[0]?.status, "open");
}

async function checkUpkeep(db) {
  await db.query("update public.dev_error_events set at = now() - interval '31 days' where fingerprint = $1", [FP2]);
  await db.query("update public.dev_error_groups set last_seen = now() - interval '31 days' where fingerprint = $1", [FP2]);
  equal("the upkeep deletes the old event and its empty group", await srvOne(db, "upkeep", "select public.dev_errors_upkeep()"), 2);
  equal("the newer group stays", await one(db, "kept", "select count(*)::int from public.dev_error_groups"), 1);
  equal("a second run deletes nothing", await srvOne(db, "upkeep again", "select public.dev_errors_upkeep()"), 0);
  await db.query("delete from auth.users where id = $1", [U1]);
  equal("deleting an account keeps its events, anonymous", await one(db, "after delete", "select count(*)::int from public.dev_error_events where user_id is not null"), 0);
}

export async function checkDevErrors(bootDatabase, sql) {
  const db = await boot(bootDatabase, sql);
  await checkShape(db);
  await checkRecord(db);
  await checkReader(db);

  // A rerun over real rows keeps them and changes nothing.
  const before = await schemaFingerprint(db);
  const counts = async () => (await db.query(`select ${TABLES.map((t) => `(select count(*)::int from public.${t}) as ${t}`).join(", ")}`)).rows[0];
  const had = await counts();
  for (const file of sql) await db.exec(file);
  checkSameFingerprint("section E: a rerun over real rows changes nothing", before, await schemaFingerprint(db));
  equal("section E: a rerun keeps every row", await counts(), had);

  await checkUpkeep(db);
  await db.close();
}
