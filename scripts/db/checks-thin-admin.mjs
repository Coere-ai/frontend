// Checks of file 17's section T15 (coere-v2 docs/design/v4-thin.md 8.8, 11,
// 12; docs/admin.md, Dev and 5.2): the cloud's security kinds, the frame
// session's address check, Reset memory over the thin tables, and the admin
// Builds tab's three reads. Runs on a database of its own with the files up
// to 17, then 17 again over real rows.

import { as, check, equal, one, refused, rows } from "./harness.mjs";

const A = "00000000-0000-4000-8000-0000000017a1";
const B = "00000000-0000-4000-8000-0000000017b2";
const SHA = (c) => c.repeat(64);
const HASH = (c) => c.repeat(16);
const asServer = (db, fn) => as(db, "service_role", null, fn);
/** An object with its keys in order, so two answers compare whatever order jsonb kept. */
const sorted = (o) => (o && typeof o === "object" ? Object.fromEntries(Object.keys(o).sort().map((k) => [k, o[k]])) : o);

async function person(db, id, username) {
  await db.query(`insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at) values ($1, $2, $3, now()) on conflict do nothing`, [
    id,
    `${username}@users.coere.ai`,
    JSON.stringify({ username }),
  ]);
  return (await db.query("insert into public.devices (user_id, name, token_hash, token_hint) values ($1, 'Chrome', $2, 'aaaa') returning id", [id, `hash_${username}`])).rows[0].id;
}

async function checkKinds(db) {
  const kinds = await rows(db, "kinds", "select kind, suspicious from public.security_event_kinds where kind in ('cloud_rate_limited', 'cloud_bulk_read', 'frame_session', 'rules_refused') order by kind");
  equal("the four cloud kinds are listed", kinds, [
    { kind: "cloud_bulk_read", suspicious: true },
    { kind: "cloud_rate_limited", suspicious: true },
    { kind: "frame_session", suspicious: true },
    { kind: "rules_refused", suspicious: false },
  ]);
  for (const kind of ["cloud_rate_limited", "cloud_bulk_read", "frame_session", "rules_refused"]) {
    equal(`security_note stores ${kind}`, await asServer(db, () => one(db, kind, "select (public.security_note($1, '203.0.113.9', null, null, null, '/api/v1/cloud/x', 'fake'))->>'blocked'", [kind])), "false");
  }
  equal("none of them starts an automatic block", await one(db, "rules", "select count(*)::int from unnest(array['cloud_rate_limited', 'cloud_bulk_read', 'frame_session', 'rules_refused']) k, public.security_auto_rule(k)"), 0);
}

async function session(db, who, device, n, hours = 1) {
  await db.query("insert into public.app_sessions (session_sha, user_id, device_id, expires_at) values ($1, $2, $3, now() + make_interval(hours => $4))", [SHA(n), who, device, hours]);
}
const note = (db, n, hash) => asServer(db, () => one(db, `note ${n}`, "select public.cloud_frame_session_note($1, $2)", [SHA(n), hash]));

async function checkFrameSessions(db, deviceA, deviceB) {
  await session(db, A, deviceA, "1");
  equal("a device's first session is no event", await note(db, "1", HASH("a")), false);
  equal("its address hash is kept", await one(db, "hash", "select ip_hash from public.app_sessions where session_sha = $1", [SHA("1")]), HASH("a"));
  await session(db, A, deviceA, "2");
  equal("a second session from the same address is no event", await note(db, "2", HASH("a")), false);
  await session(db, A, deviceA, "3");
  equal("a second session from a new address is an event", await note(db, "3", HASH("b")), true);
  await session(db, A, deviceA, "4");
  equal("an address one live session came from is not new", await note(db, "4", HASH("b")), false);
  await session(db, B, deviceB, "5");
  equal("another device's sessions do not count", await note(db, "5", HASH("c")), false);
  await session(db, A, deviceA, "6", -1);
  equal("an ended session is no event", await note(db, "6", HASH("d")), false);
  equal("no hash is no event", await note(db, "7", null), false);
  equal("a hash that is not one is no event", await note(db, "7", "nope"), false);
  await refused(db, "a stored hash must be 16 hex characters", "update public.app_sessions set ip_hash = 'x' where session_sha = $1", /app_sessions_ip_hash_sane/, [SHA("1")]);
  for (const role of ["anon", "authenticated"]) {
    await as(db, role, role === "authenticated" ? A : null, () =>
      refused(db, `${role} cannot note a frame session`, "select public.cloud_frame_session_note($1, $2)", /permission denied/, [SHA("1"), HASH("a")]),
    );
  }
}

