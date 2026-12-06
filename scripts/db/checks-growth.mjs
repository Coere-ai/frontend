// Checks of migration 20261210000000_growth (docs/accounts.md 17): Coere
// Premium, invites and their grants, the per account ceiling, referrals
// and their abuse rules, qualification and the credit ledger, installs,
// measures, active days and the DAU, WAU and MAU rollup, the Growth and
// Retention readers on a seeded world, and the upkeep. Each part runs on a
// database of its own, after every migration, with the $10 ceiling as
// seeded unless a check raises it.

import { checkSameFingerprint, schemaFingerprint } from "./checks-limits.mjs";
import { as, check, equal as equalExact, one, rows } from "./harness.mjs";

/** The same value with every object's keys in order, since jsonb answers its keys in its own order. */
const ordered = (v) => (Array.isArray(v) ? v.map(ordered) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, ordered(v[k])])) : v);
const equal = (name, actual, expected) => equalExact(name, ordered(actual), ordered(expected));

const asServer = (db, fn) => as(db, "service_role", null, fn);
const srv = (db, name, sql, params = []) => asServer(db, () => rows(db, name, sql, params));
const srvOne = (db, name, sql, params = []) => asServer(db, () => one(db, name, sql, params));

const ID = (n) => `00000000-0000-4000-8000-0000000b${String(n).padStart(4, "0")}`;
const INSTALL = (n) => `0193a9a2-7c41-7d3e-9b1a-${String(n).padStart(12, "0")}`;

async function boot(bootDatabase, sql) {
  const db = await bootDatabase();
  for (const file of sql) await db.exec(file);
  return db;
}

async function user(db, n, o = {}) {
  const id = ID(n);
  await db.query("insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at) values ($1, $2, $3::jsonb, now())", [
    id, o.email ?? `growth${n}@example.com`, JSON.stringify({ username: `growth_${n}` }),
  ]);
  return id;
}

/** A device row for the account, as a token trade makes one. */
const device = (db, who, at = null) =>
  db.query("insert into public.devices (user_id, name, token_hash, token_hint, created_at) values ($1, 'Chrome', $2, 'abcd', coalesce($3::timestamptz, now()))", [
    who, `${who}-${Math.random()}`, at,
  ]);

const build = (db, who) => srv(db, "memory_built", "select public.record_app_events($1, null, $2::jsonb)", [who, JSON.stringify([{ kind: "memory_built", count: 1 }])]);

async function invite(db, o = {}) {
  const code = o.code ?? `Inv${String(Math.floor(Math.random() * 1e15)).padStart(19, "0")}`.slice(0, 22);
  const r = await db.query(
    `insert into public.growth_invites (code, name, grant_months, grant_until, ceiling_micros, max_uses, expires_at, revoked_at, plan_id)
     values ($1, $2, $3, $4, $5, $6, coalesce($7::timestamptz, now() + interval '30 days'), $8, coalesce($9, 'premium')) returning id`,
    [code, o.name ?? "Maya", o.months ?? null, o.until ?? null, o.ceiling ?? null, o.maxUses ?? 1, o.expires ?? null, o.revoked ?? null, o.plan ?? null],
  );
  return { id: Number(r.rows[0].id), code };
}

const signUp = (db, who, o = {}) =>
  srvOne(db, "growth_on_sign_up", "select public.growth_on_sign_up($1, $2, $3, $4, $5, $6, $7::jsonb)", [
    who, o.install ?? null, o.invite ?? null, o.referral ?? null, o.deviceKey ?? null, o.ip ?? null, JSON.stringify(o.utm ?? {}),
  ]);

const refCode = (db, who, code) => srvOne(db, "referral code", "select public.growth_referral_code($1, $2)", [who, code]);

const FUNCTIONS = [
  "account_ceiling_micros(uuid)", "account_ceilings(uuid[])", "spend_cap_refusal(uuid, bigint)",
  "growth_event(text, uuid, bigint, bigint, uuid, text)", "growth_install_ping(uuid, text, text, text)", "growth_install_state(uuid)",
  "growth_install_link(uuid, uuid)", "growth_install_uninstalled(uuid)", "growth_install_reason(uuid, text, text)",
  "growth_invite_state(timestamptz, integer, integer, timestamptz)", "growth_invite_open(text, boolean)", "growth_invite_status(text)",
  "growth_lapse_user(uuid)", "growth_redeem_invite(bigint, uuid, text)", "growth_end_grant(uuid, text)", "growth_lapse_grants(integer)",
  "growth_referral_code(uuid, text)", "growth_code_kind(text)", "growth_referral_open(text)", "growth_note_referral_copy(uuid)",
  "growth_on_sign_up(uuid, uuid, text, text, text, text, jsonb)", "growth_try_qualify(uuid)", "growth_admin_void_referral(bigint, text)",
  "growth_admin_restore_referral(bigint)", "growth_admin_give_invite(bigint, uuid)", "record_app_measures(uuid, jsonb, integer)",
  "growth_time_saved_seconds(numeric)", "growth_original_tokens(bigint, bigint, bigint, bigint, bigint)", "growth_hist_quantile(bigint[], numeric)",
  "growth_range(date, date)", "growth_users_total(date)", "growth_share(numeric, numeric)", "growth_active_levels(date, date)",
  "growth_original_by_day(date, date)", "growth_active_runs()", "admin_growth_summary(date, date)", "admin_growth_series(date, date, text)",
  "admin_growth_sources(date, date)", "admin_growth_funnel(date, date)", "admin_growth_timings(date, date)",
  "admin_growth_referrals(text, bigint, integer)", "admin_growth_invites()", "admin_retention_summary(date, date)",
  "admin_retention_cohorts(date, date, integer)", "admin_retention_weekly(date, date)", "admin_retention_reasons(date, date)",
  "admin_retention_notes(integer)", "growth_account_view(uuid)", "growth_upkeep_run()", "growth_upkeep()",
];
const TRIGGER_FUNCTIONS = ["growth_signup_row()", "growth_qualify_on_build()", "growth_qualify_on_device()", "growth_note_active_day()"];
export const GROWTH_TABLES = [
  "growth_invites", "growth_plan_grants", "growth_invite_redemptions", "growth_referral_codes", "growth_referrals", "growth_credit_ledger",
  "growth_installs", "growth_signups", "growth_events", "growth_active_days", "activity_measure_daily",
  "activity_measure_user_day", "growth_upkeep_state",
];

