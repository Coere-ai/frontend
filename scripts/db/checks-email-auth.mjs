// Checks of migration 20261203100000_email_auth (docs/accounts.md 3,
// docs/security.md 10): email codes (one a minute, 5 tries, used once, the
// newest only once it is sent), one account per device and its lift, trusted devices for
// 30 days, the email log's forward only status, upkeep, the new kinds, and
// that a person can reach none of it. Runs on a database of its own, after
// every migration, then again over its rows.

import { as, check, equal, one, refused, rows } from "./harness.mjs";

const asServer = (db, fn) => as(db, "service_role", null, fn);
const EMAIL = "0123456789abcdef0123456789abcdef";
const EMAIL2 = "fedcba9876543210fedcba9876543210";
const DEVICE = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const HASH = "a".repeat(64);
const U1 = "00000000-0000-4000-8000-0000000000e1";
const U2 = "00000000-0000-4000-8000-0000000000e2";
const C1 = "10000000-0000-4000-8000-000000000001";
const C2 = "10000000-0000-4000-8000-000000000002";
const C3 = "10000000-0000-4000-8000-000000000003";
const C4 = "10000000-0000-4000-8000-000000000004";

const start = (db, id, purpose, emailKey, user = null, minutes = 10) =>
  asServer(db, () => one(db, `start ${id}`, "select public.auth_code_start($1, $2, $3, $4, $5, $6)", [id, purpose, emailKey, user, HASH, minutes]));
const take = (db, id, purpose) => asServer(db, () => one(db, `take ${id}`, "select public.auth_code_take($1, $2)", [id, purpose]));
const spend = (db, id) => asServer(db, () => one(db, `use ${id}`, "select public.auth_code_use($1)", [id]));

async function users(db) {
  await db.query(
    `insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at) values
       ($1, 'una@example.com', '{"username":"una_e"}', now()), ($2, 'ben@example.com', '{"username":"ben_e"}', now())
     on conflict do nothing`,
    [U1, U2],
  );
}

async function checkCodes(db) {
  equal("a first code is stored", await start(db, C1, "sign_up", EMAIL), { ok: true, wait: 0 });
  const again = await start(db, C2, "sign_up", EMAIL);
  check("a second code within the minute is refused with a wait", again?.ok === false && again.wait >= 1 && again.wait <= 60, JSON.stringify(again));
  equal("the refused code is not stored", await one(db, "c2", "select count(*)::int from public.auth_codes where id = $1", [C2]), 0);
  equal("another address is counted apart", (await start(db, C3, "sign_up", EMAIL2)).ok, true);
  equal("another purpose is counted apart", (await start(db, C4, "reset", EMAIL, U1)).ok, true);

  const first = await take(db, C1, "sign_up");
  equal("a try hands back the hash", [first.state, first.code_hash], ["ok", HASH]);
  equal("a try with the wrong purpose finds nothing", (await take(db, C1, "sign_in")).state, "missing");
  for (let i = 0; i < 4; i += 1) await take(db, C1, "sign_up");
  equal("five tries are counted", await one(db, "tries", "select tries from public.auth_codes where id = $1", [C1]), 5);
  equal("a sixth try is refused as spent", (await take(db, C1, "sign_up")).state, "spent");
  equal("and is not counted", await one(db, "tries after", "select tries from public.auth_codes where id = $1", [C1]), 5);

  equal("a right code is used once", await spend(db, C3), true);
  equal("and not twice", await spend(db, C3), false);
  equal("a used code says so", (await take(db, C3, "sign_up")).state, "used");

  // A new code ends the older one only once its email went out (auth_code_supersede),
  // so a send that fails leaves the code already in the inbox working.
  await db.query("update public.auth_codes set created_at = now() - interval '2 minutes', expires_at = now() + interval '8 minutes' where id = $1", [C4]);
  const newer = "10000000-0000-4000-8000-000000000005";
  equal("a new code after the minute is stored", (await start(db, newer, "reset", EMAIL, U1)).ok, true);
  equal("and leaves the older one alive until its email is sent", (await take(db, C4, "reset")).state, "ok");
  equal("superseding ends the older one", await asServer(db, () => one(db, "supersede", "select public.auth_code_supersede($1)", [newer])), 1);
  equal("which then says so", (await take(db, C4, "reset")).state, "used");
  equal("the newer one works", (await take(db, newer, "reset")).user_id, U1);
  equal("superseding again ends nothing", await asServer(db, () => one(db, "supersede again", "select public.auth_code_supersede($1)", [newer])), 0);
  equal("another address keeps its code", (await take(db, C3, "sign_up")).state, "used");

  await db.query("update public.auth_codes set expires_at = now() - interval '1 second', created_at = now() - interval '11 minutes' where id = $1", [newer]);
  equal("an expired code says so", (await take(db, newer, "reset")).state, "expired");
  equal("an expired code cannot be used", await spend(db, newer), false);

  await db.exec("begin");
  await refused(db, "a code that is not a hash is refused", "insert into public.auth_codes (id, purpose, email_key, code_hash, expires_at) values (gen_random_uuid(), 'sign_up', $1, '123456', now() + interval '10 minutes')", /auth_codes_hash_hashed/, [EMAIL]);
  await db.exec("rollback");
  await db.exec("begin");
  await refused(db, "an address in the key column is refused", "insert into public.auth_codes (id, purpose, email_key, code_hash, expires_at) values (gen_random_uuid(), 'sign_up', 'una@example.com', $1, now() + interval '10 minutes')", /auth_codes_email_key_hashed/, [HASH]);
  await db.exec("rollback");
  await db.exec("begin");
  await refused(db, "a code cannot live past an hour", "insert into public.auth_codes (id, purpose, email_key, code_hash, expires_at) values (gen_random_uuid(), 'sign_up', $1, $2, now() + interval '2 hours')", /auth_codes_short_lived/, [EMAIL, HASH]);
  await db.exec("rollback");
  const long = await start(db, "10000000-0000-4000-8000-000000000006", "add_email", EMAIL2, null, 600);
  equal("a start asking for 10 hours gets at most an hour", [long.ok, await one(db, "long", "select expires_at <= created_at + interval '1 hour' from public.auth_codes where id = '10000000-0000-4000-8000-000000000006'")], [true, true]);
}