/** A run with a step and events, a memory store, a lease, a chat and a keyed call. */
async function seedBuild(db, who, n) {
  const run = await one(db, "start", "select run_id from public.cloud_start_run($1, 'first', $2)", [who, `admin-${n}-0123456789abcdef`]);
  await db.query("update public.build_runs set state = 'running', chats = 60, jobs_planned = 64, jobs_done = 60, jobs_failed = 4, cost_micros = 550000, memories_added = 0 where id = $1", [run]);
  await db.query("insert into public.build_steps (run_id, user_id, seq, jobs_done, jobs_failed, calls, cost_micros, end_reason) values ($1, $2, 1, 30, 2, 40, 300000, 'deadline'), ($1, $2, 2, 30, 2, 38, 250000, 'done')", [run, who]);
  for (let i = 0; i < 3; i++) {
    await db.query("insert into public.build_events (run_id, user_id, job_kind, stage, class, status, stop_reason, output_tokens) values ($1, $2, 'extract', 'label', 'max_tokens', 200, 'max_tokens', $3)", [run, who, 4096 - i]);
  }
  await db.query("insert into public.build_events (run_id, user_id, job_kind, stage, class, status) values ($1, $2, 'extract', 'parse', 'validate', 200)", [run, who]);
  await db.query("insert into public.build_events (run_id, user_id, job_kind, stage, output_tokens) values ($1, $2, 'sort', 'done', 120)", [run, who]);
  const fence = await one(db, "lease", "select public.cloud_take_lease($1, 'step-1', 600)", [who]);
  await db.query("select public.cloud_save_memory($1, $2, 0, $3, $4, 10)", [who, fence, `${who}/live/1-1.db`, SHA("d")]);
  await db.query("insert into public.cloud_call_replay (user_id, call_key, body_sha256, state, expires_at) values ($1, $2, $3, 'running', now() + interval '1 day')", [who, "k".repeat(43), SHA("b")]);
  await db.query("insert into public.memory_page_calls (user_id, method, args) values ($1, 'memory.setSettings', '{}')", [who]);
  await db.query("insert into public.cloud_context_sends (user_id, send) values ($1, '{}')", [who]);
  await db.query("insert into public.cloud_context_receipts (receipt_sha, user_id, entry, expires_at) values ($1, $2, '{}', now() + interval '1 hour')", [SHA(String(n + 6)), who]);
  const seq = await one(db, "bump", "select public.cloud_library_bump($1, 1, 100)", [who]);
  await db.query(
    `insert into public.chats (user_id, chat_key, key_sha, platform, site_id, adapter, captured_at, body_sha, body_path, seq)
     values ($1, $2, $3, 'claude', $4, 'claude-data@0.1', now(), $3, $5, $6)`,
    [who, `claude:admin-${n}`, SHA(String(n)), `admin-${n}`, `${who}/${SHA(String(n))}.json.gz`, seq],
  );
  return { run, fence: Number(fence) };
}

async function checkBuildReads(db, runA) {
  const list = await asServer(db, () => rows(db, "runs", "select id, username, kind, state, cost_micros::int as cost, memories_added, steps, classes from public.admin_build_runs(now() - interval '30 days', 50)"));
  equal("the runs list answers both runs", list?.length, 2);
  const a = list?.find((r) => r.id === runA);
  equal("a run line names the account, its counts and its steps", a && { username: a.username, kind: a.kind, state: a.state, cost: a.cost, memories: a.memories_added, steps: a.steps }, {
    username: "fake_admin_a",
    kind: "first",
    state: "running",
    cost: 550000,
    memories: 0,
    steps: 2,
  });
  equal("and its events by class, a plain answer as ok", sorted(a?.classes), { max_tokens: 3, ok: 1, validate: 1 });
  equal("an old range answers nothing", await asServer(db, () => one(db, "future", "select count(*)::int from public.admin_build_runs(now() + interval '1 day', 50)")), 0);
  equal("the limit holds", await asServer(db, () => one(db, "limit", "select count(*)::int from public.admin_build_runs(now() - interval '30 days', 1)")), 1);

  const detail = await asServer(db, () => one(db, "detail", "select public.admin_build_run($1)", [runA]));
  equal(
    "a run's steps come in order",
    detail?.steps?.map((s) => [s.seq, s.calls, s.endReason]),
    [
      [1, 40, "deadline"],
      [2, 38, "done"],
    ],
  );
  const top = detail?.events?.[0];
  equal(
    "its events come grouped, most first",
    sorted(top),
    sorted({ n: 3, class: "max_tokens", stage: "label", lastAt: top?.lastAt, firstAt: top?.firstAt, jobKind: "extract", statuses: [200], stopReason: "max_tokens", maxOutputTokens: 4096, avgOutputTokens: 4095 }),
  );
  equal("every group is there", detail?.events?.length, 3);
  check("no group holds text beyond its fixed fields", (detail?.events ?? []).every((g) => Object.keys(g).sort().join() === "avgOutputTokens,class,firstAt,jobKind,lastAt,maxOutputTokens,n,stage,statuses,stopReason"));
  equal("an unknown run answers empty lists", await asServer(db, () => one(db, "none", "select public.admin_build_run(gen_random_uuid())")), { steps: [], events: [] });

  // A finished run that cost money and saved nothing counts on the tile; an active one does not yet.
  await db.query("update public.build_runs set state = 'done', ended_at = now() where id = $1", [runA]);
  equal("the summary counts runs, active runs, cost, memories, costly empty runs and failures", (await asServer(db, () => rows(db, "summary", "select runs, active, cost_micros::int as cost, memories, costly_empty, failed from public.admin_build_summary(now() - interval '30 days')")))?.[0], {
    runs: 2,
    active: 1,
    cost: 1100000,
    memories: 0,
    costly_empty: 1,
    failed: 0,
  });
  await db.query("update public.build_runs set state = 'running', ended_at = null where id = $1", [runA]);
  for (const role of ["anon", "authenticated"]) {
    await as(db, role, role === "authenticated" ? A : null, async () => {
      await refused(db, `${role} cannot list runs`, "select * from public.admin_build_runs(now(), 10)", /permission denied/);
      await refused(db, `${role} cannot read a run`, "select public.admin_build_run(gen_random_uuid())", /permission denied/);
      await refused(db, `${role} cannot read the summary`, "select * from public.admin_build_summary(now())", /permission denied/);
    });
  }
}

