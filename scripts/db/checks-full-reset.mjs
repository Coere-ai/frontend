// Checks of migration 20261214000000_full_reset (docs/admin.md 5.3;
// docs/accounts.md 6.12, 8.12): an admin's Reset everything does what
// Reset memory does and deletes one account's thin v4 chats, memory and
// build rows, keeps its spend, usage, holds, batches, devices, frame
// sessions, plan, settings and security log, and every other account
// whole. It runs on a database without file 17 too, and covers file 17's
// tables once that file runs after it. A second reset within a minute is
// refused, the extension's word is kept only for the newest stamp, and
// neither API role can call either function or read the two columns.
// Runs on databases of its own.

import { as, check, equal, one, refused, rows } from "./harness.mjs";

const A = "00000000-0000-4000-8000-0000000018a1";
const B = "00000000-0000-4000-8000-0000000018b2";
const SHA = (c) => c.repeat(64);
const asServer = (db, fn) => as(db, "service_role", null, fn);
const reset = (db, who) => asServer(db, () => one(db, `reset ${who}`, "select public.reset_account_everything($1)", [who]));

async function person(db, id, username) {
  await db.query(`insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at) values ($1, $2, $3, now()) on conflict do nothing`, [
    id,
    `${username}@users.coere.ai`,
    JSON.stringify({ username }),
  ]);
  return (await db.query("insert into public.devices (user_id, name, token_hash, token_hint) values ($1, 'Chrome', $2, 'aaaa') returning id", [id, `hash_${username}`])).rows[0].id;
}

/** What Reset memory already covers, plus the money and the account, for each person. */
async function seedCore(db, who, device, n) {
  await db.query(
    `insert into public.memory_files (user_id, object_path, index_path, bytes, index_bytes, digest, memories, entities, links, chats, device_id)
     values ($1, $4, $5, 4096, 512, $2, 12, 6, 3, 4, $3)`,
    [who, String(n).repeat(64), device, `${who}/memory.coere`, `${who}/index.json`],
  );
  await db.query("select public.set_memory_totals($1)", [who]);
  await db.query(
    "insert into public.call_replay (user_id, device_id, call_key, body_sha256, state, sealed, expires_at) values ($1, $2, $3, $4, 'done', '\\x01', now() + interval '1 day')",
    [who, device, `f${String(n).padStart(42, "0")}`, SHA("c")],
  );
  await db.query("select public.record_usage($1, $2, 'message', 'claude-sonnet-5-5', 1000, 200, 0, 0, 250000, 200, 900, $3)", [who, device, `req_full_${n}`]);
  await db.query("insert into public.spend_holds (user_id, amount_micros, expected_micros, expires_at) values ($1, 300000, 90000, now() + interval '5 minutes')", [who]);
  await db.query("insert into public.ai_batches (id, user_id, request_count, reserved_micros) values ($1, $2, 3, 900000)", [`msgbatch_full_${n}`, who]);
  await db.query("insert into public.user_settings (user_id, settings) values ($1, '{\"coere.ais\": {\"v\": 1}}') on conflict (user_id) do nothing", [who]);
  await db.query("insert into public.security_events (user_id, kind, route, reason) values ($1, 'sign_in', '/signin', 'fake')", [who]);
  await db.query("update public.profiles set first_build_at = now() - interval '2 days', first_build_mark_micros = 0 where id = $1", [who]);
}