// 1, 2, 3 and 14: grants, Premium, idempotency and the sign up rows.
async function checkShape(bootDatabase, sql) {
  const db = await boot(bootDatabase, sql);
  for (const fn of FUNCTIONS) {
    const p = (await db.query(
      `select has_function_privilege('anon', $1, 'execute') as anon, has_function_privilege('authenticated', $1, 'execute') as authed,
              has_function_privilege('service_role', $1, 'execute') as server`, [`public.${fn}`])).rows[0];
    check(`${fn} is the server's alone`, !p.anon && !p.authed && p.server, JSON.stringify(p));
  }
  for (const fn of TRIGGER_FUNCTIONS) {
    const p = (await db.query("select has_function_privilege('service_role', $1, 'execute') or has_function_privilege('anon', $1, 'execute') as any", [`public.${fn}`])).rows[0];
    check(`${fn} runs for nobody`, !p.any);
  }
  const who = await user(db, 1);
  await as(db, "anon", null, async () => {
    try {
      await db.query("select public.growth_invite_status('x')");
      check("anon cannot read an invite", false, "was allowed");
    } catch (error) {
      check("anon cannot read an invite", /permission denied/.test(error.message), error.message);
    }
  });
  for (const table of GROWTH_TABLES) {
    const t = (await db.query(
      `select c.relrowsecurity as rls, (select count(*)::int from pg_policies p where p.schemaname = 'public' and p.tablename = c.relname) as policies
         from pg_class c where c.relnamespace = 'public'::regnamespace and c.relname = $1`, [table])).rows[0];
    check(`${table} has row level security and no policy`, t?.rls === true && t?.policies === 0, JSON.stringify(t));
    await as(db, "authenticated", who, async () => {
      try {
        await db.query(`select count(*) from public.${table}`);
        check(`a signed in person reads none of ${table}`, false, "was allowed");
      } catch (error) {
        check(`a signed in person reads none of ${table}`, /permission denied/.test(error.message), error.message);
      }
    });
  }

  // Premium.
  const premium = await rows(db, "premium", "select name, monthly_limit_micros::bigint as m, daily_limit_micros as d, first_build_limit_micros::int as f, storage_limit_bytes::bigint as s, requests_per_minute as r from public.plans where id = 'premium'");
  equal("Premium has the old Plus limits and a $10 month (file 23)", premium, [{ name: "Premium", m: 10000000, d: null, f: 10000000, s: 104857600, r: 120 }]);

  const ultra = await rows(db, "ultra", "select name, monthly_limit_micros::bigint as m, daily_limit_micros as d, first_build_limit_micros::int as f, storage_limit_bytes::bigint as s, requests_per_minute as r, price_micros::int as p from public.plans where id = 'ultra'");
  equal("Ultra has Premium's limits, a $100 month and a $0 price", ultra, [{ name: "Ultra", m: 100000000, d: null, f: 10000000, s: 104857600, r: 120, p: 0 }]);
  equal("Plus is gone", await one(db, "plus", "select count(*)::int from public.plans where id = 'plus'"), 0);

  // 14. The sign up row.
  equal("a new account gets an organic sign up row", await one(db, "signup row", "select source from public.growth_signups where user_id = $1", [who]), "organic");

  // Real rows, then a rerun.
  await db.query("update public.plans set monthly_limit_micros = 90000000 where id = 'premium'");
  const inv = await invite(db, { months: 3 });
  const other = await user(db, 2);
  await signUp(db, other, { invite: inv.code, install: INSTALL(1) });
  await db.query("insert into public.activity_daily_user (user_id, day, kind, uses) values ($1, '2026-11-02', 'extract_chat', 2)", [who]);
  const counts = async () => (await db.query(`select ${GROWTH_TABLES.map((t) => `(select count(*)::int from public.${t}) as ${t}`).join(", ")}`)).rows[0];
  const before = await counts();
  const levels = () => db.query("select day::text, dau::int, wau::int, mau::int from public.growth_active_levels('2026-10-25', '2026-12-05') order by day").then((r) => r.rows);
  const daily = await levels();
  const fingerprint = await schemaFingerprint(db);
  for (const file of sql) await db.exec(file);
  checkSameFingerprint("a rerun over growth rows keeps the schema", fingerprint, await schemaFingerprint(db));
  equal("a rerun keeps every growth row", await counts(), before);
  equal("a rerun does not double the active days", await levels(), daily);
  equal("Premium is still one row", await one(db, "premium count", "select count(*)::int from public.plans where id = 'premium'"), 1);
  equal("an edited Premium limit survives a rerun", Number(await one(db, "premium edit", "select monthly_limit_micros from public.plans where id = 'premium'")), 90000000);

  // 14. Deleting the account keeps its sign up row, naming nobody.
  await db.query("delete from auth.users where id = $1", [other]);
  equal("a deleted account's sign up row stays with no account", await one(db, "signup kept", "select count(*)::int from public.growth_signups where user_id is null and source = 'invite'"), 1);
  await db.close();
}

// 4. The per account ceiling.
async function checkCeiling(bootDatabase, sql) {
  const db = await boot(bootDatabase, sql);
  const p = await user(db, 10);
  await db.query("update public.profiles set first_build_limit_micros = 1000000000, monthly_limit_micros = 1000000000 where id = $1", [p]);
  const reserve = async (worst) => (await srv(db, "reserve", "select * from public.reserve_spend($1, $2, 360, false, $2, 0, 128)", [p, worst]))?.[0];
  const spend = (micros) => srv(db, "spend", "select public.record_usage($1, null, 'message', 'claude-haiku-4-5', 0, 0, 0, 0, $2, 200, 0, null)", [p, micros]);
  const clear = () => db.query("delete from public.spend_holds");

  await spend(9_000_000);
  equal("at the seeded $10 a hold past $10 is refused as the ceiling", (await reserve(2_000_000))?.refused, "ceiling");
  await db.query("insert into public.growth_plan_grants (user_id, plan_id, source, ceiling_micros) values ($1, 'premium', 'admin', 25000000)", [p]);
  equal("a live grant raises the account's ceiling", Number(await srvOne(db, "ceiling", "select public.account_ceiling_micros($1)", [p])), 25_000_000);
  check("so the account passes $10", (await reserve(2_000_000))?.hold_id != null);
  await clear();
  await spend(15_000_000);
  equal("and is refused past $25", (await reserve(2_000_000))?.refused, "ceiling");
  check("but reaches $25 exactly", (await reserve(1_000_000))?.hold_id != null);
  await clear();
  await db.query("update public.growth_plan_grants set ends_at = now() - interval '1 minute' where user_id = $1", [p]);
  equal("a grant whose end passed refuses at $10 again, before any upkeep", (await reserve(1))?.refused, "ceiling");
  equal("and the account's ceiling reads $10", Number(await srvOne(db, "ceiling back", "select public.account_ceiling_micros($1)", [p])), 10_000_000);
  await db.query("update public.growth_plan_grants set ends_at = null, ceiling_micros = 1000000000 where user_id = $1", [p]);
  await db.query("update public.site_settings set value = '{\"micros\": 1000000000}' where key = 'spend.monthly_ceiling'");
  equal("the account's ceiling never reads above $1,000", Number(await srvOne(db, "cap", "select public.account_ceiling_micros($1)", [p])), 1_000_000_000);
  await db.query("update public.site_settings set value = '{\"micros\": 50000000}' where key = 'spend.monthly_ceiling'");
  await db.query("update public.growth_plan_grants set ceiling_micros = 20000000 where user_id = $1", [p]);
  equal("nor below the site's ceiling", Number(await srvOne(db, "floor", "select public.account_ceiling_micros($1)", [p])), 50_000_000);
  equal("many accounts at once read the same", (await srv(db, "ceilings", "select ceiling_micros::bigint as c from public.account_ceilings($1::uuid[])", [[p]]))?.map((r) => Number(r.c)), [50_000_000]);

  // The trigger holds the four argument reserve_spend and a plain insert to the same ceiling.
  await db.query("update public.site_settings set value = '{\"micros\": 10000000}' where key = 'spend.monthly_ceiling'");
  await db.query("update public.growth_plan_grants set ceiling_micros = 30000000 where user_id = $1", [p]);
  await clear();
  check("a plain hold inside the raised ceiling is written", await (async () => {
    try {
      await db.query("insert into public.spend_holds (user_id, amount_micros, expires_at) values ($1, 5000000, now() + interval '5 minutes')", [p]);
      return true;
    } catch {
      return false;
    }
  })());
  await clear();
  check("a plain hold past it is refused", await (async () => {
    try {
      await db.query("insert into public.spend_holds (user_id, amount_micros, expires_at) values ($1, 7000000, now() + interval '5 minutes')", [p]);
      return false;
    } catch (error) {
      return /spend_cap: ceiling/.test(error.message);
    }
  })());
  check("the four argument reserve_spend meets it too", await (async () => {
    try {
      await asServer(db, () => db.query("select * from public.reserve_spend($1, 7000000, 360, false)", [p]));
      return false;
    } catch (error) {
      return /spend_cap/.test(error.message);
    }
  })());
  await db.close();
}

