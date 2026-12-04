// node scripts/db/check-reset-test-accounts.mjs [path to migration 15]
//
// Proves the one time script scripts/db/one-off/coere-reset-test-accounts.sql
// on PGlite. It is not part of npm run db:check: the script runs once on the
// live site and this check exists to show it is right before that.
//
// It runs every migration, seeds 5 accounts with rows in every table tied to
// an account (through the same functions the site calls where it can), plus
// invites with redemptions, spend, installs, events, Storage files and the
// tables that must be kept. Then it runs the script and checks that no row
// names an account, the figures are gone, the kept tables are untouched,
// the invites have their uses back and the admin readers answer zero. A
// second run must change nothing, and with 6 accounts the guard must refuse
// and leave every row as it was.
//
// The optional argument replaces the repository's migration 15 with another
// copy, to check a version of it that is not pushed yet.

import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { bootDatabase, check, equal, failureCount, one, passCount, rows } from "./harness.mjs";

const MIGRATIONS = ["20261103000000_coere.sql", "20261124000000_build_lane_holds.sql", "20261125000000_proxy_settle.sql", "20261126000000_call_replay.sql", "20261126100000_activity.sql", "20261126300000_admin_people.sql", "20261201000000_share_usage_readers.sql", "20261202000000_admin_peak_last_hour.sql", "20261203000000_security_core.sql", "20261203100000_email_auth.sql", "20261203200000_spend_cap.sql", "20261203300000_admin_readers.sql", "20261204000000_audit_fixes.sql", "20261210000000_growth.sql", "20261211000000_admin_round.sql"];
const SCRIPT = fileURLToPath(new URL("./one-off/coere-reset-test-accounts.sql", import.meta.url));
const GUARD = "More than 5 accounts exist; a real person may have signed up. Nothing was changed.";

const ID = (n) => `00000000-0000-4000-8000-0000000c${String(n).padStart(4, "0")}`;
const INSTALL = (n) => `0193a9a2-7c41-7d3e-9b1a-${String(n).padStart(12, "0")}`;
const EMAIL = (n) => `Tester${n}@Example.com`;
const HASH = "a".repeat(64);
const KEY = (n) => String(n).repeat(32).slice(0, 32);

async function boot(sql) {
  const db = await bootDatabase();
  for (const file of sql) await db.exec(file);
  return db;
}

const q = (db, name, sql, params = []) => rows(db, `seed: ${name}`, sql, params);
const hasTable = async (db, t) => (await one(db, `has ${t}`, "select to_regclass($1) is not null", [`public.${t}`])) === true;

// Every table, as one hash and a count, so a change anywhere shows.
async function dump(db) {
  const tables = (await db.query(
    `select n.nspname || '.' || c.relname as t from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where c.relkind = 'r' and n.nspname in ('public', 'auth', 'storage') order by 1`,
  )).rows.map((r) => r.t);
  const out = {};
  for (const t of tables) {
    const r = (await db.query(`select count(*)::int as n, coalesce(md5(string_agg(x::text, E'\\n' order by x::text)), '') as h from ${t} x`)).rows[0];
    out[t] = `${r.n}:${r.h}`;
  }
  return out;
}

// Runs the script as the SQL editor would: the whole file in one go. Answers
// the report table it ends with, or the error.
async function runScript(db, script) {
  try {
    const results = await db.exec(script);
    const report = results.find((r) => r.fields?.map((f) => f.name).join(",") === "what,name,n");
    return { report: report?.rows ?? null };
  } catch (error) {
    await db.exec("rollback").catch(() => {});
    return { error: error.message };
  }
}