async function thinState(db, who) {
  return (
    await rows(
      db,
      `thin state of ${who}`,
      `select
         (select count(*)::int from public.memory_stores where user_id = $1) as memory_stores,
         (select count(*)::int from public.cloud_call_replay where user_id = $1) as keyed_calls,
         (select count(*)::int from public.memory_page_calls where user_id = $1) as page_calls,
         (select count(*)::int from public.cloud_context_sends where user_id = $1) as sends,
         (select count(*)::int from public.cloud_context_receipts where user_id = $1) as receipts,
         (select count(*)::int from public.chats where user_id = $1) as chats,
         (select count(*)::int from public.build_runs where user_id = $1) as runs,
         (select count(*)::int from public.build_events where user_id = $1) as events,
         (select string_agg(state || ':' || coalesce(stop_class, '-') || ':' || (finish_seen_at is not null)::text, ',') from public.build_runs where user_id = $1) as run`,
      [who],
    )
  )?.[0];
}

async function checkMemoryReset(db, a, b) {
  const before = await thinState(db, B);
  equal("the reset answers ok", await asServer(db, () => one(db, "reset A", "select public.reset_account_memory($1)", [A])), "ok");
  equal("A's live memory, keyed calls, waiting page writes, sends and receipts go; chats and past runs stay; the run stops with its finish seen", await thinState(db, A), {
    memory_stores: 0,
    keyed_calls: 0,
    page_calls: 0,
    sends: 0,
    receipts: 0,
    chats: 1,
    runs: 1,
    events: 5,
    run: "stopped:memory_reset:true",
  });
  equal("A's run has ended", await one(db, "ended", "select ended_at is not null from public.build_runs where id = $1", [a.run]), true);
  equal("A's lease ended with a new fence", (await rows(db, "A lease", "select fence::int as fence, until <= now() as ended from public.account_leases where user_id = $1", [A]))?.[0], { fence: a.fence + 1, ended: true });
  equal("so the old step saves nothing", await one(db, "old save", "select public.cloud_save_memory($1, $2, 1, 'x/live/2.db', $3, 10)", [A, a.fence, SHA("9")]), null);
  equal("a new run can start", typeof (await one(db, "new run", "select run_id from public.cloud_start_run($1, 'first', $2)", [A, "after-reset-0123456789ab"])), "string");
  equal("the stamp waits for the extension", await one(db, "stamp", "select memory_reset_at is not null and memory_reset_applied_at is null from public.profiles where id = $1", [A]), true);
  equal("B is untouched", await thinState(db, B), before);
  equal("B's lease is untouched", await one(db, "B lease", "select fence::int from public.account_leases where user_id = $1", [B]), b.fence);
  equal("a second reset within a minute is refused", await asServer(db, () => one(db, "again", "select public.reset_account_memory($1)", [A])), "too_soon");
}

export async function checkThinAdmin(bootDatabase, sql) {
  const db = await bootDatabase();
  for (const file of sql) await db.exec(file);
  const deviceA = await person(db, A, "fake_admin_a");
  const deviceB = await person(db, B, "fake_admin_b");

  await checkKinds(db);
  await checkFrameSessions(db, deviceA, deviceB);
  const a = await seedBuild(db, A, 1);
  const b = await seedBuild(db, B, 2);
  await checkBuildReads(db, a.run);
  await checkMemoryReset(db, a, b);

  // A rerun over real rows keeps the hashes and one of each kind.
  await db.exec(sql.at(-1));
  equal("a rerun keeps the session hashes", await one(db, "hashes", "select count(*)::int from public.app_sessions where ip_hash is not null"), 5);
  equal("a rerun keeps one of each cloud kind", await one(db, "kinds", "select count(*)::int from public.security_event_kinds where kind in ('cloud_rate_limited', 'cloud_bulk_read', 'frame_session', 'rules_refused')"), 4);
  await db.close();
}