// 5 and 6: redeem and lapse.
async function checkRedeem(bootDatabase, sql) {
  const db = await boot(bootDatabase, sql);
  const [a, b, c, d] = [await user(db, 20), await user(db, 21), await user(db, 22), await user(db, 23)];
  const one1 = await invite(db, { months: 3, ceiling: 25_000_000 });
  equal("the first account redeems a one use invite", await srvOne(db, "redeem a", "select public.growth_redeem_invite($1, $2, 'sign_up')", [one1.id, a]), "redeemed");
  equal("the second is told it is used up", await srvOne(db, "redeem b", "select public.growth_redeem_invite($1, $2, 'sign_up')", [one1.id, b]), "used_up");
  equal("one grant, one use", await one(db, "one grant", "select (select count(*)::int from public.growth_plan_grants where invite_id = $1) || '/' || (select uses from public.growth_invites where id = $1)", [one1.id]), "1/1");
  equal("the plan becomes premium", await one(db, "plan", "select plan_id from public.profiles where id = $1", [a]), "premium");
  equal("the grant ends in 3 months", await one(db, "ends", "select abs(extract(epoch from (ends_at - (now() + interval '3 months')))) < 60 from public.growth_plan_grants where user_id = $1", [a]), true);
  equal("and raises the ceiling to $25", Number(await srvOne(db, "ceiling", "select public.account_ceiling_micros($1)", [a])), 25_000_000);
  equal("a used_up failure is a growth event", await one(db, "failed event", "select count(*)::int from public.growth_events where kind = 'invite_failed' and reason = 'used_up' and user_id = $1", [b]), 1);

  const expired = await invite(db, { expires: "2026-01-01T00:00:00Z" });
  const revoked = await invite(db, { revoked: "2026-01-01T00:00:00Z" });
  equal("an expired invite says so", await srvOne(db, "expired", "select public.growth_redeem_invite($1, $2, 'sign_up')", [expired.id, b]), "expired");
  equal("a revoked one says so", await srvOne(db, "revoked", "select public.growth_redeem_invite($1, $2, 'sign_up')", [revoked.id, b]), "revoked");
  equal("an unknown one says so", await srvOne(db, "unknown", "select public.growth_redeem_invite(999999, $1, 'sign_up')", [b]), "unknown");
  equal("an unknown code at sign up is a failure event", await signUp(db, c, { invite: "Zzzzzzzzzzzzzzzzzzzzzz" }), { source: "organic", invite: "unknown", referral: null });
  equal("each failure is an event", await one(db, "failures", "select string_agg(reason, ',' order by reason) from public.growth_events where kind = 'invite_failed'"), "expired,revoked,unknown,unknown,used_up");

  const many = await invite(db, { maxUses: 5, until: "2027-03-31" });
  equal("an account with a live grant is told so", await srvOne(db, "has grant", "select public.growth_redeem_invite($1, $2, 'sign_up')", [many.id, a]), "has_grant");
  equal("and the use is given back", await one(db, "given back", "select uses from public.growth_invites where id = $1", [many.id]), 0);
  equal("a dated grant ends the day after at UTC midnight", await signUp(db, d, { invite: many.code }), { source: "invite", invite: "redeemed", referral: null });
  equal("its end", await one(db, "until", "select to_char(ends_at at time zone 'utc', 'YYYY-MM-DD HH24:MI') from public.growth_plan_grants where user_id = $1", [d]), "2027-04-01 00:00");
  equal("the sign up names the invite", await one(db, "signup invite", "select invite_id::int from public.growth_signups where user_id = $1", [d]), many.id);

  // 6. Lapse.
  await db.query("update public.growth_plan_grants set ends_at = now() - interval '1 minute' where user_id in ($1, $2)", [a, d]);
  await db.query("update public.profiles set plan_id = 'team' where id = $1", [d]);
  equal("two passed grants lapse", await srvOne(db, "lapse", "select public.growth_lapse_grants(10)"), 2);
  equal("the plan goes back to the one before", await one(db, "back", "select plan_id from public.profiles where id = $1", [a]), "free");
  equal("a plan the admin changed meanwhile is left alone", await one(db, "left", "select plan_id from public.profiles where id = $1", [d]), "team");
  equal("each lapse is an event", await one(db, "lapse events", "select count(*)::int from public.growth_events where kind = 'grant_lapsed'"), 2);

  // Give to an account, and ending a grant.
  const give = await invite(db, { months: 1 });
  equal("an admin gives an invite to an existing account", await srvOne(db, "give", "select public.growth_admin_give_invite($1, $2)", [give.id, c]), "redeemed");
  equal("its sign up row gains the invite, the source stays", await one(db, "give row", "select source || ':' || (invite_id = $2) from public.growth_signups where user_id = $1", [c, give.id]), "organic:true");
  equal("ending the grant", await srvOne(db, "end", "select public.growth_end_grant($1, 'replaced')", [c]), true);
  equal("leaves the plan to the admin", await one(db, "end plan", "select plan_id from public.profiles where id = $1", [c]), "premium");

  // Opens.
  equal("an unknown code opens nothing", await srvOne(db, "open unknown", "select public.growth_invite_open('Zzzzzzzzzzzzzzzzzzzzzz', false)"), "unknown");
  const open = await invite(db, {});
  await srvOne(db, "open 1", "select public.growth_invite_open($1, false)", [open.code]);
  await srvOne(db, "open 2", "select public.growth_invite_open($1, false)", [open.code]);
  equal("Get started does not count as an open", await srvOne(db, "start", "select public.growth_invite_open($1, true)", [open.code]), "live");
  equal("two opens counted", await one(db, "opens", "select opens from public.growth_invites where id = $1", [open.id]), 2);
  equal("the welcome page reads its status", (await srv(db, "status", "select name, status from public.growth_invite_status($1)", [one1.code]))?.[0], { name: "Maya", status: "used_up" });
  equal("a typed code is told apart", await srv(db, "kinds", "select public.growth_code_kind($1) as a, public.growth_code_kind($2) as b, public.growth_code_kind('zzzzzzzz') as c", [open.code, one1.code]), [{ a: "invite_live", b: "invite_ended", c: "unknown" }]);
  await db.close();
}