async function checkDevices(db) {
  const claim = (key, user, lifted) => asServer(db, () => one(db, "claim", "select public.device_sign_up_claim($1, $2, $3)", [key, user, lifted]));
  const taken = (key) => asServer(db, () => one(db, "taken", "select public.device_sign_up_taken($1)", [key]));
  // With the limit at one (checks-device-accounts.mjs checks the default of three).
  await db.query(`update public.site_settings set value = '{"max": 1}' where key = 'sign_up.device_accounts'`);
  equal("a new device is free", await taken(DEVICE), false);
  equal("a new device makes its account", await claim(DEVICE, U1, false), true);
  equal("then it is taken", await taken(DEVICE), true);
  equal("a second account from it is refused", await claim(DEVICE, U2, false), false);
  equal("a lifted device may make another", await claim(DEVICE, U2, true), true);
  equal("and the count says two", await one(db, "accounts", "select accounts from public.device_sign_ups where device_key = $1", [DEVICE]), 2);
  await db.query("delete from auth.users where id = $1", [U2]);
  equal("a deleted account frees its place", await one(db, "accounts", "select accounts from public.device_sign_ups where device_key = $1", [DEVICE]), 1);
  equal("with one account left it is still taken", await taken(DEVICE), true);
  await db.query(`update public.site_settings set value = '{"max": 3}' where key = 'sign_up.device_accounts'`);
  await users(db);

  const trusted = (user) => asServer(db, () => one(db, "trusted", "select public.device_trusted($1, $2)", [user, DEVICE]));
  equal("a device starts untrusted", await trusted(U1), false);
  await asServer(db, () => rows(db, "trust", "select public.device_trust($1, $2)", [U1, DEVICE]));
  equal("a right code trusts it", await trusted(U1), true);
  equal("for that account only", await trusted(U2), false);
  await db.query("update public.trusted_devices set last_seen_at = now() - interval '31 days', trusted_at = now() - interval '40 days' where user_id = $1", [U1]);
  equal("unused for 30 days it asks again", await trusted(U1), false);
  await asServer(db, () => rows(db, "trust again", "select public.device_trust($1, $2)", [U1, DEVICE]));
  equal("a new code trusts it again from now", await one(db, "fresh", "select trusted_at > now() - interval '1 minute' from public.trusted_devices where user_id = $1", [U1]), true);
  await asServer(db, () => rows(db, "trust u2", "select public.device_trust($1, $2)", [U2, DEVICE]));
  equal("a reset forgets the account's devices", await asServer(db, () => one(db, "clear", "select public.device_trust_clear($1)", [U1])), 1);
  equal("and only its own", await trusted(U2), true);
}

