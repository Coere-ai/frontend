// Checks of migration 20261213000000_thin_v4 (coere-v2
// docs/design/v4-thin.md 8.2, 9, 10, 3.3): every new table has Row Level
// Security, a person reads only their own rows and writes none, the server
// functions run for service_role only, the lease fences a step, the memory
// compare and swap moves one version at a time, a run starts once, a ticket
// trades once and a revoked device ends its sessions, the tick says what it
// would do and the upkeep forgets old rows. Runs on a database of its own,
// after every migration. PGlite has neither pgvector nor pg_cron, so those
// parts are checked to be skipped cleanly; the live project has both.

import { as, check, equal, one, refused, rows } from "./harness.mjs";

const A = "00000000-0000-4000-8000-0000000017a1";
const B = "00000000-0000-4000-8000-0000000017b2";
const SHA = (c) => c.repeat(64);

const TABLES = ["memory_stores", "account_leases", "build_runs", "build_steps", "build_events", "chat_libraries", "chats", "chat_chunks", "chat_projects", "chat_tombstones", "app_tickets", "app_sessions", "cloud_call_replay"];
const READABLE = ["memory_stores", "build_runs", "build_steps", "build_events", "chat_libraries", "chats", "chat_chunks", "chat_projects", "chat_tombstones"];
const FUNCTIONS = [
  "cloud_service_account(uuid)", "cloud_take_lease(uuid, text, integer)", "cloud_renew_lease(uuid, bigint, integer)", "cloud_release_lease(uuid, bigint)",
  "cloud_save_memory(uuid, bigint, bigint, text, text, bigint)", "cloud_start_run(uuid, text, text)", "cloud_library_bump(uuid, integer, bigint)",
  "cloud_issue_ticket(uuid, text)", "cloud_redeem_ticket(text, text)", "cloud_app_session(text)", "cloud_due_runs(integer)", "cloud_tick_post()", "cloud_upkeep()",
  "cloud_call_replay_begin(uuid, text, text)", "cloud_call_replay_done(uuid, text, bytea)", "cloud_call_replay_drop(uuid, text)",
];

async function person(db, id, username) {
  await db.query(`insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at) values ($1, $2, $3, now()) on conflict do nothing`, [
    id,
    `${username}@users.coere.ai`,
    JSON.stringify({ username }),
  ]);
  return (await db.query("insert into public.devices (user_id, name, token_hash, token_hint) values ($1, 'Chrome', $2, 'aaaa') returning id", [id, `hash_${username}`])).rows[0].id;
}

async function seedRows(db, user, n) {
  const run = await one(db, "start", "select run_id from public.cloud_start_run($1, 'first', $2)", [user, `key-${n}-0123456789abcdef`]);
  await db.query("insert into public.build_steps (run_id, user_id, seq) values ($1, $2, 1)", [run, user]);
  await db.query("insert into public.build_events (run_id, user_id, job_kind, stage, class) values ($1, $2, 'extract', 'parse', 'max_tokens')", [run, user]);
  const seq = await one(db, "bump", "select public.cloud_library_bump($1, 1, 100)", [user]);
  const chat = await one(
    db,
    "chat",
    `insert into public.chats (user_id, chat_key, key_sha, platform, site_id, adapter, captured_at, body_sha, body_path, seq)
     values ($1, $2, $3, 'claude', $4, 'claude-data@0.1', now(), $3, $5, $6) returning id`,
    [user, `claude:chat-${n}`, SHA(String(n)), `chat-${n}`, `${user}/${SHA(String(n))}.json.gz`, seq],
  );
  await db.query("insert into public.chat_chunks (chat_id, user_id, seq, msg_start, msg_end, text) values ($1, $2, 0, 0, 1, 'fake tomatoes by the fence')", [chat, user]);
  await db.query("insert into public.chat_projects (user_id, platform, project_id, name) values ($1, 'claude', 'p1', 'Fake project')", [user]);
  await db.query("insert into public.chat_tombstones (user_id, key_sha, seq) values ($1, $2, $3)", [user, SHA("e"), seq]);
  return run;
}