// 7, 8 and 9: referral blocks, qualification, void and restore.
async function checkReferrals(bootDatabase, sql) {
  const db = await boot(bootDatabase, sql);
  const referrer = await user(db, 30);
  equal("a referral code is stored once", await refCode(db, referrer, "abcd2345"), "abcd2345");
  equal("and kept after", await refCode(db, referrer, "zzzz2345"), "abcd2345");
  const other = await user(db, 31);
  equal("a code another account holds answers null", await refCode(db, other, "abcd2345"), null);
  const code = "abcd2345";

  const block = async (n, o) => {
    const who = await user(db, n);
    await signUp(db, who, { referral: code, ...o });
    return one(db, `block ${n}`, "select coalesce(block_reason, status) from public.growth_referrals where referred_user_id = $1", [who]);
  };
  equal("the referrer's own account is blocked", await (async () => {
    await signUp(db, referrer, { referral: code });
    return one(db, "self", "select block_reason from public.growth_referrals where referred_user_id = $1", [referrer]);
  })(), "self_account");
  await db.query("delete from public.growth_referrals");
  await db.query("insert into public.trusted_devices (user_id, device_key) values ($1, $2)", [referrer, "a".repeat(32)]);
  equal("a device the referrer trusts is blocked", await block(40, { deviceKey: "a".repeat(32) }), "same_device");
  await db.query("insert into public.device_sign_ups (device_key, user_id) values ($1, $2)", ["b".repeat(32), referrer]);
  equal("a device the referrer signed up on is blocked", await block(41, { deviceKey: "b".repeat(32) }), "same_device");
  await db.query("insert into public.growth_installs (install_id, first_seen, user_id) values ($1, 'install', $2)", [INSTALL(9), referrer]);
  equal("the referrer's install is blocked", await block(42, { install: INSTALL(9) }), "same_install");
  await db.query("insert into public.security_events (kind, user_id, ip) values ('sign_in', $1, '203.0.113.9'), ('sign_in', $1, '2001:db8:1:2::5')", [referrer]);
  equal("the referrer's /24 is blocked", await block(43, { ip: "203.0.113.200" }), "same_network");
  equal("the referrer's IPv6 /48 is blocked", await block(44, { ip: "2001:db8:1:ffff::1" }), "same_network");
  equal("another /24 is not", await block(45, { ip: "203.0.114.9" }), "pending");
  await db.query("insert into public.security_events (kind, user_id, ip, created_at) values ('sign_in', $1, '198.51.100.7', now() - interval '31 days')", [referrer]);
  equal("an address older than 30 days is not", await block(46, { ip: "198.51.100.8" }), "pending");
  equal("a malformed address is skipped", await block(47, { ip: "not an address" }), "pending");
  await db.query("update public.profiles set status = 'suspended' where id = $1", [referrer]);
  equal("a suspended referrer is blocked", await block(48, {}), "referrer_inactive");
  await db.query("update public.profiles set status = 'active' where id = $1", [referrer]);
  equal("an unknown code is an event", await (async () => {
    const who = await user(db, 49);
    return (await signUp(db, who, { referral: "zzzz9999" }))?.referral;
  })(), "unknown");
  const both = await invite(db, { maxUses: 3 });
  const bothWho = await user(db, 50);
  const first = await signUp(db, bothWho, { invite: both.code, referral: code, utm: { source: "newsletter" } });
  equal("an invite and a referral both apply, the invite wins the source", first, { source: "invite", invite: "redeemed", referral: "pending" });
  // A retry after a first call that committed: the first answer, and nothing written.
  const trail = () => one(db, "trail", `select (select source || ':' || coalesce(invite_id::text, '-') || ':' || coalesce(utm_source, '-') from public.growth_signups where user_id = $1)
      || '|' || (select count(*) from public.growth_events where user_id = $1 and kind = 'signup_made')
      || '|' || (select uses from public.growth_invites where id = $2)
      || '|' || (select count(*) from public.growth_referrals where referred_user_id = $1)
      || '|' || (select count(*) from public.growth_events where user_id = $1)`, [bothWho, both.id]);
  const trailBefore = await trail();
  equal("a second growth_on_sign_up for one account answers the first result", await signUp(db, bothWho, { invite: both.code, referral: code }), first);
  equal("and changes nothing: the source, one signup_made, one use, one referral", await trail(), trailBefore);
  equal("even with other codes", await signUp(db, bothWho, {}), first);

  // 8. Qualify.
  const fresh = async (n, o = {}) => {
    const who = await user(db, n, o);
    await signUp(db, who, { referral: code });
    return who;
  };
  const statusOf = (who) => one(db, "status", "select status from public.growth_referrals where referred_user_id = $1", [who]);
  const balance = async () => Number(await one(db, "balance", "select coalesce(sum(amount_micros), 0) from public.growth_credit_ledger where user_id = $1", [referrer]));
  await db.query("delete from public.growth_credit_ledger");
  const x = await fresh(60);
  await device(db, x);
  equal("a device alone waits", await statusOf(x), "pending");
  await build(db, x);
  equal("device first then build rewards", await statusOf(x), "rewarded");
  equal("with $5", await balance(), 5_000_000);
  const y = await fresh(61);
  await build(db, y);
  equal("a build alone waits", await statusOf(y), "pending");
  await device(db, y);
  equal("build first then device rewards", await statusOf(y), "rewarded");
  await build(db, y);
  await device(db, y);
  equal("a second build and a second device change nothing", await balance(), 10_000_000);
  const late = await fresh(62);
  await db.query("update public.profiles set created_at = now() - interval '31 days' where id = $1", [late]);
  await device(db, late);
  await build(db, late);
  equal("a build at day 31 expires", await statusOf(late), "expired");
  const placeholder = await fresh(63, { email: "growth_63@users.coere.ai" });
  await device(db, placeholder);
  await build(db, placeholder);
  equal("a placeholder email waits", await statusOf(placeholder), "pending");

  // The 21st reward of a UTC month is capped; the first of the next month pays.
  await db.query("insert into public.growth_credit_ledger (user_id, amount_micros, reason) select $1, 5000000, 'referral_reward' from generate_series(1, 18)", [referrer]);
  const capped = await fresh(64);
  await device(db, capped);
  await build(db, capped);
  equal("the 21st reward of the month is capped", await statusOf(capped), "qualified");
  equal("with no ledger row", await balance(), 100_000_000);
  equal("and a capped event", await one(db, "capped", "select count(*)::int from public.growth_events where kind = 'referral_capped'"), 1);
  await db.query("update public.growth_credit_ledger set created_at = date_trunc('month', now()) - interval '1 day' where user_id = $1", [referrer]);
  const next = await fresh(65);
  await device(db, next);
  await build(db, next);
  equal("the first of the next month pays", await statusOf(next), "rewarded");

  // 9. Void and restore.
  const xId = Number(await one(db, "x id", "select id from public.growth_referrals where referred_user_id = $1", [x]));
  const before = await balance();
  const credit = async () => {
    const v = await srvOne(db, "credit view", "select public.growth_account_view($1)", [referrer]);
    return { earned: Number(v?.earnedMicros), balance: Number(v?.creditMicros) };
  };
  await db.query("insert into public.growth_credit_ledger (user_id, amount_micros, reason, note) values ($1, 2000000, 'admin_adjust', 'Goodwill')", [referrer]);
  const earnedBefore = (await credit()).earned;
  equal("credit earned counts referral rewards only; the balance is the whole ledger", await credit(), { earned: before, balance: before + 2_000_000 });
  equal("void of a rewarded referral", await srvOne(db, "void", "select public.growth_admin_void_referral($1, 'Same household')", [xId]), "voided");
  equal("takes $5 back", await balance(), before + 2_000_000 - 5_000_000);
  equal("from what was earned and from the balance", await credit(), { earned: earnedBefore - 5_000_000, balance: before + 2_000_000 - 5_000_000 });
  equal("a second void says already", await srvOne(db, "void again", "select public.growth_admin_void_referral($1, null)", [xId]), "already");
  equal("restore puts it back as rewarded", await srvOne(db, "restore", "select public.growth_admin_restore_referral($1)", [xId]), "rewarded");
  equal("and the balance is back", await balance(), before + 2_000_000);
  equal("and what was earned", await credit(), { earned: earnedBefore, balance: before + 2_000_000 });
  await db.query("delete from public.growth_credit_ledger where reason = 'admin_adjust'");
  equal("restore of a rewarded one is refused", await srvOne(db, "not restorable", "select public.growth_admin_restore_referral($1)", [xId]), "not_restorable");
  const blockedWho = await user(db, 70);
  await device(db, blockedWho);
  await signUp(db, blockedWho, { referral: code, deviceKey: "a".repeat(32) });
  await build(db, blockedWho);
  const blockedId = Number(await one(db, "blocked id", "select id from public.growth_referrals where referred_user_id = $1", [blockedWho]));
  equal("restore of a blocked one makes it pending and qualifies it", await srvOne(db, "restore blocked", "select public.growth_admin_restore_referral($1)", [blockedId]), "rewarded");
  equal("an unknown referral", await srvOne(db, "nf", "select public.growth_admin_void_referral(999999, null)"), "not_found");

  // The /account read.
  const view = await srvOne(db, "view", "select public.growth_account_view($1)", [referrer]);
  equal("the account view counts joined and qualified", [view?.code, view?.qualified, view?.creditMicros > 0], [code, 5, true]);
  await db.close();
}