async function checkEmailLog(db) {
  const [row] = (await rows(db, "log insert", "insert into public.email_log (kind, to_address, user_id, provider_id) values ('sign_up_code', 'una@example.com', $1, 're_abc123') returning id", [U1])) ?? [];
  check("a sent email is logged", Boolean(row));
  const status = (s, e = null) => asServer(db, () => rows(db, `status ${s}`, "select * from public.email_log_status('re_abc123', $1, $2)", [s, e]));
  equal("delivered moves it on", (await status("delivered"))?.length, 1);
  equal("a late delayed does not move it back", (await status("delayed"))?.length, 0);
  equal("bounced moves it on and names the kind", (await status("bounced", "Mailbox does not exist"))?.[0]?.kind, "sign_up_code");
  equal("the row keeps the last state", await one(db, "state", "select status || ' ' || error from public.email_log where provider_id = 're_abc123'"), "bounced Mailbox does not exist");
  equal("an unknown status is ignored", (await status("opened"))?.length, 0);
  const counts = await asServer(db, () => rows(db, "counts", "select * from public.admin_email_counts(now() - interval '30 days')"));
  equal("the counts read it", counts?.map((c) => [c.kind, c.status, c.messages]), [["sign_up_code", "bounced", 1]]);
  await db.exec("begin");
  await refused(db, "an unknown kind is refused", "insert into public.email_log (kind, to_address) values ('promo', 'una@example.com')", /email_log_kind_known/);
  await db.exec("rollback");
}

async function checkUpkeep(db) {
  await db.query("update public.auth_codes set created_at = now() - interval '2 days', expires_at = now() - interval '2 days' + interval '10 minutes'");
  await db.query("update public.email_log set created_at = now() - interval '91 days'");
  await db.query("update public.trusted_devices set last_seen_at = now() - interval '31 days'");
  check("upkeep deletes what is past its time", (await asServer(db, () => one(db, "upkeep", "select public.email_auth_upkeep()"))) > 0);
  equal("no old codes stay", await one(db, "codes left", "select count(*)::int from public.auth_codes"), 0);
  equal("no old email rows stay", await one(db, "log left", "select count(*)::int from public.email_log"), 0);
  equal("no stale devices stay", await one(db, "devices left", "select count(*)::int from public.trusted_devices"), 0);
  equal("the device sign up marks stay", await one(db, "sign ups left", "select count(*)::int from public.device_sign_ups"), 1);
}

async function checkKindsAndIndex(db) {
  equal("the new kinds are listed", await one(db, "kinds", "select count(*)::int from public.security_event_kinds where kind in ('code_failed','sign_up_refused','password_reset','email_set','device_trusted','email_bounced','email_failed')"), 7);
  equal("a failed code counts as suspicious", await one(db, "suspicious", "select suspicious from public.security_event_kinds where kind = 'code_failed'"), true);
  equal("sign in by email has an index", await one(db, "index", "select count(*)::int from pg_indexes where indexname = 'profiles_email_idx'"), 1);
}

async function checkLocked(db) {
  for (const role of ["authenticated", "anon"]) {
    await as(db, role, role === "authenticated" ? U1 : null, async () => {
      for (const sql of [
        `select public.auth_code_start(gen_random_uuid(), 'sign_up', '${EMAIL}', null, '${HASH}', 10)`,
        `select public.auth_code_take('${C1}', 'sign_up')`,
        `select public.auth_code_use('${C1}')`,
        `select public.auth_code_supersede('${C1}')`,
        `select public.device_sign_up_claim('${DEVICE}', null, true)`,
        `select public.device_trust('${U1}', '${DEVICE}')`,
        `select public.device_trusted('${U1}', '${DEVICE}')`,
        "select * from public.email_log_status('re_x', 'delivered', null)",
        "select * from public.admin_email_counts(now())",
        "select public.email_auth_upkeep()",
      ]) {
        await refused(db, `${role} cannot run ${sql.slice(14, 40)}`, sql, /permission denied/);
      }
      for (const table of ["auth_codes", "device_sign_ups", "trusted_devices", "email_log"]) {
        await refused(db, `${role} cannot read ${table}`, `select * from public.${table}`, /permission denied/);
      }
    });
  }
}

export async function checkEmailAuth(bootDatabase, sql) {
  const db = await bootDatabase();
  for (const file of sql) await db.exec(file);
  await users(db);
  await checkCodes(db);
  await checkDevices(db);
  await checkEmailLog(db);
  await checkKindsAndIndex(db);
  await checkLocked(db);
  await checkUpkeep(db);

  // Every migration again over these rows keeps them.
  await db.query("insert into public.email_log (kind, to_address) values ('admin_check', 'una@example.com')");
  try {
    for (const file of sql) await db.exec(file);
    check("a rerun over the email rows works", true);
  } catch (error) {
    check("a rerun over the email rows works", false, error.message);
  }
  equal("a rerun keeps the email log", await one(db, "log kept", "select count(*)::int from public.email_log"), 1);
  equal("a rerun keeps the device marks", await one(db, "marks kept", "select count(*)::int from public.device_sign_ups"), 1);
  await db.close();
}