async function checkShape(db) {
  for (const table of TABLES) {
    equal(`${table} has Row Level Security on`, await one(db, `rls ${table}`, "select relrowsecurity from pg_class where oid = $1::regclass", [`public.${table}`]), true);
    equal(`anon has no privilege on ${table}`, await one(db, `anon ${table}`, "select has_table_privilege('anon', $1, 'select,insert,update,delete')", [`public.${table}`]), false);
    equal(`a person writes nothing in ${table}`, await one(db, `auth ${table}`, "select has_table_privilege('authenticated', $1, 'insert,update,delete')", [`public.${table}`]), false);
    equal(`a person reads ${table} only where meant`, await one(db, `read ${table}`, "select has_table_privilege('authenticated', $1, 'select')", [`public.${table}`]), READABLE.includes(table));
  }
  for (const fn of FUNCTIONS) {
    equal(`${fn} is not for a person`, await one(db, `fn ${fn}`, "select has_function_privilege('authenticated', $1, 'execute')", [`public.${fn}`]), false);
    equal(`${fn} is not for anon`, await one(db, `fn anon ${fn}`, "select has_function_privilege('anon', $1, 'execute')", [`public.${fn}`]), false);
    equal(`${fn} is for the server`, await one(db, `fn srv ${fn}`, "select has_function_privilege('service_role', $1, 'execute')", [`public.${fn}`]), true);
  }
  equal("the chats bucket is private and 32 MiB", (await rows(db, "bucket", "select public, file_size_limit::int as size from storage.buckets where id = 'chats'"))?.[0], { public: false, size: 33554432 });
  equal("the memory bucket takes the SQLite file once", await one(db, "mime", "select array_to_string(allowed_mime_types, ',') from storage.buckets where id = 'memory'"), "application/vnd.coere.memory+zip,application/json,application/vnd.sqlite3");
  equal("every plan keeps 1 GiB of chats to start", await one(db, "chat limit", "select array_agg(distinct chat_storage_limit_bytes)::text from public.plans"), "{1073741824}");
  equal("no vector column without pgvector", await one(db, "vector", "select count(*)::int from information_schema.columns where table_name = 'chat_chunks' and column_name = 'embedding'"), 0);
  equal("no cron schema without pg_cron", await one(db, "cron", "select to_regnamespace('cron') is null"), true);
}

async function checkOwnRows(db, runA) {
  await as(db, "authenticated", A, async () => {
    for (const table of READABLE) equal(`a person sees only their own ${table}`, await one(db, `own ${table}`, `select count(*)::int from public.${table} where user_id <> $1`, [A]), 0);
    equal("their own chats show", await one(db, "own chats", "select count(*)::int from public.chats"), 1);
    equal("their chunks search by text", await one(db, "tsv", "select count(*)::int from public.chat_chunks where tsv @@ to_tsquery('simple', 'tomatoes')"), 1);
    await refused(db, "a person cannot add a chat", "insert into public.chat_tombstones (user_id, key_sha, seq) values ($1, $2, 1)", /permission denied/, [A, SHA("f")]);
    await refused(db, "a person cannot change a run", "update public.build_runs set state = 'done' where id = $1", /permission denied/, [runA]);
    await refused(db, "a person cannot read a lease", "select * from public.account_leases", /permission denied/);
    await refused(db, "a person cannot read sessions", "select * from public.app_sessions", /permission denied/);
    await refused(db, "a person cannot take a lease", "select public.cloud_take_lease($1, 'x', 60)", /permission denied/, [A]);
  });
}

async function checkLeaseAndSave(db) {
  const f1 = await one(db, "take", "select public.cloud_take_lease($1, 'step-1', 60)", [A]);
  equal("the first take gets fence 1", Number(f1), 1);
  equal("a second take while it runs gets nothing", await one(db, "take2", "select public.cloud_take_lease($1, 'step-2', 60)", [A]), null);
  equal("the first save makes version 1", Number(await one(db, "save1", "select public.cloud_save_memory($1, 1, 0, 'p/1.db', $2, 10)", [A, SHA("1")])), 1);
  equal("a save from a stale version does nothing", await one(db, "save stale", "select public.cloud_save_memory($1, 1, 0, 'p/x.db', $2, 10)", [A, SHA("2")]), null);
  equal("the next save moves to version 2", Number(await one(db, "save2", "select public.cloud_save_memory($1, 1, 1, 'p/2.db', $2, 20)", [A, SHA("3")])), 2);
  equal("renew holds for the fence", await one(db, "renew", "select public.cloud_renew_lease($1, 1, 60)", [A]), true);
  // The lease runs out: a new step takes it with a new fence, and the old step can no longer save.
  await db.query("update public.account_leases set until = now() - interval '1 second' where user_id = $1", [A]);
  equal("an expired lease goes to the next step with fence 2", Number(await one(db, "take3", "select public.cloud_take_lease($1, 'step-2', 60)", [A])), 2);
  equal("the old fence saves nothing", await one(db, "old fence", "select public.cloud_save_memory($1, 1, 2, 'p/3.db', $2, 30)", [A, SHA("4")]), null);
  equal("so the version stayed", Number(await one(db, "version", "select version from public.memory_stores where user_id = $1", [A])), 2);
  equal("the old fence cannot release", await one(db, "release old", "select public.cloud_release_lease($1, 1)", [A]), false);
  equal("the holder releases", await one(db, "release", "select public.cloud_release_lease($1, 2)", [A]), true);
  await refused(db, "a lease longer than 15 minutes is refused", "select public.cloud_take_lease($1, 'x', 901)", /1 to 900/, [A]);
}