// 10 and 11: measures and active days.
async function checkActivity(bootDatabase, sql) {
  const db = await boot(bootDatabase, sql);
  const a = await user(db, 80);
  const quiet = await user(db, 81);
  await db.query("update public.profiles set share_usage = false where id = $1", [quiet]);
  const hour = new Date(Math.floor(Date.now() / 3_600_000) * 3_600_000).toISOString();
  const m = (o) => ({ kind: "chat_save", hour, ai: "chatgpt", runs: 2, ms: 900, chars: 300, hist: [0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0], ...o });
  equal("measures are stored for a sharing account", await srvOne(db, "measures", "select public.record_app_measures($1, $2::jsonb, 20000)", [a, JSON.stringify([m(), m({ ai: "claude" })])]), 2);
  equal("and nothing for one that does not share", await srvOne(db, "quiet", "select public.record_app_measures($1, $2::jsonb, 20000)", [quiet, JSON.stringify([m()])]), 0);
  await srvOne(db, "again", "select public.record_app_measures($1, $2::jsonb, 20000)", [a, JSON.stringify([m({ hist: [0, 0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 0] })])]);
  equal("histograms add element by element", (await rows(db, "hist", "select hist::text as h, runs::int as r, ms::int as ms from public.activity_measure_daily where ai = 'chatgpt'"))?.[0], { h: "{0,0,2,2,0,0,0,0,0,0,0,0}", r: 4, ms: 1800 });
  equal("an entry past 20,000 runs a day is dropped whole", await srvOne(db, "cap", "select public.record_app_measures($1, $2::jsonb, 20000)", [a, JSON.stringify([m({ runs: 19995 })])]), 0);
  equal("a memory build stores no AI", await (async () => {
    await srvOne(db, "build m", "select public.record_app_measures($1, $2::jsonb, 20000)", [a, JSON.stringify([{ kind: "memory_build", hour, ai: "claude", runs: 1, ms: 60000, chats: 30, memories: 90, firstBuilds: 1 }])]);
    return one(db, "build ai", "select ai from public.activity_measure_daily where kind = 'memory_build'");
  })(), "");
  await db.query("delete from auth.users where id = $1", [a]);
  equal("a deleted account's rollup rows stay", await one(db, "kept", "select count(*)::int from public.activity_measure_daily"), 3);

  // 11. Active days, out of order and late, against a brute force count.
  const people = [await user(db, 82), await user(db, 83), await user(db, 84)];
  const days = [
    [0, "2026-10-05"], [0, "2026-10-01"], [1, "2026-10-03"], [0, "2026-10-20"], [2, "2026-11-02"], [1, "2026-09-25"], [2, "2026-10-04"], [0, "2026-10-02"],
  ];
  for (const [p, day] of days) {
    await db.query("insert into public.activity_daily_user (user_id, day, kind, ai, uses) values ($1, $2, 'extract_chat', '', 1), ($1, $2, 'transfer', 'claude', 2)", [people[p], day]);
  }
  equal("one row per account per day, whatever the kinds", await one(db, "days", "select count(*)::int from public.growth_active_days"), days.length);
  const brute = await rows(db, "brute", `
    with d as (select g::date as day from generate_series('2026-09-25'::date, '2026-12-05'::date, interval '1 day') g)
    select d.day::text,
      (select count(*) from public.growth_active_days a where a.day = d.day)::int as dau,
      (select count(distinct a.user_id) from public.growth_active_days a where a.day between d.day - 6 and d.day)::int as wau,
      (select count(distinct a.user_id) from public.growth_active_days a where a.day between d.day - 29 and d.day)::int as mau
    from d order by 1`);
  const levels = (from, to) => srv(db, "levels", "select day::text, dau::int, wau::int, mau::int from public.growth_active_levels($1, $2) order by day", [from, to]);
  equal("DAU, WAU and MAU match a brute force count", await levels("2026-09-25", "2026-12-05"), brute);
  equal("and a range that starts mid run reads the same days", await levels("2026-10-04", "2026-10-21"), brute?.filter((r) => r.day >= "2026-10-04" && r.day <= "2026-10-21"));

  // Delete my usage statistics, then active again on a day the deleted days covered: counted once, not twice.
  const back = await user(db, 85);
  await db.query("insert into public.activity_daily_user (user_id, day, kind, uses) values ($1, '2026-11-20', 'transfer', 1)", [back]);
  const day = async () => (await levels("2026-11-21", "2026-11-21"))?.[0];
  const before = await day();
  await db.query("delete from public.growth_active_days where user_id = $1", [back]);
  await db.query("delete from public.activity_daily_user where user_id = $1", [back]);
  equal("deleting usage statistics takes the person out of the figures at once", await day(), { ...before, wau: before.wau - 1, mau: before.mau - 1 });
  await db.query("insert into public.activity_daily_user (user_id, day, kind, uses) values ($1, '2026-11-20', 'transfer', 1)", [back]);
  equal("and active again on the same day counts them once", await day(), before);
  equal("on that day too: one account, never two", (await levels("2026-11-20", "2026-11-20"))?.[0], { day: "2026-11-20", dau: 1, wau: 1, mau: 2 });
  await db.query("insert into public.activity_daily_user (user_id, day, kind, uses) values ($1, '2026-11-21', 'transfer', 1)", [back]);
  equal("a second day in the same week and month adds them to DAU only", await day(), { ...before, dau: before.dau + 1 });
  await srv(db, "quiet events", "select public.record_app_events($1, null, $2::jsonb)", [quiet, JSON.stringify([{ kind: "extract_chat", count: 3 }])]);
  equal("an account that does not share gets no active day", await one(db, "quiet day", "select count(*)::int from public.growth_active_days where user_id = $1", [quiet]), 0);
  await db.close();
}

// 13. Upkeep, and installs.
async function checkUpkeep(bootDatabase, sql) {
  const db = await boot(bootDatabase, sql);
  equal("a new install ping is new", await srvOne(db, "ping", "select public.growth_install_ping($1, '1.2.0', 'en-US', 'install')", [INSTALL(1)]), true);
  equal("a second is not", await srvOne(db, "ping 2", "select public.growth_install_ping($1, '1.3.0', 'fr', 'install')", [INSTALL(1)]), false);
  equal("and keeps what came first", (await rows(db, "install row", "select version, lang, first_seen from public.growth_installs"))?.[0], { version: "1.2.0", lang: "en-us", first_seen: "install" });
  equal("a known install reads known", await srvOne(db, "state", "select public.growth_install_state($1)", [INSTALL(1)]), "known");
  // The sign up page passing on the id coere.hello named, then the extension's own ping landing.
  equal("an id the extension vouched for is new", await srvOne(db, "hello", "select public.growth_install_ping($1, '4.1.0', null, 'hello')", [INSTALL(5)]), true);
  equal("and reads known, with no ping time", (await rows(db, "hello row", "select first_seen, (pinged_at is null) as unpinged, public.growth_install_state(install_id) as state from public.growth_installs where install_id = $1", [INSTALL(5)]))?.[0], { first_seen: "hello", unpinged: true, state: "known" });
  equal("its own ping then makes it an install", await srvOne(db, "hello ping", "select public.growth_install_ping($1, '4.1.0', 'en', 'install')", [INSTALL(5)]), false);
  equal("counted once as an install", await one(db, "hello upgraded", "select first_seen || ':' || (pinged_at is not null) || ':' || (select count(*) from public.growth_events where install_id = $1 and kind = 'install') from public.growth_installs where install_id = $1", [INSTALL(5)]), "install:true:1");
  equal("an unknown one unknown", await srvOne(db, "state 2", "select public.growth_install_state($1)", [INSTALL(2)]), "unknown");
  equal("the goodbye page marks it removed", await srvOne(db, "bye", "select public.growth_install_uninstalled($1)", [INSTALL(1)]), "recorded");
  equal("once", await srvOne(db, "bye 2", "select public.growth_install_uninstalled($1)", [INSTALL(1)]), "already");
  equal("an unknown id is added", await srvOne(db, "bye 3", "select public.growth_install_uninstalled($1)", [INSTALL(3)]), "added");
  equal("then it reads uninstalled", await srvOne(db, "state 3", "select public.growth_install_state($1)", [INSTALL(1)]), "uninstalled");
  equal("a reason is taken", await srvOne(db, "reason", "select public.growth_install_reason($1, 'slow', '  It felt heavy  ')", [INSTALL(1)]), true);
  equal("and changed within the hour", await srvOne(db, "reason 2", "select public.growth_install_reason($1, 'privacy', '')", [INSTALL(1)]), true);
  equal("as the last answer", (await rows(db, "reason row", "select uninstall_reason, uninstall_note from public.growth_installs where install_id = $1", [INSTALL(1)]))?.[0], { uninstall_reason: "privacy", uninstall_note: null });
  await db.query("update public.growth_installs set reason_at = now() - interval '2 hours' where install_id = $1", [INSTALL(1)]);
  equal("not after", await srvOne(db, "reason 3", "select public.growth_install_reason($1, 'slow', null)", [INSTALL(1)]), false);
  equal("an unknown reason is refused", await srvOne(db, "reason 4", "select public.growth_install_reason($1, 'bored', null)", [INSTALL(3)]), false);

  const who = await user(db, 90);
  equal("an install links to an account once", await srvOne(db, "link", "select public.growth_install_link($1, $2)", [INSTALL(4), who]), true);
  const other = await user(db, 91);
  equal("and never moves", await srvOne(db, "link 2", "select public.growth_install_link($1, $2)", [INSTALL(4), other]), false);

  // Upkeep.
  const inv = await invite(db, { months: 1 });
  await srvOne(db, "redeem", "select public.growth_redeem_invite($1, $2, 'sign_up')", [inv.id, who]);
  await db.query("update public.growth_plan_grants set ends_at = now() - interval '1 hour' where user_id = $1", [who]);
  await refCode(db, who, "ffff2345");
  await signUp(db, other, { referral: "ffff2345" });
  await db.query("update public.profiles set created_at = now() - interval '40 days' where id = $1", [other]);
  await db.query("insert into public.growth_events (kind, created_at) values ('install', now() - interval '26 months')");
  await db.query("update public.growth_installs set uninstall_note = 'old', reason_at = now() - interval '13 months' where install_id = $1", [INSTALL(3)]);
  await db.query("insert into public.activity_measure_user_day (user_id, day, kind, runs) values ($1, current_date - 5, 'chat_save', 3)", [who]);
  await db.query("insert into public.growth_installs (install_id, first_seen, uninstalled_at) values ($1, 'install', now() - interval '26 months')", [INSTALL(8)]);
  const ran = await srvOne(db, "upkeep", "select public.growth_upkeep()");
  equal("the upkeep runs", [ran?.due, ran?.lapsed, ran?.expired, ran?.events, ran?.notes, ran?.measureCounters, ran?.installs], [true, 1, 1, 1, 1, 1, 1]);
  equal("once an hour", await srvOne(db, "upkeep 2", "select public.growth_upkeep()"), { due: false });
  equal("the lapsed grant puts the plan back", await one(db, "plan back", "select plan_id from public.profiles where id = $1", [who]), "free");
  equal("the old pending referral expired", await one(db, "expired", "select status from public.growth_referrals where referred_user_id = $1", [other]), "expired");
  await db.close();
}