/** The thin v4 rows of one person (file 17): a run with a step, an event and a live row, a page write waiting for a step, a chat with a chunk, a project, a tombstone, a memory store, a lease, a keyed call and a frame session. */
async function seedThin(db, who, device, n) {
  const run = await one(db, "start", "select run_id from public.cloud_start_run($1, 'first', $2)", [who, `full-${n}-0123456789abcdef`]);
  await db.query("insert into public.build_steps (run_id, user_id, seq) values ($1, $2, 1)", [run, who]);
  await db.query("insert into public.build_events (run_id, user_id, job_kind, stage, class) values ($1, $2, 'extract', 'parse', 'max_tokens')", [run, who]);
  await db.query(`select public.cloud_live_put($1, $2, '[{"name":"memory.status"}]'::jsonb)`, [who, run]);
  await db.query(`select public.cloud_page_call_put($1, 'memory.setSettings', '{"showTrivia":true}'::jsonb)`, [who]);
  await db.query(`select public.cloud_sends_push($1, '{"platform":"claude","tokens":0}'::jsonb)`, [who]);
  await db.query("select public.cloud_receipt_put($1, $2, '{}'::jsonb, now() + interval '10 minutes')", [who, SHA(String(n + 7))]);
  const seq = await one(db, "bump", "select public.cloud_library_bump($1, 1, 100)", [who]);
  const chat = await one(
    db,
    "chat",
    `insert into public.chats (user_id, chat_key, key_sha, platform, site_id, adapter, captured_at, body_sha, body_path, seq)
     values ($1, $2, $3, 'claude', $4, 'claude-data@0.1', now(), $3, $5, $6) returning id`,
    [who, `claude:full-${n}`, SHA(String(n)), `full-${n}`, `${who}/${SHA(String(n))}.json.gz`, seq],
  );
  await db.query("insert into public.chat_chunks (chat_id, user_id, seq, msg_start, msg_end, text) values ($1, $2, 0, 0, 1, 'fake notes on the Fernhill rebrand')", [chat, who]);
  await db.query("insert into public.chat_projects (user_id, platform, project_id, name) values ($1, 'claude', 'p1', 'Fake project')", [who]);
  await db.query("insert into public.chat_tombstones (user_id, key_sha, seq) values ($1, $2, $3)", [who, SHA("e"), seq]);
  const fence = await one(db, "lease", "select public.cloud_take_lease($1, 'step-1', 600)", [who]);
  await db.query("select public.cloud_save_memory($1, $2, 0, $3, $4, 10)", [who, fence, `${who}/live/1.db`, SHA("d")]);
  await db.query("insert into public.cloud_call_replay (user_id, call_key, body_sha256, state, expires_at) values ($1, $2, $3, 'running', now() + interval '1 day')", [who, "k".repeat(43), SHA("b")]);
  await db.query("insert into public.app_sessions (session_sha, user_id, device_id, expires_at) values ($1, $2, $3, now() + interval '1 hour')", [SHA(String(n + 4)), who, device]);
  return Number(fence);
}

/** What the reset must keep, per person, as one comparable line. */
async function kept(db, who, thin) {
  const got = await rows(
    db,
    `kept rows of ${who}`,
    `select
       (select count(*)::int from public.usage_events where user_id = $1) as usage_events,
       (select coalesce(sum(cost_micros), 0)::bigint::text from public.usage_monthly where user_id = $1) as month_cost,
       (select coalesce(cost_micros, 0)::bigint::text from public.user_totals where user_id = $1) as lifetime_cost,
       (select count(*)::int from public.spend_holds where user_id = $1) as holds,
       (select count(*)::int from public.ai_batches where user_id = $1) as batches,
       (select count(*)::int from public.devices where user_id = $1 and revoked_at is null) as devices,
       (select settings::text from public.user_settings where user_id = $1) as settings,
       (select count(*)::int from public.security_events where user_id = $1 and kind = 'sign_in') as sign_ins,
       (select plan_id from public.profiles where id = $1) as plan,
       (select status from public.profiles where id = $1) as status
       ${thin ? ", (select count(*)::int from public.app_sessions where user_id = $1) as sessions" : ""}`,
    [who],
  );
  return JSON.stringify(got?.[0] ?? null);
}

/** Each thin v4 table's rows of one person. */
async function thinCounts(db, who) {
  const got = await rows(
    db,
    `thin rows of ${who}`,
    `select
       (select count(*)::int from public.memory_stores where user_id = $1) as memory_stores,
       (select count(*)::int from public.build_runs where user_id = $1) as build_runs,
       (select count(*)::int from public.build_steps where user_id = $1) as build_steps,
       (select count(*)::int from public.build_events where user_id = $1) as build_events,
       (select count(*)::int from public.chats where user_id = $1) as chats,
       (select count(*)::int from public.chat_chunks where user_id = $1) as chat_chunks,
       (select count(*)::int from public.chat_projects where user_id = $1) as chat_projects,
       (select count(*)::int from public.chat_tombstones where user_id = $1) as chat_tombstones,
       (select count(*)::int from public.cloud_call_replay where user_id = $1) as cloud_call_replay,
       (select count(*)::int from public.build_live_events where user_id = $1) as build_live_events,
       (select count(*)::int from public.memory_page_calls where user_id = $1) as memory_page_calls,
       (select count(*)::int from public.cloud_context_sends where user_id = $1) as cloud_context_sends,
       (select count(*)::int from public.cloud_context_receipts where user_id = $1) as cloud_context_receipts`,
    [who],
  );
  return got?.[0] ?? null;
}

const NONE = { memory_stores: 0, build_runs: 0, build_steps: 0, build_events: 0, chats: 0, chat_chunks: 0, chat_projects: 0, chat_tombstones: 0, cloud_call_replay: 0, build_live_events: 0, memory_page_calls: 0, cloud_context_sends: 0, cloud_context_receipts: 0 };
const ONE = { memory_stores: 1, build_runs: 1, build_steps: 1, build_events: 1, chats: 1, chat_chunks: 1, chat_projects: 1, chat_tombstones: 1, cloud_call_replay: 1, build_live_events: 1, memory_page_calls: 1, cloud_context_sends: 1, cloud_context_receipts: 1 };