async function seedAccount(db, n) {
  const id = ID(n);
  await q(db, `account ${n}`, "insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at) values ($1, $2, $3::jsonb, now())", [
    id, EMAIL(n), JSON.stringify({ username: `tester_${n}` }),
  ]);
  const device = (await q(db, `device ${n}`, "insert into public.devices (user_id, name, token_hash, token_hint) values ($1, 'Chrome', $2, 'abcd') returning id::text as id", [id, `${HASH.slice(0, 60)}${String(n).padStart(4, "0")}`]))?.[0]?.id ?? null;
  await q(db, `device code ${n}`, "insert into public.device_codes (code_hash, user_id, challenge, extension_id, device_name, expires_at) values ($1, $2, $3, 'ext', 'Chrome', now() + interval '5 minutes')", [`${HASH.slice(0, 63)}${n}`, id, HASH]);
  await q(db, `usage ${n}`, "select public.record_usage($1, $2, 'message', 'claude-haiku-4-5', 100, 20, 0, 0, $3, 200, 900, $4)", [id, device, 1000 * n, `req_${n}`]);
  const hold = (await q(db, `hold ${n}`, "select hold_id::text as id from public.reserve_spend($1, 5000, 360, true)", [id]))?.[0]?.id ?? null;
  await q(db, `batch ${n}`, "select public.store_batch($1, $2, $3, $4, 1, 4000)", [hold, `msgbatch_reset_${n}`, id, device]);
  await q(db, `hold kept open ${n}`, "select * from public.reserve_spend($1, 3000, 360, false)", [id]);
  await q(db, `replay ${n}`, "select * from public.call_replay_begin($1, $2, $3, $4)", [id, device, `key_${n}_${"x".repeat(37)}`, HASH]);
  await q(db, `events ${n}`, "select public.record_app_events($1, $2, $3::jsonb)", [id, device, JSON.stringify([
    { kind: "extract_chat", count: 3, ai: "chatgpt" }, { kind: "memory_built", count: 1 }, { kind: "context_import", count: 2, ai: "claude", tokensSaved: 500, tokensSent: 200 },
  ])]);
  const hour = new Date(Math.floor(Date.now() / 3_600_000) * 3_600_000).toISOString();
  await q(db, `measures ${n}`, "select public.record_app_measures($1, $2::jsonb, 20000)", [id, JSON.stringify([
    { kind: "chat_save", hour, ai: "chatgpt", runs: 2, ms: 900, chars: 300, hist: [0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  ])]);
  await q(db, `seen ${n}`, "update public.profiles set last_seen_at = now(), first_build_at = now(), first_build_mark_micros = 1000, memory_sync = true where id = $1", [id]);
  await q(db, `memory file ${n}`, `insert into public.memory_files (user_id, object_path, index_path, bytes, index_bytes, digest, format_version, generator_version, memories, entities, links, chats, device_id)
    values ($1::uuid, $1::text || '/memory.coere', $1::text || '/index.json', 2048, 512, $2, '1', '1', 10, 5, 3, 4, $3)`, [id, HASH, device]);
  await q(db, `memory totals ${n}`, "select public.set_memory_totals($1)", [id]);
  await q(db, `settings ${n}`, "insert into public.user_settings (user_id, settings) values ($1, '{\"theme\":\"dark\"}')", [id]);
  for (const name of ["memory.coere", "index.json", "incoming/staged.coere"]) {
    await q(db, `file ${n} ${name}`, "insert into storage.objects (bucket_id, name, metadata) values ('memory', $1, '{\"size\": 100}')", [`${id}/${name}`]);
  }
  await q(db, `trusted ${n}`, "select public.device_trust($1, $2)", [id, KEY(n)]);
  await q(db, `device sign up ${n}`, "select public.device_sign_up_claim($1, $2, false)", [`d${KEY(n)}`.slice(0, 32), id]);
  await q(db, `email code ${n}`, "select public.auth_code_start(gen_random_uuid(), 'sign_in', $1, $2, $3, 10)", [KEY(n + 1), id, HASH]);
  await q(db, `email log ${n}`, "insert into public.email_log (kind, to_address, user_id, provider_id) values ('sign_up_code', $1, $2, $3)", [EMAIL(n).toLowerCase(), id, `re_${n}`]);
  await q(db, `security ${n}`, "insert into public.security_events (kind, user_id, ip_hash) values ('sign_in', $1, 'h'), ('device_connected', $1, 'h')", [id]);
  await q(db, `install ${n}`, "select public.growth_install_ping($1, '1.2.0', 'en', 'install')", [INSTALL(n)]);
  await q(db, `install link ${n}`, "select public.growth_install_link($1, $2)", [INSTALL(n), id]);
  await q(db, `growth event ${n}`, "select public.growth_event('referral_copied', $1, null, null, null, null)", [id]);
  return { id, device };
}

async function invite(db, code, o = {}) {
  const r = await q(db, `invite ${code}`, `insert into public.growth_invites (code, name, max_uses, opens, created_at, expires_at)
    values ($1, 'Friend', $2, $3, now() - interval '10 days', now() + interval '30 days') returning id`, [code, o.maxUses ?? 1, o.opens ?? 0]);
  return Number(r?.[0]?.id);
}

// The world: 5 accounts, one more that was deleted before through the app,
// and the rows the script must keep.
async function seedWorld(db, accounts = 5) {
  const ids = [];
  for (let n = 1; n <= accounts; n++) ids.push((await seedAccount(db, n)).id);
  const [u1, u2, u3, u4, u5] = ids;

  // An account deleted earlier through the app: its links went empty, its
  // sign up stayed in daily_totals and an account_deleted event was written.
  const old = ID(99);
  await q(db, "old account", "insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at) values ($1, 'old@example.com', '{\"username\":\"old_one\"}', now())", [old]);
  await q(db, "old device sign up", "select public.device_sign_up_claim($1, $2, false)", ["e".repeat(32), old]);
  const oldInvite = await invite(db, "OldInviteAAAAAAAAAAAA1");
  await q(db, "old redeem", "select public.growth_redeem_invite($1, $2, 'sign_up')", [oldInvite, old]);
  await q(db, "old app event", "select public.record_app_events($1, null, '[{\"kind\":\"extract_chat\",\"count\":1}]'::jsonb)", [old]);
  await q(db, "old delete", "delete from auth.users where id = $1", [old]);
  await q(db, "old delete event", "insert into public.security_events (kind, route) values ('account_deleted', '/account')");

  // An organization of u1 with u2 a member and u3 invited, and its files.
  const org = (await q(db, "organization", "select public.create_organization('Test Org', 'test-org', $1, 'free')::text as id", [u1]))?.[0]?.id;
  if (u2) await q(db, "member", "insert into public.org_members (org_id, user_id, role) values ($1, $2, 'member')", [org, u2]);
  if (u3) await q(db, "org invite", "insert into public.org_invites (org_id, user_id, role, invited_by, expires_at) values ($1, $2, 'member', $3, now() + interval '7 days')", [org, u3, u1]);
  await q(db, "org memory", "insert into public.org_memory (org_id, index_path, index_bytes) values ($1::uuid, 'org/' || $1::text || '/index.json', 10) on conflict do nothing", [org]);
  await q(db, "org totals", "select public.set_org_memory_totals($1)", [org]);
  await q(db, "org event", "insert into public.security_events (kind, user_id, org_id) values ('org_created', $1, $2)", [u1, org]);
  for (const name of ["index.json", `members/${u1}.json`]) {
    await q(db, `org file ${name}`, "insert into storage.objects (bucket_id, name, metadata) values ('memory', $1, '{\"size\": 50}')", [`org/${org}/${name}`]);
  }

  // Invites: one use redeemed, three uses with two redeemed, one redeemed
  // then revoked, one redeemed then expired, and one only opened.
  const one1 = await invite(db, "InviteOneAAAAAAAAAAAA1");
  const three = await invite(db, "InviteThreeAAAAAAAAAA1", { maxUses: 3 });
  const revoked = await invite(db, "InviteRevokedAAAAAAAA1");
  const expired = await invite(db, "InviteExpiredAAAAAAAA1");
  const opened = await invite(db, "InviteOpenedAAAAAAAAA1", { opens: 2 });
  if (u1) await q(db, "redeem 1", "select public.growth_redeem_invite($1, $2, 'sign_up')", [one1, u1]);
  if (u2) await q(db, "redeem 2", "select public.growth_redeem_invite($1, $2, 'sign_up')", [three, u2]);
  if (u3) await q(db, "redeem 3", "select public.growth_admin_give_invite($1, $2)", [three, u3]);
  if (u4) await q(db, "redeem 4", "select public.growth_redeem_invite($1, $2, 'sign_up')", [revoked, u4]);
  if (u5) await q(db, "redeem 5", "select public.growth_redeem_invite($1, $2, 'sign_up')", [expired, u5]);
  await q(db, "revoke", "update public.growth_invites set revoked_at = now() where id = $1", [revoked]);
  await q(db, "expire", "update public.growth_invites set expires_at = now() - interval '1 day' where id = $1", [expired]);
  await q(db, "invite opened", "select public.growth_invite_open($1, false)", ["InviteOpenedAAAAAAAAA1"]);
  // A sign up that died while invite only held a use of an invite.
  if (await hasTable(db, "growth_invite_holds")) await q(db, "invite hold", "select public.growth_invite_claim($1, '40000000-0000-4000-8000-000000000001')", ["InviteThreeAAAAAAAAAA1"]);

  // Referrals and credit.
  if (u1 && u2) {
    await q(db, "referral code", "select public.growth_referral_code($1, 'tester1x')", [u1]);
    const ref = (await q(db, "referral", "insert into public.growth_referrals (referrer_user_id, referred_user_id, code, status, qualified_at, rewarded_at) values ($1, $2, 'tester1x', 'rewarded', now(), now()) returning id", [u1, u2]))?.[0]?.id;
    await q(db, "credit", "insert into public.growth_credit_ledger (user_id, amount_micros, reason, referral_id) values ($1, 5000000, 'referral_reward', $2)", [u1, ref]);
  }

  // Anonymous figures the funnel counts, an install no account linked, and a past day.
  await q(db, "anonymous growth events", "select public.growth_event('signup_started', null, null, null, null, null)");
  await q(db, "unlinked install", "select public.growth_install_ping($1, '1.2.0', 'en', 'install')", [INSTALL(50)]);
  await q(db, "uninstall", "update public.growth_installs set uninstalled_at = now(), uninstall_reason = 'did_not_use', uninstall_note = 'test', reason_at = now() where install_id = $1", [INSTALL(50)]);
  await q(db, "past sign ups", "insert into public.daily_totals (day, new_users, chats) values (current_date - 40, 2, 7)");
  await q(db, "past spend", "insert into public.daily_totals (day, requests, input_tokens, cost_micros, new_users) values (current_date - 20, 4, 400, 90000, 1)");
  await q(db, "past active count", "insert into public.active_counts (grain, at, accounts) values ('month', date_trunc('month', now() - interval '40 days'), 3) on conflict do nothing");

  // Rows that must be kept.
  await q(db, "unlinked code", "select public.auth_code_start(gen_random_uuid(), 'sign_up', $1, null, $2, 10)", [KEY(8), HASH]);
  await q(db, "other email", "insert into public.email_log (kind, to_address) values ('admin_check', 'owner@coere.example')");
  await q(db, "anonymous security", "insert into public.security_events (kind, ip_hash, route) values ('blocked_request', 'hh', '/wp-admin'), ('sign_in_failed', 'hh', '/sign-in')");
  await q(db, "block", "insert into public.ip_blocks (target, source, reason) values ('203.0.113.7/32', 'manual', 'test')");
  await q(db, "lift", "insert into public.security_lifts (kind, key_hash, label, reason, expires_at) values ('ip', $1, 'office', 'test', now() + interval '1 day')", [HASH]);
  await q(db, "limit", "select public.rate_limit_hit('sign_in.ip', $1, 10, 60, 1)", [KEY(7)]);
  await q(db, "setting", "insert into public.site_settings (key, value) values ('signup.invite_only', '{\"on\": true}') on conflict do nothing");
  await q(db, "waitlist", "insert into public.developer_waitlist (email, source) values ('dev@example.com', 'site')");
  await q(db, "interest", "insert into public.product_interest (email, product, source) values ('fan@example.com', 'connect', 'install')");
  await q(db, "visit", "insert into public.site_visits (session_id, visitor_id, path, created_at, is_bot) values ('s1', 'v1', '/', now(), false)");
  await q(db, "site event", "insert into public.site_events (session_id, visitor_id, path, kind, label) values ('s1', 'v1', '/', 'cta', 'Install')");
  await q(db, "template", "insert into public.email_templates (id, name, subject, preheader, html) values (gen_random_uuid(), 'Early users', 'Hello', 'Hi', '<p>Hi</p>')");
  const campaign = (await q(db, "campaign", `insert into public.email_campaigns (id, name, subject, html, text_body, audience_label, from_address, recipients)
    values (gen_random_uuid(), 'Early users', 'Hello', '<p>Hi</p>', 'Hi', 'Everyone', 'hello@coere.ai', 2) returning id::text as id`))?.[0]?.id;
  await q(db, "recipients", "insert into public.email_campaign_recipients (campaign_id, email, user_id, first_name) values ($1, $2, $3, 'T'), ($1, 'sam@example.com', null, null)", [campaign, EMAIL(1).toLowerCase(), u1]);
  await q(db, "campaign email", "insert into public.email_log (kind, to_address, user_id, campaign_id) values ('campaign', $1, $2, $3)", [EMAIL(1).toLowerCase(), u1, campaign]);
  await q(db, "suppression", "insert into public.email_suppressions (email, reason, campaign_id) values ('gone@example.com', 'unsubscribed', $1)", [campaign]);
  if (await hasTable(db, "contact_requests")) {
    await q(db, "contact", "insert into public.contact_requests (name, email, message) values ('Maya', 'maya@fernhill.example', 'Hi')");
    await q(db, "access", "select public.access_request_add('Ana', 'ana@fernhill.example', 'Fernhill', 'Notes', null)");
    await q(db, "access approved", "update public.access_requests set status = 'approved', decided_at = now(), decided_by = 'panel', invite_id = $1", [opened]);
    await q(db, "application", `insert into public.job_applications (role, name, email, why, resume_path, resume_type, resume_bytes, consent_at)
      values ('software-engineer-intern', 'Li', 'li@fernhill.example', 'Because', '0123456789abcdef0123456789abcdef.pdf', 'application/pdf', 1000, now())`);
    await q(db, "resume file", "insert into storage.objects (bucket_id, name, metadata) values ('resumes', '0123456789abcdef0123456789abcdef.pdf', '{\"size\": 1000}')");
  }
  return { ids, org, invites: { one1, three, revoked, expired, opened, oldInvite } };
}

// The tables that must hold no row at all afterwards.
const EMPTY = [
  "auth.users", "public.profiles", "public.devices", "public.device_codes", "public.trusted_devices", "public.call_replay", "public.memory_files",
  "public.user_settings", "public.user_totals", "public.usage_daily", "public.usage_monthly", "public.spend_holds", "public.ai_batches",
  "public.activity_daily", "public.activity_hourly", "public.activity_daily_user", "public.activity_user_hours", "public.activity_measure_daily",
  "public.activity_measure_user_day", "public.active_counts", "public.growth_active_days", "public.growth_signups", "public.growth_events",
  "public.growth_installs", "public.app_events", "public.growth_plan_grants", "public.growth_invite_redemptions", "public.growth_referral_codes",
  "public.growth_referrals", "public.growth_credit_ledger", "public.organizations", "public.org_members", "public.org_invites",
  "public.org_memory", "public.org_totals", "public.device_sign_ups", "public.growth_invite_holds",
];

// The tables that must come through byte for byte.
const KEPT = [
  "public.plans", "public.site_settings", "public.ip_blocks", "public.security_lifts", "public.security_secret", "public.security_upkeep",
  "public.security_event_kinds", "public.rate_limits", "public.sign_up_attempts", "public.email_templates", "public.email_campaigns",
  "public.email_suppressions", "public.product_interest", "public.developer_waitlist", "public.site_visits", "public.site_events",
  "public.site_section_views", "public.usage_model_daily", "public.ai_hourly", "public.first_build_daily", "public.growth_upkeep_state",
  "storage.objects", "storage.buckets", "public.contact_requests", "public.access_requests", "public.job_applications", "public.requests_upkeep_state",
];

const tableCount = (db, t) => one(db, `count ${t}`, `select count(*)::int from ${t}`);

async function readers(db) {
  const F = "now()::date - 60";
  const T = "now()::date";
  const r = async (name, sql) => (await rows(db, name, sql)) ?? [];
  return {
    people: await r("people", "select * from public.admin_people('chats', 'all', '', 50, null, null, null)"),
    levels: (await r("levels", "select accounts::int, organizations::int, suspended::int, live_devices::int, memories::int, chats::int from public.admin_levels()"))[0],
    totals: (await r("totals", `select accounts::int, sharing::int, active_today::int, active_7d::int, active_30d::int, sign_ups::int, chats_saved::int,
      memory_sent::int, tokens_sent::int, tokens_saved::int, ai_requests::int, ai_tokens::int, ai_cost_micros::int from public.admin_activity_totals(${F}, ${T})`))[0],
    days: (await r("days", `select sum(active_accounts)::int as active, sum(sign_ups)::int as sign_ups, sum(chats_saved)::int as chats, sum(ai_cost_micros)::int as cost
      from public.admin_activity_days(${F}, ${T})`))[0],
    breakdown: await r("breakdown", `select * from public.admin_activity_breakdown(${F}, ${T}, 'day')`),
    summary: (await r("summary", `select public.admin_growth_summary(${F}, ${T}) as s`))[0]?.s,
    series: (await r("series", `select sum(new_users)::int as new_users, sum(deleted)::int as deleted, max(users_total)::int as users,
      sum(signups_invite + signups_referral + signups_organic)::int as signups, sum(installs)::int as installs, sum(uninstalls)::int as uninstalls,
      max(dau)::int as dau, max(mau)::int as mau, max(seen)::int as seen, sum(chats_saved)::int as chats, sum(credit_micros)::int as credit,
      sum(ai_cost_micros)::int as cost from public.admin_growth_series(${F}, ${T}, 'day')`))[0],
    sources: await r("sources", `select * from public.admin_growth_sources(${F}, ${T})`),
    funnel: await r("funnel", `select name, value::int as value from public.admin_growth_funnel(${F}, ${T})`),
    timings: await r("timings", `select * from public.admin_growth_timings(${F}, ${T})`),
    referrals: await r("referrals", "select * from public.admin_growth_referrals(null, null, 50)"),
    invites: await r("invites", "select code, uses, opens, status, redemptions from public.admin_growth_invites() order by code"),
    retention: (await r("retention", `select public.admin_retention_summary(${F}, ${T}) as s`))[0]?.s,
    cohorts: (await r("cohorts", `select coalesce(sum(size), 0)::int as size, coalesce(sum(active), 0)::int as active from public.admin_retention_cohorts(${F}, ${T}, 12)`))[0],
    weekly: (await r("weekly", `select sum(joins)::int as joins, sum(deleted)::int as deleted, sum(uninstalled)::int as uninstalled, sum(went_inactive)::int as inactive,
      sum(retained_users)::int as retained, sum(installs)::int as installs, sum(uninstalls)::int as uninstalls from public.admin_retention_weekly(${F}, ${T})`))[0],
    reasons: await r("reasons", `select * from public.admin_retention_reasons(${F}, ${T})`),
    notes: await r("notes", "select * from public.admin_retention_notes(50)"),
    top: await r("top", `select * from public.admin_top_accounts(${F}, 50)`),
    byModel: await r("by model", `select model, requests::int, cost_micros::int from public.admin_usage_by_model(${F}) order by model`),
    byKind: await r("by kind", `select kind, requests::int, cost_micros::int from public.admin_usage_by_kind(${F}) order by kind`),
  };
}

async function checkReset(sql, script) {
  const db = await boot(sql);
  const world = await seedWorld(db);
  const before = await dump(db);
  const was = await readers(db);
  check("the seed made 5 accounts", (await tableCount(db, "auth.users")) === 5);
  for (const t of EMPTY) if (t !== "public.growth_invite_holds" || (await hasTable(db, "growth_invite_holds"))) check(`the seed put rows in ${t}`, (await tableCount(db, t)) > 0);
  // 5 accounts, the one deleted before (made and deleted, so 0), and 3 sign ups on past days.
  check("the seed shows users on the Growth page", Number(was.summary?.usersTotal) === 8, JSON.stringify(was.summary?.usersTotal));
  const costBefore = await rows(db, "cost before", "select count(*)::int as n, sum(cost_micros)::int as cost from public.usage_events");
  const dailyCostBefore = await rows(db, "daily cost before", "select sum(requests)::int as r, sum(input_tokens)::int as i, sum(cost_micros)::int as c from public.daily_totals");
  const invitesBefore = await rows(db, "invites before", "select id, code, name, plan_id, max_uses, opens, expires_at, revoked_at, created_at from public.growth_invites order by id");

  const first = await runScript(db, script);
  check("the script runs", !first.error, first.error);
  const report = first.report ?? [];
  const deleted = Object.fromEntries(report.filter((r) => r.what === "rows deleted").map((r) => [r.name, Number(r.n)]));
  equal("the report counts the accounts", deleted["auth.users"], 5);
  equal("and the profiles", deleted["public.profiles"], 5);
  equal("and the redemptions, the old one included", deleted["public.growth_invite_redemptions"], 6);
  check("the report names no email or person", !JSON.stringify(report).includes("@") && !/tester_|Tester/.test(JSON.stringify(report)));
  const files = report.filter((r) => r.what.startsWith("files to delete"));
  equal("the report lists each account folder and the organization folder", files.map((r) => [r.name, Number(r.n)]), [
    ...world.ids.map((id) => [`${id}/`, 3]).sort(), [`org/${world.org}/`, 2],
  ].sort((a, b) => a[0].localeCompare(b[0])));
  check("and only the memory bucket", files.every((r) => r.what === "files to delete in Storage, bucket memory"));

  for (const t of EMPTY) if (t !== "public.growth_invite_holds" || (await hasTable(db, "growth_invite_holds"))) equal(`${t} is empty`, await tableCount(db, t), 0);
  equal("no auth code of an account is left", await one(db, "codes", "select count(*)::int from public.auth_codes where user_id is not null"), 0);
  equal("the code for an address with no account stays", await one(db, "codes", "select count(*)::int from public.auth_codes where user_id is null"), 1);
  equal("email to the accounts is deleted", await one(db, "log", "select count(*)::int from public.email_log where user_id is not null or to_address like 'tester%'"), 0);
  equal("other email stays", await one(db, "log", "select count(*)::int from public.email_log"), 1);
  equal("security rows of accounts, organizations and deletions are deleted", await one(db, "sec", "select count(*)::int from public.security_events where user_id is not null or org_id is not null or kind = 'account_deleted'"), 0);
  equal("security rows with no account stay", await one(db, "sec", "select count(*)::int from public.security_events"), 2);
  equal("campaign recipients stay, without the account", await rows(db, "recipients", "select count(*)::int as n, count(user_id)::int as linked from public.email_campaign_recipients"), [{ n: 2, linked: 0 }]);

  // No public row names an account any more.
  const links = (await db.query(
    `select c.table_name as t, c.column_name as col from information_schema.columns c
      where c.table_schema = 'public' and c.data_type = 'uuid' and (c.column_name like '%user_id' or c.column_name = 'invited_by')`,
  )).rows;
  for (const l of links) equal(`no ${l.t}.${l.col} is left`, await one(db, l.t, `select count(${l.col})::int from public.${l.t}`), 0);

  // Spending.
  equal("every AI call stays, with its cost", await rows(db, "cost after", "select count(*)::int as n, sum(cost_micros)::int as cost from public.usage_events"), costBefore);
  equal("without an account or device", await one(db, "links", "select count(*)::int from public.usage_events where user_id is not null or device_id is not null"), 0);
  equal("daily_totals keeps its requests, tokens and cost", await rows(db, "daily cost after", "select sum(requests)::int as r, sum(input_tokens)::int as i, sum(cost_micros)::int as c from public.daily_totals"), dailyCostBefore);
  equal("and has no sign up or feature count left", await one(db, "daily", `select count(*)::int from public.daily_totals where new_users + new_orgs + tokens_saved + context_imports + transfers
    + extractions + cori_chats + action_runs + memories + entities + links + chats + storage_bytes <> 0`), 0);
  equal("a day that held only sign ups is gone", await one(db, "daily", "select count(*)::int from public.daily_totals where day = current_date - 40"), 0);

  // Invites.
  equal("every invite stays as it was, apart from its uses", await rows(db, "invites after", "select id, code, name, plan_id, max_uses, opens, expires_at, revoked_at, created_at from public.growth_invites order by id"), invitesBefore);
  equal("every invite has its uses back", await one(db, "uses", "select coalesce(sum(uses), 0)::int from public.growth_invites"), 0);
  const state = Object.fromEntries((await rows(db, "states", "select code, public.growth_invite_state(revoked_at, uses, max_uses, expires_at) as s from public.growth_invites")).map((r) => [r.code, r.s]));
  equal("the one use invite works again", state.InviteOneAAAAAAAAAAAA1, "live");
  equal("the three use invite too", state.InviteThreeAAAAAAAAAA1, "live");
  equal("the invite of the account deleted before too", state.OldInviteAAAAAAAAAAAA1, "live");
  equal("a revoked invite stays revoked", state.InviteRevokedAAAAAAAA1, "revoked");
  equal("an expired invite stays expired", state.InviteExpiredAAAAAAAA1, "expired");

  // Kept tables.
  const after = await dump(db);
  for (const t of KEPT) if (before[t] !== undefined) equal(`${t} is untouched`, after[t], before[t]);
  if (before["public.contact_requests"] === undefined) console.log("note: migration 15 has no requests section here; contact, access and job tables were not checked");

  // The admin readers.
  const now = await readers(db);
  equal("the users list is empty", now.people, []);
  equal("the levels are zero", now.levels, { accounts: 0, organizations: 0, suspended: 0, live_devices: 0, memories: 0, chats: 0 });
  equal("the Statistics totals are zero but the AI spend", now.totals, { ...now.totals, accounts: 0, sharing: 0, active_today: 0, active_7d: 0, active_30d: 0, sign_ups: 0, chats_saved: 0, memory_sent: 0, tokens_sent: 0, tokens_saved: 0 });
  equal("which is the same as before", [now.totals?.ai_requests, now.totals?.ai_cost_micros], [was.totals?.ai_requests, was.totals?.ai_cost_micros]);
  equal("the days show no one", [now.days?.active, now.days?.sign_ups, now.days?.chats], [0, 0, 0]);
  equal("the feature breakdown is empty", now.breakdown, []);
  const s = now.summary ?? {};
  equal("Growth: users", [s.usersTotal, s.usersAtStart, s.newUsers, s.week?.newUsers, s.thisMonth?.newUsers], [0, 0, 0, 0, 0]);
  equal("Growth: active and seen", [s.active?.dau, s.active?.wau, s.active?.mau, s.seen?.day, s.seen?.week, s.seen?.month], [0, 0, 0, 0, 0, 0]);
  equal("Growth: activation", [s.activation?.eligible, s.activation?.activated], [0, 0]);
  equal("Growth: no invite redeemed", s.invites?.redeemed, 0);
  equal("Growth: referrals", [s.referrals?.linksShared, s.referrals?.linkOpens, s.referrals?.signups, s.referrals?.qualified, s.referrals?.rewards, s.referrals?.creditPaidMicros], [0, 0, 0, 0, 0, 0]);
  equal("Growth: usage", [s.usage?.chatsSaved, s.usage?.memoriesBuilt, s.usage?.contextImports, s.usage?.transfers, s.tokens?.saved], [0, 0, 0, 0, 0]);
  equal("Growth: first builds", s.firstBuildCost?.accounts, 0);
  equal("Growth: AI cost is kept", s.tokens?.aiCostMicros, was.summary?.tokens?.aiCostMicros);
  equal("the Growth series is zero but the AI cost", now.series, { ...now.series, new_users: 0, deleted: 0, users: 0, signups: 0, installs: 0, uninstalls: 0, dau: 0, mau: 0, seen: 0, chats: 0, credit: 0 });
  equal("sign up sources are empty", now.sources, []);
  equal("the funnel is zero but the site visitors", now.funnel, [
    { name: "site_visitors", value: 1 }, { name: "installs", value: 0 }, { name: "signups_started", value: 0 }, { name: "accounts_made", value: 0 },
    { name: "extension_connected", value: 0 }, { name: "first_memory", value: 0 }, { name: "active_day_7", value: 0 },
  ]);
  equal("timings are empty", now.timings, []);
  equal("referrals are empty", now.referrals, []);
  check("the invite list claims nothing", now.invites.length === 6 && now.invites.every((i) => i.uses === 0 && i.redemptions.length === 0), JSON.stringify(now.invites));
  const r = now.retention ?? {};
  equal("Retention: accounts", [r.accounts?.d1?.eligible, r.accounts?.d7?.eligible, r.accounts?.d30?.eligible], [0, 0, 0]);
  equal("Retention: installs and uninstalls", [r.installs?.made, r.installs?.withAccount, r.uninstalls?.count, r.uninstalls?.aliveAtStart], [0, 0, 0, 0]);
  equal("Retention: joins, deleted, churned, resurrected", [r.joins, r.deleted, r.churned, r.resurrected], [0, 0, 0, 0]);
  equal("Retention: first memory, backup and lifetime", [r.firstMemory?.accounts, r.backup?.live, r.backup?.withFile, r.lifetime?.live, r.lifetime?.goneInactive], [0, 0, 0, 0, 0]);
  equal("Retention cohorts are empty", now.cohorts, { size: 0, active: 0 });
  equal("Retention weeks are zero", now.weekly, { joins: 0, deleted: 0, uninstalled: 0, inactive: 0, retained: 0, installs: 0, uninstalls: 0 });
  equal("uninstall reasons are empty", now.reasons, []);
  equal("uninstall notes are empty", now.notes, []);
  equal("Spending: top accounts are empty", now.top, []);
  equal("Spending: cost by model is kept", now.byModel, was.byModel);
  equal("Spending: cost by kind is kept", now.byKind, was.byKind);

  // A second run changes nothing.
  const second = await runScript(db, script);
  check("a second run runs", !second.error, second.error);
  check("and finds nothing to delete", (second.report ?? []).filter((x) => !x.what.startsWith("files")).every((x) => Number(x.n) === 0), JSON.stringify(second.report));
  equal("and still lists the files to delete by hand", (second.report ?? []).filter((x) => x.what.startsWith("files")).length, world.ids.length + 1);
  const again = await dump(db);
  for (const t of Object.keys(after)) equal(`a second run leaves ${t} as it was`, again[t], after[t]);

  // A new account after the run is counted from zero.
  await q(db, "new account", "insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at) values ($1, 'new@example.com', '{\"username\":\"new_one\"}', now())", [ID(500)]);
  equal("a new account counts as the first user", (await rows(db, "growth", "select public.admin_growth_summary(now()::date - 60, now()::date) as s"))?.[0]?.s?.usersTotal, 1);
  await db.close();
}

async function checkGuard(sql, script) {
  const db = await boot(sql);
  await seedWorld(db, 6);
  equal("the guard world has 6 accounts", await tableCount(db, "auth.users"), 6);
  const before = await dump(db);
  const run = await runScript(db, script);
  equal("with 6 accounts the script refuses", run.error, GUARD);
  const after = await dump(db);
  for (const t of Object.keys(before)) equal(`the refusal leaves ${t} as it was`, after[t], before[t]);
  await db.close();
}

async function main() {
  const files = MIGRATIONS.map((name) => fileURLToPath(new URL(`../../supabase/migrations/${name}`, import.meta.url)));
  if (process.argv[2]) files[files.length - 1] = process.argv[2];
  const sql = await Promise.all(files.map((file) => readFile(file, "utf8")));
  const script = await readFile(SCRIPT, "utf8");
  await checkReset(sql, script);
  await checkGuard(sql, script);
  const failed = failureCount();
  console.log(`${passCount()} checks passed, ${failed} failed`);
  process.exitCode = failed === 0 ? 0 : 1;
}

main().catch((error) => {
  console.error(`FAIL ${error.stack ?? error.message}`);
  process.exitCode = 1;
});