// 12. The readers on a seeded world (docs/accounts.md 17 gives each figure).
async function checkReaders(bootDatabase, sql) {
  const db = await boot(bootDatabase, sql);
  const F = "2026-09-01";
  const T = "2026-11-30";
  const U = [];
  for (let n = 1; n <= 8; n++) U.push(await user(db, 100 + n));
  const [u1, u2, u3, u4, u5, u6, u7, u8] = U;
  const born = { [u1]: "2026-09-08", [u2]: "2026-09-08", [u3]: "2026-09-09", [u4]: "2026-09-10", [u5]: "2026-10-03", [u6]: "2026-10-04", [u7]: "2026-11-25", [u8]: "2026-08-20" };
  for (const [id, day] of Object.entries(born)) {
    await db.query("update public.profiles set created_at = $2::date + time '12:00', share_usage = $3 where id = $1", [id, day, [u1, u2, u3, u4].includes(id)]);
    await db.query("update public.growth_signups set created_at = $2::date + time '12:00' where user_id = $1", [id, day]);
  }
  await db.query("update public.growth_signups set source = 'invite' where user_id = $1", [u5]);
  await db.query("update public.growth_signups set source = 'referral' where user_id = $1", [u6]);
  await db.query("update public.growth_signups set utm_source = 'newsletter' where user_id = $1", [u7]);

  // Accounts over time: 90 before the range, then 10, 12 and 11, with 2 deleted in November.
  for (const [day, n, cost] of [["2026-08-15", 90, 0], ["2026-09-10", 10, 0], ["2026-10-10", 12, 0], ["2026-10-15", 0, 3_000_000], ["2026-11-10", 6, 0], ["2026-11-18", 2, 0], ["2026-11-25", 3, 0]]) {
    await db.query("insert into public.daily_totals (day, new_users, cost_micros) values ($1, $2, $3) on conflict (day) do update set new_users = excluded.new_users, cost_micros = excluded.cost_micros", [day, n, cost]);
  }
  await db.query("insert into public.security_events (kind, created_at) values ('account_deleted', '2026-11-20 10:00Z'), ('account_deleted', '2026-11-20 11:00Z')");

  // Active days.
  const active = [[u1, "2026-09-09"], [u1, "2026-09-15"], [u1, "2026-09-22"], [u1, "2026-10-08"], [u1, "2026-11-30"], [u2, "2026-09-09"], [u2, "2026-11-15"], [u4, "2026-09-30"]];
  for (const [id, day] of active) {
    await db.query("insert into public.activity_daily_user (user_id, day, kind, uses) values ($1, $2, 'extract_chat', $3)", [id, day, id === u2 && day === "2026-11-15" ? 3 : 2]);
  }

  // Devices, first builds and their costs.
  await device(db, u1, "2026-09-09T12:00Z");
  await device(db, u2, "2026-11-01T12:00Z");
  await device(db, u6, "2026-10-05T12:00Z");
  for (const [id, at, mark] of [[u1, "2026-09-10T12:00Z", 1_000_000], [u2, "2026-10-30T12:00Z", 2_000_000], [u6, "2026-10-06T12:00Z", 3_000_000]]) {
    await db.query("update public.profiles set first_build_at = $2, first_build_mark_micros = $3 where id = $1", [id, at, mark]);
  }

  // Invites, referrals, the ledger and growth events.
  await db.query(`insert into public.growth_invites (code, name, created_at, opens, uses) values
    ('AAAAAAAAAAAAAAAAAAAAA1', 'One', '2026-09-01 10:00Z', 2, 1), ('AAAAAAAAAAAAAAAAAAAAA2', 'Two', '2026-10-01 10:00Z', 1, 0),
    ('AAAAAAAAAAAAAAAAAAAAA3', 'Three', '2026-10-02 10:00Z', 0, 0)`);
  const r1 = Number((await db.query(`insert into public.growth_referrals (referrer_user_id, referred_user_id, code, status, created_at, qualified_at, rewarded_at)
    values ($1, $2, 'aaaa2345', 'rewarded', '2026-10-04 12:00Z', '2026-10-06 12:00Z', '2026-10-06 12:00Z') returning id`, [u1, u6])).rows[0].id);
  await db.query(`insert into public.growth_referrals (referrer_user_id, referred_user_id, code, status, block_reason, created_at)
    values ($1, $2, 'bbbb2345', 'blocked', 'same_network', '2026-11-25 12:00Z')`, [u8, u7]);
  await db.query(`insert into public.growth_credit_ledger (user_id, amount_micros, reason, referral_id, created_at) values
    ($1, 5000000, 'referral_reward', $2, '2026-10-06 12:00Z'), ($1, -5000000, 'referral_void', $2, '2026-10-20 12:00Z')`, [u1, r1]);
  await db.query(`insert into public.growth_events (kind, user_id, created_at) values
    ('referral_copied', $1, '2026-09-20Z'), ('referral_copied', $1, '2026-09-21Z'), ('referral_copied', $2, '2026-09-22Z'),
    ('referral_opened', $1, '2026-09-23Z'), ('referral_opened', $1, '2026-09-24Z'), ('referral_opened', $2, '2026-09-25Z'),
    ('signup_started', null, '2026-09-07Z'), ('signup_started', null, '2026-09-08Z'), ('signup_started', null, '2026-10-02Z')`, [u1, u8]);

  // Installs.
  await db.query(`insert into public.growth_installs (install_id, created_at, first_seen, user_id, uninstalled_at, uninstall_reason, uninstall_note, reason_at) values
    ($1, '2026-09-05 10:00Z', 'install', null, '2026-09-05 13:00Z', 'did_not_use', null, '2026-09-05 13:00Z'),
    ($2, '2026-09-05 10:00Z', 'install', null, '2026-09-10 10:00Z', 'did_not_use', 'Too busy', '2026-09-10 10:00Z'),
    ($3, '2026-09-05 10:00Z', 'install', $6, null, null, null, null),
    ($4, '2026-10-01 10:00Z', 'install', $7, '2026-11-05 10:00Z', 'privacy', null, '2026-11-05 10:00Z'),
    ($5, '2026-08-20 10:00Z', 'update', null, '2026-10-20 10:00Z', 'slow', 'It felt heavy', '2026-10-20 10:00Z')`,
    [INSTALL(11), INSTALL(12), INSTALL(13), INSTALL(14), INSTALL(15), u1, u2]);
  // Ids first heard of on the goodbye page (anyone can open it with any id): kept, never counted below.
  await db.query(`insert into public.growth_installs (install_id, created_at, first_seen, uninstalled_at, uninstall_reason, reason_at) values
    ($1, '2026-08-25 10:00Z', 'goodbye', '2026-08-25 10:00Z', null, null),
    ($2, '2026-10-12 10:00Z', 'goodbye', '2026-10-12 10:00Z', 'other', '2026-10-12 10:05Z'),
    ($3, '2026-11-03 10:00Z', 'goodbye', '2026-11-03 10:00Z', 'privacy', '2026-11-03 10:05Z')`, [INSTALL(16), INSTALL(17), INSTALL(18)]);

  // Site visits, activity and AI use.
  await db.query(`insert into public.site_visits (session_id, visitor_id, created_at, is_bot) values
    ('s1', 'v1', '2026-09-03Z', false), ('s2', 'v1', '2026-09-04Z', false), ('s3', 'v2', '2026-10-04Z', false), ('s4', 'v3', '2026-10-05Z', true)`);
  await db.query(`insert into public.activity_daily (day, kind, ai, uses, tokens_saved, tokens_sent) values
    ('2026-09-15', 'extract_chat', 'chatgpt', 10, 0, 0), ('2026-09-15', 'memory_built', '', 2, 0, 0),
    ('2026-09-15', 'context_import', 'claude', 3, 1504, 400), ('2026-09-15', 'transfer', 'claude', 1, 0, 50)`);
  await db.query("insert into public.usage_model_daily (day, model, input_tokens, output_tokens, cache_write_tokens, cache_read_tokens) values ('2026-09-20', 'claude-haiku-4-5', 100, 50, 10, 40)");
  await db.query(`insert into public.active_counts (grain, at, accounts) values ('day', '2026-11-30Z', 2), ('week', '2026-11-30Z', 3),
    ('month', '2026-11-01Z', 5), ('month', '2026-10-01Z', 4)`);
  await db.query(`insert into public.activity_measure_daily (day, kind, ai, runs, ms, chars, hist) values
    ('2026-09-20', 'chat_save', 'chatgpt', 4, 2000, 400, '{0,0,4,0,0,0,0,0,0,0,0,0}'),
    ('2026-09-20', 'chat_save', 'claude', 4, 6000, 400, '{0,0,0,4,0,0,0,0,0,0,0,0}')`);
  await db.query("insert into public.activity_measure_daily (day, kind, ai, runs, ms, chats, failures) values ('2026-09-21', 'extract_all', 'claude', 2, 10000, 20, 5)");

  const s = await srvOne(db, "summary", "select public.admin_growth_summary($1, $2)", [F, T]);
  equal("users total at the range end", s?.usersTotal, 121);
  equal("new users in the range", s?.newUsers, 33);
  equal("new user growth, week over week", [s?.week.newUsers, s?.week.previous, s?.week.growth], [3, 2, 0.5]);
  equal("user base growth, week over week", [s?.week.usersWeekAgo, s?.week.baseGrowth], [118, 0.025424]);
  equal("month over month: last full month", [s?.lastMonth.newUsers, s?.lastMonth.previous, s?.lastMonth.growth], [12, 10, 0.2]);
  equal("and this month against the same days", [s?.thisMonth.newUsers, s?.thisMonth.sameDaysLastMonth], [11, 12]);
  equal("compound monthly growth: 100 to 121 over 2 months is 10%", [s?.compound.start, s?.compound.end, s?.compound.months, s?.compound.rate], [100, 121, 2, 0.1]);
  equal("activation rate", [s?.activation.eligible, s?.activation.activated], [7, 2]);
  equal("invites", [s?.invites.created, s?.invites.opened, s?.invites.redeemed, s?.invites.redeemRate], [3, 2, 1, 0.5]);
  equal("referrals", s?.referrals, { viral: 0.011111, blocked: 1, rewards: 1, signups: 1, linkOpens: 3, qualified: 1, linksShared: 2, creditPaidMicros: 0 });
  equal("active at the range end", s?.active, { day: T, dau: 1, wau: 1, mau: 2, dauMau: 0.5 });
  equal("seen at the range end", s?.seen, { day: 2, week: 3, month: 5 });
  equal("usage", s?.usage, { transfers: 1, chatsSaved: 10, memoriesBuilt: 2, contextImports: 3 });
  equal("tokens and time saved", s?.tokens, { ai: 200, saved: 1504, original: 1904, aiCostMicros: 3000000, timeSavedSeconds: 360 });
  equal("cost per seen account in the last full month", [s?.costPerSeen.month, s?.costPerSeen.perSeenMicros], ["2026-10-01", 750000]);
  equal("average first build cost", [s?.firstBuildCost.accounts, s?.firstBuildCost.avgMicros], [3, 2000000]);

  const months = await srv(db, "series month", "select bucket::text as b, new_users::int as n, deleted::int as d, users_total::int as u, signups_invite::int + signups_referral::int as ir, signups_organic::int as o, installs::int as i, uninstalls::int as x, dau::int, wau::int, mau::int, chats_saved::int as c, time_saved_seconds::int as ts, credit_micros::int as cr from public.admin_growth_series($1, $2, 'month')", [F, T]);
  equal("the series by month", months, [
    { b: "2026-09-01", n: 10, d: 0, u: 100, ir: 0, o: 4, i: 3, x: 2, dau: 1, wau: 1, mau: 3, c: 10, ts: 360, cr: 0 },
    { b: "2026-10-01", n: 12, d: 0, u: 112, ir: 2, o: 0, i: 1, x: 1, dau: 0, wau: 0, mau: 1, c: 0, ts: 0, cr: 0 },
    { b: "2026-11-01", n: 11, d: 2, u: 121, ir: 0, o: 1, i: 0, x: 1, dau: 1, wau: 1, mau: 2, c: 0, ts: 0, cr: 0 },
  ]);
  equal("the series by day has a row a day", (await srv(db, "series day", "select count(*)::int as n from public.admin_growth_series($1, $2, 'day')", [F, T]))?.[0].n, 91);
  equal("the series by week starts on the Monday", (await srv(db, "series week", "select min(bucket)::text as b from public.admin_growth_series($1, $2, 'week')", [F, T]))?.[0].b, "2026-08-31");
  equal("sources", await srv(db, "sources", "select source, utm_source, signups::int as n from public.admin_growth_sources($1, $2)", [F, T]), [
    { source: "organic", utm_source: null, n: 4 }, { source: "invite", utm_source: null, n: 1 }, { source: "organic", utm_source: "newsletter", n: 1 }, { source: "referral", utm_source: null, n: 1 },
  ]);
  equal("the funnel", (await srv(db, "funnel", "select value::int as v from public.admin_growth_funnel($1, $2)", [F, T]))?.map((r) => r.v), [2, 4, 3, 7, 2, 2, 1]);
  const timings = await srv(db, "timings", "select kind, ai, runs::int, units::int, avg_ms::float as avg, p50_ms::float as p50, p90_ms::float as p90, failures::int as f from public.admin_growth_timings($1, $2)", [F, T]);
  equal("chat save timings, all AIs", timings?.find((r) => r.kind === "chat_save" && r.ai === "all"), { kind: "chat_save", ai: "all", runs: 8, units: 8, avg: 1000, p50: 500, p90: 900, f: 0 });
  equal("and for one AI", timings?.find((r) => r.kind === "chat_save" && r.ai === "chatgpt")?.p50, 375);
  equal("Extract all per chat", timings?.find((r) => r.kind === "extract_all" && r.ai === "all"), { kind: "extract_all", ai: "all", runs: 2, units: 20, avg: 500, p50: null, p90: null, f: 5 });
  equal("the referral list", (await srv(db, "referrals", "select status, referrer_username as a from public.admin_growth_referrals(null, null, 50)"))?.map((r) => r.status), ["blocked", "rewarded"]);
  equal("filtered by status", (await srv(db, "referrals blocked", "select count(*)::int as n from public.admin_growth_referrals('rewarded', null, 50)"))?.[0].n, 1);
  equal("the invite list", (await srv(db, "invites", "select name, status from public.admin_growth_invites()"))?.map((r) => `${r.name}:${r.status}`), ["Three:created", "Two:opened", "One:redeemed"]);

  const r = await srvOne(db, "retention", "select public.admin_retention_summary($1, $2)", [F, T]);
  equal("D1", r?.accounts.d1, { kept: 2, rate: 0.5, eligible: 4, keptAfter: 3, rateAfter: 0.75 });
  equal("D7", [r?.accounts.d7.kept, r?.accounts.d7.keptAfter], [1, 3]);
  equal("D30", [r?.accounts.d30.kept, r?.accounts.d30.keptAfter], [1, 2]);
  equal("install retention", [r?.installs.kept1.rate, r?.installs.kept7.rate, r?.installs.kept30.rate, r?.installs.withAccountRate], [0.75, 0.5, 0.5, 0.5]);
  equal("uninstalls", r?.uninstalls, { rate: 4, count: 4, withReason: 4, aliveAtStart: 1 });
  equal("churned, resurrected and the quick ratio", [r?.churned, r?.resurrected, r?.joins, r?.deleted, r?.quickRatio], [3, 2, 7, 2, 1.8]);
  equal("time to first memory", [r?.firstMemory.withBuild, r?.firstMemory.medianHours], [3, 48]);
  // Gone inactive means no active day in the last 30 days, so which accounts count depends on today.
  const cutoff = Date.now() - 31 * 86_400_000;
  const lives = [["2026-11-30", 83], ["2026-11-15", 68], ["2026-09-30", 20]].filter(([last]) => Date.parse(`${last}T00:00Z`) < cutoff).map(([, days]) => days);
  equal("lifetime of accounts gone inactive", [r?.lifetime.goneInactive, r?.lifetime.meanDays], [lives.length, Math.round((lives.reduce((a, b) => a + b, 0) / lives.length) * 100) / 100]);
  const cohorts = await srv(db, "cohorts", "select cohort::text as c, size::int as s, week_n as n, active::int as a from public.admin_retention_cohorts($1, $2, 3) where size > 0", [F, T]);
  equal("a cohort of 4 with 2, 1 and 1 active", cohorts, [{ c: "2026-09-07", s: 4, n: 0, a: 2 }, { c: "2026-09-07", s: 4, n: 1, a: 1 }, { c: "2026-09-07", s: 4, n: 2, a: 1 }]);
  const weekly = await srv(db, "weekly", "select week::text as w, went_inactive::int as gi, resurrected::int as rs, uninstalled::int as un, retained_users::int as rt, uses_per_retained::float as up from public.admin_retention_weekly($1, $2)", [F, T]);
  const wk = (w) => weekly?.find((x) => x.w === w);
  equal("went inactive by week", [wk("2026-10-05")?.gi, wk("2026-10-26")?.gi, wk("2026-11-02")?.gi], [1, 1, 1]);
  equal("came back by week", [wk("2026-11-09")?.rs, wk("2026-11-30")?.rs], [1, 1]);
  equal("an account's last install removed", wk("2026-11-02")?.un, 1);
  equal("usage per retained user", [wk("2026-11-09")?.rt, wk("2026-11-09")?.up, wk("2026-11-30")?.up], [1, 3, 2]);
  const inst = await srv(db, "weekly installs", "select week::text as w, installs::int as i, uninstalls::int as u, installs_alive::int as a from public.admin_retention_weekly($1, $2)", [F, T]);
  const iw = (w) => inst?.find((x) => x.w === w);
  equal("installs, removals and installs alive by week, goodbye only ids left out", [iw("2026-08-31"), iw("2026-09-07"), iw("2026-10-12"), iw("2026-11-02"), iw("2026-11-09")], [
    { w: "2026-08-31", i: 3, u: 1, a: 1 }, { w: "2026-09-07", i: 0, u: 1, a: 3 }, { w: "2026-10-12", i: 0, u: 0, a: 3 }, { w: "2026-11-02", i: 0, u: 1, a: 2 }, { w: "2026-11-09", i: 0, u: 0, a: 1 },
  ]);
  equal("reasons", await srv(db, "reasons", "select reason, uninstalls::int as n, with_note::int as w from public.admin_retention_reasons($1, $2)", [F, T]), [
    { reason: "did_not_use", n: 2, w: 1 }, { reason: "privacy", n: 1, w: 0 }, { reason: "slow", n: 1, w: 1 },
  ]);
  equal("the newest notes", (await srv(db, "notes", "select note from public.admin_retention_notes(20)"))?.map((x) => x.note), ["It felt heavy", "Too busy"]);

  // An empty range answers zeros, and no start reads from the first account's day.
  const empty = await srvOne(db, "empty", "select public.admin_growth_summary('2026-01-01', '2026-01-31')");
  equal("an empty range answers zeros", [empty?.newUsers, empty?.usersTotal, empty?.invites.created, empty?.tokens.ai], [0, 0, 0, 0]);
  equal("its funnel is zeros", (await srv(db, "empty funnel", "select sum(value)::int as n from public.admin_growth_funnel('2026-01-01', '2026-01-31')"))?.[0].n, 0);
  equal("its retention is empty, not an error", (await srvOne(db, "empty retention", "select public.admin_retention_summary('2026-01-01', '2026-01-31')"))?.accounts.d1.eligible, 0);
  equal("no start reads from the first account's day", (await srvOne(db, "from null", "select public.admin_growth_summary(null, $1)", [T]))?.from, "2026-08-20");
  equal("time saved: 317.33 tokens is a minute", Number(await srvOne(db, "time", "select public.growth_time_saved_seconds(238 * 4 / 3.0)")), 60);

  // Original context: the measured source tokens where the measures cover every import of the day and AI, else saved plus sent.
  await db.query(`insert into public.activity_daily (day, kind, ai, uses, tokens_saved, tokens_sent) values
    ('2026-10-15', 'context_import', 'chatgpt', 2, 0, 900), ('2026-10-15', 'context_import', 'claude', 1, 300, 100),
    ('2026-10-16', 'context_import', 'claude', 3, 10, 20)`);
  await db.query(`insert into public.activity_measure_daily (day, kind, ai, runs, source_tokens, injected_tokens) values
    ('2026-10-15', 'context_import', 'chatgpt', 2, 600, 900), ('2026-10-16', 'context_import', 'claude', 1, 999, 5)`);
  const orig = await srv(db, "original", "select bucket::text as b, original_tokens::int as o, time_saved_seconds::int as ts from public.admin_growth_series('2026-10-15', '2026-10-16', 'day')");
  equal("original tokens per day: measured where covered, else saved plus sent", orig, [
    { b: "2026-10-15", o: 600 + 400, ts: Math.round((1000 * 45) / 238) }, { b: "2026-10-16", o: 30, ts: Math.round((30 * 45) / 238) },
  ]);
  equal("the summary adds up the same", (await srvOne(db, "summary original", "select public.admin_growth_summary('2026-10-15', '2026-10-16')"))?.tokens.original, 1030);
  await db.close();
}