async function checkShape(db) {
  equal(
    "the full reset columns exist",
    await one(db, "columns", "select count(*)::int from information_schema.columns where table_schema = 'public' and table_name = 'profiles' and column_name in ('full_reset_at', 'full_reset_applied_at')"),
    2,
  );
  equal("the full reset kind is listed and not suspicious", await one(db, "kind", "select count(*)::int from public.security_event_kinds where kind = 'admin_reset_everything' and not suspicious"), 1);
  for (const fn of ["reset_account_everything(uuid)", "full_reset_applied(uuid, timestamptz)"]) {
    equal(`${fn} is for the server`, await one(db, `srv ${fn}`, "select has_function_privilege('service_role', $1, 'execute')", [`public.${fn}`]), true);
  }
  for (const role of ["anon", "authenticated"]) {
    await as(db, role, role === "authenticated" ? A : null, async () => {
      await refused(db, `${role} cannot reset everything`, "select public.reset_account_everything($1)", /permission denied/, [A]);
      await refused(db, `${role} cannot mark a full reset applied`, "select public.full_reset_applied($1, now())", /permission denied/, [A]);
    });
  }
  await as(db, "authenticated", A, async () => {
    await refused(db, "a person cannot read their full reset stamp", "select full_reset_at from public.profiles where id = $1", /permission denied/, [A]);
    await refused(db, "or when it was applied", "select full_reset_applied_at from public.profiles where id = $1", /permission denied/, [A]);
  });
}

/** The core of Reset memory, on A after its reset, with B untouched. */
async function checkMemoryPart(db) {
  equal("A's memory row is gone", await one(db, "A file", "select count(*)::int from public.memory_files where user_id = $1", [A]), 0);
  equal("A's keyed call answers are gone", await one(db, "A replay", "select count(*)::int from public.call_replay where user_id = $1", [A]), 0);
  equal("A's memory totals are zero", await one(db, "A totals", "select memories + chats from public.user_totals where user_id = $1", [A]), 0);
  equal("A's free first build is open again", await one(db, "A first", "select first_build_at is null from public.profiles where id = $1", [A]), true);
  equal("A has a full reset stamp that waits", await one(db, "A stamp", "select full_reset_at is not null and full_reset_applied_at is null from public.profiles where id = $1", [A]), true);
  equal("A's memory reset stamp is left alone", await one(db, "A memory stamp", "select memory_reset_at is null from public.profiles where id = $1", [A]), true);
  equal("B keeps its memory row", await one(db, "B file", "select count(*)::int from public.memory_files where user_id = $1", [B]), 1);
  equal("B keeps its keyed call answers", await one(db, "B replay", "select count(*)::int from public.call_replay where user_id = $1", [B]), 1);
  equal("B keeps its finished first build", await one(db, "B first", "select first_build_at is not null from public.profiles where id = $1", [B]), true);
  equal("B has no full reset stamp", await one(db, "B stamp", "select full_reset_at is null from public.profiles where id = $1", [B]), true);
}

async function checkAck(db) {
  equal("a second reset within a minute is refused", await reset(db, A), "too_soon");
  equal("an unknown account is not found", await reset(db, "00000000-0000-4000-8000-0000000000ff"), "not_found");
  const stamp = await one(db, "A stamp", "select full_reset_at::text from public.profiles where id = $1", [A]);
  equal("an older stamp is not recorded", await asServer(db, () => one(db, "old ack", "select public.full_reset_applied($1, $2::timestamptz - interval '1 hour')", [A, stamp])), false);
  equal("another account's ack records nothing", await asServer(db, () => one(db, "B ack", "select public.full_reset_applied($1, $2::timestamptz)", [B, stamp])), false);
  equal("a memory reset ack does not apply a full reset", await asServer(db, () => one(db, "memory ack", "select public.memory_reset_applied($1, $2::timestamptz)", [A, stamp])), false);
  equal("so it still waits", await one(db, "A waits", "select full_reset_applied_at is null from public.profiles where id = $1", [A]), true);
  equal(
    "the stamp to the millisecond is recorded",
    await asServer(db, () => one(db, "ack", "select public.full_reset_applied($1, date_trunc('milliseconds', $2::timestamptz))", [A, stamp])),
    true,
  );
  equal("the reset is applied", await one(db, "A applied", "select full_reset_applied_at is not null from public.profiles where id = $1", [A]), true);
  await db.query("update public.profiles set full_reset_at = now() - interval '2 minutes' where id = $1", [A]);
  equal("a reset a minute later goes", await reset(db, A), "ok");
  equal("and waits for the extension again", await one(db, "A waits again", "select full_reset_applied_at is null from public.profiles where id = $1", [A]), true);
}