async function checkRuns(db, runA) {
  const again = (await rows(db, "again", "select run_id, created from public.cloud_start_run($1, 'first', 'key-1-0123456789abcdef')", [A]))?.[0];
  equal("a second start with the key answers the same run", again, { run_id: runA, created: false });
  const other = (await rows(db, "other key", "select run_id, created from public.cloud_start_run($1, 'update', 'another-key-0123456789')", [A]))?.[0];
  equal("a start while a run is active answers that run", other, { run_id: runA, created: false });
  await refused(db, "the database holds one active run per account", "insert into public.build_runs (user_id, kind, idempotency_key) values ($1, 'update', 'direct-key-0123456789')", /duplicate key/, [A]);
  equal("the run is due a step", await one(db, "due", "select count(*)::int from public.cloud_due_runs(10) where run_id = $1", [runA]), 1);
  await db.query("select public.cloud_take_lease($1, 'step-3', 60)", [A]);
  equal("not while its account is leased", await one(db, "due leased", "select count(*)::int from public.cloud_due_runs(10) where run_id = $1", [runA]), 0);
  await db.query("update public.build_runs set state = 'done', ended_at = now() where id = $1", [runA]);
  const next = (await rows(db, "next", "select created from public.cloud_start_run($1, 'update', 'next-key-0123456789ab')", [A]))?.[0];
  equal("after it ends a new run starts", next, { created: true });
  equal("the tick has no address on this database", await one(db, "tick", "select public.cloud_tick_post()"), "not_configured");
  await db.query("update public.build_runs set state = 'stopped' where user_id in ($1, $2)", [A, B]);
  equal("with nothing active the tick stays idle", await one(db, "idle", "select public.cloud_tick_post()"), "idle");
}

async function checkTickets(db, deviceA) {
  const expires = await one(db, "issue", "select public.cloud_issue_ticket($1, $2) > now()", [deviceA, SHA("a")]);
  equal("a live device gets a ticket", expires, true);
  const got = (await rows(db, "redeem", "select user_id from public.cloud_redeem_ticket($1, $2)", [SHA("a"), SHA("b")]))?.[0];
  equal("the ticket trades for a session of its account", got, { user_id: A });
  equal("a ticket trades once", await one(db, "redeem twice", "select count(*)::int from public.cloud_redeem_ticket($1, $2)", [SHA("a"), SHA("c")]), 0);
  equal("the session answers", await one(db, "session", "select user_id from public.cloud_app_session($1)", [SHA("b")]), A);
  await db.query("select public.cloud_issue_ticket($1, $2)", [deviceA, SHA("d")]);
  await db.query("update public.app_tickets set expires_at = now() - interval '1 second' where ticket_sha = $1", [SHA("d")]);
  equal("an expired ticket trades for nothing", await one(db, "expired", "select count(*)::int from public.cloud_redeem_ticket($1, $2)", [SHA("d"), SHA("e")]), 0);
  await db.query("update public.devices set revoked_at = now(), revoked_reason = 'user' where id = $1", [deviceA]);
  equal("revoking the device ends its session", await one(db, "revoked", "select count(*)::int from public.cloud_app_session($1)", [SHA("b")]), 0);
  equal("and gives it no new ticket", await one(db, "revoked issue", "select public.cloud_issue_ticket($1, $2)", [deviceA, SHA("9")]), null);
}

async function checkUpkeepAndDelete(db) {
  await db.query("update public.build_events set at = now() - interval '31 days' where user_id = $1", [B]);
  await db.query("update public.app_sessions set expires_at = now() - interval '2 days'");
  const swept = (await rows(db, "upkeep", "select events, tickets, sessions from public.cloud_upkeep()"))?.[0];
  check("the upkeep forgets old events and sessions", swept?.events === 1 && swept?.sessions === 1, JSON.stringify(swept));
  equal("the service account reads as device_auth does, with no device", (await rows(db, "service", "select device_id, user_id, status, plan_id from public.cloud_service_account($1)", [B]))?.[0], {
    device_id: null,
    user_id: B,
    status: "active",
    plan_id: "free",
  });
  await db.query("delete from auth.users where id = $1", [B]);
  for (const table of TABLES) equal(`deleting the account empties its ${table}`, await one(db, `gone ${table}`, `select count(*)::int from public.${table} where user_id = $1`, [B]), 0);
}

export async function checkThinV4(bootDatabase, sql) {
  const db = await bootDatabase();
  for (const file of sql) await db.exec(file);
  const deviceA = await person(db, A, "fake_cloud_a");
  await person(db, B, "fake_cloud_b");
  const runA = await seedRows(db, A, 1);
  await seedRows(db, B, 2);

  await checkShape(db);
  await checkOwnRows(db, runA);
  await checkLeaseAndSave(db);
  await checkRuns(db, runA);
  await checkTickets(db, deviceA);
  await checkUpkeepAndDelete(db);

  // A rerun over real rows keeps them and their policies.
  await db.exec(sql.at(-1));
  equal("a rerun keeps the chats", await one(db, "kept", "select count(*)::int from public.chats where user_id = $1", [A]), 1);
  equal("a rerun keeps one memory type", await one(db, "mime once", "select cardinality(allowed_mime_types) from storage.buckets where id = 'memory'"), 3);
  await db.close();
}