// The per account ceiling lives in spend_cap_refusal, which this migration
// replaces. The combined file of migrations 1 to 13 puts the old one back
// (docs/launch.md says never to run it again); this one run again fixes it.
async function checkCeilingKept(bootDatabase, sql) {
  const db = await boot(bootDatabase, sql);
  const reads = async () => /account_ceiling_micros/.test(await one(db, "spend_cap_refusal body", "select pg_get_functiondef('public.spend_cap_refusal(uuid, bigint)'::regprocedure)"));
  const ok = await reads();
  if (!ok) console.warn("WARN spend_cap_refusal does not call account_ceiling_micros: an invite's raised ceiling is not honoured. Run 20261210000000_growth.sql again.");
  check("spend_cap_refusal reads the account's own ceiling (account_ceiling_micros)", ok);
  for (const file of sql.slice(0, 13)) await db.exec(file);
  check("running migrations 1 to 13 again puts the site wide ceiling back, as docs/launch.md warns", !(await reads()));
  await db.exec(sql[13]);
  check("and running the growth migration again restores the account's ceiling", await reads());
  await db.close();
}

export async function checkGrowth(bootDatabase, sql) {
  await checkCeilingKept(bootDatabase, sql);
  await checkShape(bootDatabase, sql);
  await checkCeiling(bootDatabase, sql);
  await checkRedeem(bootDatabase, sql);
  await checkReferrals(bootDatabase, sql);
  await checkActivity(bootDatabase, sql);
  await checkUpkeep(bootDatabase, sql);
  await checkReaders(bootDatabase, sql);
}