/** Every migration, file 17 included: the thin rows go too. */
async function checkWithThin(bootDatabase, sql, full) {
  const db = await bootDatabase();
  for (const file of sql.slice(0, full + 1)) await db.exec(file);
  const deviceA = await person(db, A, "maya_collins");
  const deviceB = await person(db, B, "fernhill_ops");
  await seedCore(db, A, deviceA, 1);
  await seedCore(db, B, deviceB, 2);
  const fenceA = await seedThin(db, A, deviceA, 1);
  await seedThin(db, B, deviceB, 2);
  const keptA = await kept(db, A, true);
  const keptB = await kept(db, B, true);
  equal("A starts with a row in each thin table", await thinCounts(db, A), ONE);
  const seqA = Number(await one(db, "A seq", "select seq from public.chat_libraries where user_id = $1", [A]));

  equal("the reset answers ok", await reset(db, A), "ok");
  await checkMemoryPart(db);
  equal("A's thin chats, memory and builds are gone", await thinCounts(db, A), NONE);
  equal(
    "A's library counter is kept at zero and moved on",
    (await rows(db, "A library", "select chats, bytes::int as bytes, seq::int > $2 as moved from public.chat_libraries where user_id = $1", [A, seqA]))?.[0],
    { chats: 0, bytes: 0, moved: true },
  );
  equal("A's lease ended with a new fence", (await rows(db, "A lease", "select fence::int as fence, until <= now() as ended from public.account_leases where user_id = $1", [A]))?.[0], { fence: fenceA + 1, ended: true });
  equal("so the old step saves nothing", await one(db, "old save", "select public.cloud_save_memory($1, $2, 0, 'x/live/2.db', $3, 10)", [A, fenceA, SHA("9")]), null);
  equal("a new build can take the lease", Number(await one(db, "new lease", "select public.cloud_take_lease($1, 'step-2', 60)", [A])), fenceA + 2);
  equal("A keeps its spend, usage, holds, batches, devices, frame sessions, settings, security log, plan and status", await kept(db, A, true), keptA);
  equal("B is untouched", await kept(db, B, true), keptB);
  equal("B keeps every thin row", await thinCounts(db, B), ONE);
  equal("B's library counter is untouched", await one(db, "B library", "select chats from public.chat_libraries where user_id = $1", [B]), 1);
  equal("B's lease is untouched", await one(db, "B lease", "select until > now() from public.account_leases where user_id = $1", [B]), true);
  // A chat deleted before the reset can be saved again: its tombstone went.
  equal("A's tombstones are gone, so its chats can be saved again", await one(db, "A tombstones", "select count(*)::int from public.chat_tombstones where user_id = $1", [A]), 0);
  await checkAck(db);
  await checkShape(db);

  // A rerun keeps the stamps and the kind.
  await db.exec(sql[full]);
  equal("a rerun keeps the stamp", await one(db, "kept stamp", "select full_reset_at is not null from public.profiles where id = $1", [A]), true);
  equal("a rerun keeps one kind", await one(db, "kinds", "select count(*)::int from public.security_event_kinds where kind = 'admin_reset_everything'"), 1);
  await db.close();
}

/** Files 1 to 16 and this one, without file 17: the reset works, then covers file 17's tables once it runs. */
async function checkWithoutThin(bootDatabase, sql, thinIndex, full) {
  const db = await bootDatabase();
  for (const file of sql.slice(0, thinIndex)) await db.exec(file);
  await db.exec(sql[full]);
  check("the file runs without file 17", true);
  await db.exec(sql[full]);
  check("and runs again", true);
  const deviceA = await person(db, A, "maya_collins");
  const deviceB = await person(db, B, "fernhill_ops");
  await seedCore(db, A, deviceA, 1);
  await seedCore(db, B, deviceB, 2);
  const keptA = await kept(db, A, false);
  const keptB = await kept(db, B, false);
  equal("without file 17 the reset answers ok", await reset(db, A), "ok");
  await checkMemoryPart(db);
  equal("and keeps A's money, devices, settings and log", await kept(db, A, false), keptA);
  equal("and B whole", await kept(db, B, false), keptB);

  // File 17 runs later: the same function now reaches its tables.
  await db.exec(sql[thinIndex]);
  await seedThin(db, A, deviceA, 1);
  await seedThin(db, B, deviceB, 2);
  await db.query("update public.profiles set full_reset_at = now() - interval '2 minutes' where id = $1", [A]);
  equal("after file 17 runs the reset answers ok", await reset(db, A), "ok");
  equal("and takes A's thin rows", await thinCounts(db, A), NONE);
  equal("and leaves B's", await thinCounts(db, B), ONE);
  await db.close();
}

/** `thinIndex` and `full` are the places of file 17 and of this file in `sql`. */
export async function checkFullReset(bootDatabase, sql, thinIndex, full) {
  await checkWithThin(bootDatabase, sql, full);
  await checkWithoutThin(bootDatabase, sql, thinIndex, full);
}
