// Checks of migration 20261211000000_admin_round, section A (docs/admin.md,
// Emails): templates, campaigns sent a batch at a time and resumable, a
// batch that died coming back with the same key and rows, marking that
// never moves a row twice, Resend events with their times and counts,
// suppressions from unsubscribes, hard bounces and spam reports, the
// totals, the upkeep, and that a person can reach none of it. Runs on a
// database of its own, after every migration, then again over its rows.

import { as, check, equal, one, refused, rows } from "./harness.mjs";

const asServer = (db, fn) => as(db, "service_role", null, fn);
const srv = (db, name, sql, params = []) => asServer(db, () => rows(db, name, sql, params));
const srvOne = (db, name, sql, params = []) => asServer(db, () => one(db, name, sql, params));

const U1 = "00000000-0000-4000-8000-0000000000c1";
const T1 = "20000000-0000-4000-8000-000000000001";
const K1 = "30000000-0000-4000-8000-000000000001";
const K2 = "30000000-0000-4000-8000-000000000002";

const claim = (db, campaign, limit = 2, stale = 120) => srvOne(db, `claim ${campaign}`, "select public.email_campaign_claim($1, $2, $3)", [campaign, limit, stale]);
const mark = (db, campaign, key, results) => srvOne(db, `mark ${key}`, "select public.email_campaign_mark($1, $2, $3::jsonb)", [campaign, key, JSON.stringify(results)]);
const event = (db, id, type, detail = null, suppress = false) => srv(db, `event ${type}`, "select * from public.email_log_event($1, $2, $3, $4)", [id, type, detail, suppress]);

async function seed(db) {
  await db.query(`insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at) values ($1, 'maya@fernhill.example', '{"username":"maya_c"}', now()) on conflict do nothing`, [U1]);
  await srv(db, "template", "insert into public.email_templates (id, name, subject, preheader, html) values ($1, 'Early users', 'Coere is ready for you', 'Your invite', '<p>Hello {{first_name}}</p>')", [T1]);
  await srv(
    db,
    "campaign",
    `insert into public.email_campaigns (id, template_id, name, subject, html, text_body, audience_label, from_address, recipients)
     values ($1, $2, 'Early users', 'Coere is ready for you', '<p>Hello</p>', 'Hello', 'The waitlist', 'hello@coere.ai', 5)`,
    [K1, T1],
  );
  await srv(
    db,
    "recipients",
    `insert into public.email_campaign_recipients (campaign_id, email, user_id, first_name) values
       ($1, 'maya@fernhill.example', $2, 'Maya'), ($1, 'sam@fernhill.example', null, null), ($1, 'ana@fernhill.example', null, null),
       ($1, 'li@fernhill.example', null, null), ($1, 'jo@fernhill.example', null, null)`,
    [K1, U1],
  );
}

async function checkShape(db) {
  for (const table of ["email_templates", "email_campaigns", "email_campaign_recipients", "email_suppressions"]) {
    equal(`${table} has Row Level Security on`, await one(db, `rls ${table}`, "select relrowsecurity from pg_class where oid = $1::regclass", [`public.${table}`]), true);
    equal(`${table} has no policy`, await one(db, `policies ${table}`, "select count(*)::int from pg_policies where schemaname = 'public' and tablename = $1", [table]), 0);
  }
  await db.exec("begin");
  await refused(db, "an unknown campaign state is refused", `update public.email_campaign_recipients set state = 'lost'`, /email_campaign_recipients_state_known/);
  await db.exec("rollback");
  await db.exec("begin");
  await refused(db, "an address must be lowercase", `insert into public.email_suppressions (email, reason) values ('Maya@Fernhill.example', 'unsubscribed')`, /email_suppressions_email_sane/);
  await db.exec("rollback");
  await db.exec("begin");
  await refused(db, "a template needs a subject", `insert into public.email_templates (name, subject, html) values ('x', ' ', '<p>x</p>')`, /email_templates_subject_sane/);
  await db.exec("rollback");
  equal("the campaign kinds are allowed in the log", await srvOne(db, "kinds", "insert into public.email_log (kind, to_address) values ('campaign', 'a@b.example'), ('campaign_check', 'a@b.example') returning 1"), 1);
  equal("the new security kinds are listed", await one(db, "sec kinds", "select count(*)::int from public.security_event_kinds where kind in ('email_campaign_sent', 'email_unsubscribed')"), 2);
  await db.query("delete from public.email_log");
}

async function checkSending(db) {
  const first = await claim(db, K1, 2);
  equal("a claim answers the first batch in id order", [first?.state, first?.batch_key?.startsWith("b"), first?.rows?.map((r) => r.email)], ["batch", true, ["maya@fernhill.example", "sam@fernhill.example"]]);
  equal("a claim carries the name for the variables", first?.rows?.[0]?.first_name, "Maya");
  equal("a second claim while the first is live is busy", (await claim(db, K1, 2))?.state, "busy");

  // The request died: the batch goes stale and comes back the same.
  await db.query("update public.email_campaign_recipients set claimed_at = now() - interval '10 minutes' where batch_key = $1", [first?.batch_key]);
  const again = await claim(db, K1, 2);
  equal("a stale batch comes back with the same key and rows", [again?.batch_key, again?.rows?.map((r) => r.id)], [first?.batch_key, first?.rows?.map((r) => r.id)]);

  // Given back after a passing failure: the same batch again, then failed for good after the tries.
  equal("a passing failure gives the batch back", await srvOne(db, "release", "select public.email_campaign_release($1, $2, 'rate_limit_exceeded', 3)", [K1, first?.batch_key]), "retry");
  const third = await claim(db, K1, 2);
  equal("a batch given back comes back at once, the same", third?.batch_key, first?.batch_key);

  const ids = first?.rows?.map((r) => r.id) ?? [];
  equal("marking a batch moves its rows", await mark(db, K1, first?.batch_key, [{ id: ids[0], provider_id: "re_c1" }, { id: ids[1], error: "invalid_to_address" }]), 2);
  equal("marking it again moves nothing (no double send, no double log)", await mark(db, K1, first?.batch_key, [{ id: ids[0], provider_id: "re_c1_again" }]), 0);
  equal("the rows are sent and failed", (await srv(db, "states", "select state, provider_id from public.email_campaign_recipients where id = any($1::bigint[]) order by id", [ids]))?.map((r) => [r.state, r.provider_id]), [["sent", "re_c1"], ["failed", null]]);
  equal(
    "each moved row is in the email log once",
    (await srv(db, "log", "select kind, status, provider_id, subject, campaign_id from public.email_log order by id"))?.map((r) => [r.kind, r.status, r.provider_id, r.subject, r.campaign_id]),
    [["campaign", "sent", "re_c1", "Coere is ready for you", K1], ["campaign", "failed", null, "Coere is ready for you", K1]],
  );

  // A row marked by a batch it is not in never moves.
  const next = await claim(db, K1, 2);
  equal("the next claim takes the next queued rows", next?.rows?.map((r) => r.email), ["ana@fernhill.example", "li@fernhill.example"]);
  equal("a row of another batch is not moved", await mark(db, K1, "b1", [{ id: next?.rows?.[0]?.id, provider_id: "re_wrong" }]), 0);
  await mark(db, K1, next?.batch_key, next?.rows?.map((r, i) => ({ id: r.id, provider_id: `re_c${i + 2}` })) ?? []);

  // Failing for good after the tries.
  const last = await claim(db, K1, 2);
  for (let i = 0; i < 2; i += 1) await srvOne(db, "release", "select public.email_campaign_release($1, $2, 'http_500', 3)", [K1, last?.batch_key]);
  equal("the last try fails the batch for good", await srvOne(db, "release last", "select public.email_campaign_release($1, $2, 'http_500', 3)", [K1, last?.batch_key]), "failed");
  equal("a failed row is logged as not sent", await one(db, "failed log", "select count(*)::int from public.email_log where status = 'failed' and error = 'http_500'"), 1);
  equal("nothing left: the campaign is done", (await claim(db, K1, 2))?.state, "done");
  equal("and marked done", await one(db, "done", "select status || ' ' || (finished_at is not null) from public.email_campaigns where id = $1", [K1]), "done true");

  // A paused campaign gives nothing.
  await srv(db, "paused", `insert into public.email_campaigns (id, name, subject, html, text_body, audience_label, from_address, status) values ($1, 'Paused', 'S', '<p>x</p>', 'x', 'A list', 'hello@coere.ai', 'paused')`, [K2]);
  equal("a paused campaign gives no batch", (await claim(db, K2, 2))?.state, "paused");
  equal("an unknown campaign is missing", (await claim(db, "30000000-0000-4000-8000-0000000000ff", 2))?.state, "missing");
}

async function checkEvents(db) {
  equal("delivered moves the status", (await event(db, "re_c1", "delivered"))?.[0]?.moved, true);
  equal("an open moves it on and names the campaign", (await event(db, "re_c1", "opened"))?.[0]?.campaign_id, K1);
  equal("a second open counts but does not move", (await event(db, "re_c1", "opened"))?.[0]?.moved, false);
  equal("a late delivered does not move it back", (await event(db, "re_c1", "delivered"))?.[0]?.moved, false);
  await event(db, "re_c1", "clicked");
  equal(
    "the log keeps each time and the counts",
    await one(db, "times", "select status || ' ' || opens || ' ' || clicks || ' ' || (delivered_at is not null) || ' ' || (opened_at is not null) || ' ' || (clicked_at is not null) from public.email_log where provider_id = 're_c1'"),
    "clicked 2 1 true true true",
  );
  equal("the recipient row gets the times", await one(db, "rec times", "select (delivered_at is not null) and (opened_at is not null) and (clicked_at is not null) from public.email_campaign_recipients where provider_id = 're_c1'"), true);
  equal("an unknown id answers nothing", (await event(db, "re_none", "opened"))?.length, 0);
  equal("an unknown event answers nothing", (await event(db, "re_c1", "promo"))?.length, 0);

  equal("a soft bounce does not suppress", (await event(db, "re_c2", "bounced", "Mailbox full", false))?.[0]?.moved, true);
  equal("no suppression yet", await one(db, "none", "select count(*)::int from public.email_suppressions"), 0);
  await event(db, "re_c3", "bounced", "Mailbox does not exist", true);
  equal("a hard bounce suppresses the address", await one(db, "hard", "select reason from public.email_suppressions where email = 'li@fernhill.example'"), "bounced");
  await event(db, "re_c1", "complained");
  equal("a spam report suppresses and moves past clicked", [await one(db, "spam", "select reason from public.email_suppressions where email = 'maya@fernhill.example'"), await one(db, "spam st", "select status from public.email_log where provider_id = 're_c1'")], ["complained", "complained"]);

  // A sign in code that bounces is never a campaign suppression.
  await db.query("insert into public.email_log (kind, to_address, provider_id, status) values ('sign_in_code', 'code@fernhill.example', 're_code', 'sent')");
  await event(db, "re_code", "bounced", "Mailbox does not exist", true);
  equal("a bounced code does not suppress", await one(db, "code", "select count(*)::int from public.email_suppressions where email = 'code@fernhill.example'"), 0);
}

async function checkUnsubscribe(db) {
  equal("an unsubscribe is stored", await srvOne(db, "unsub", "select public.email_unsubscribe('Sam@Fernhill.example ', $1)", [K1]), true);
  equal("a second one is a no op", await srvOne(db, "unsub again", "select public.email_unsubscribe('sam@fernhill.example', $1)", [K1]), false);
  equal("an unknown campaign is dropped, the address kept", await srvOne(db, "unsub other", "select public.email_unsubscribe('jo@fernhill.example', '30000000-0000-4000-8000-0000000000ff')"), true);
  equal("stored lowercase with its campaign", await one(db, "unsub row", "select email || ' ' || reason || ' ' || coalesce(campaign_id::text, '-') from public.email_suppressions where email = 'sam@fernhill.example'"), `sam@fernhill.example unsubscribed ${K1}`);
}

async function checkTotals(db) {
  const [t] = (await srv(db, "totals", "select * from public.email_campaign_totals($1, 20)", [K1])) ?? [];
  equal(
    "the totals add up",
    [t?.recipients, t?.queued, t?.sending, t?.sent, t?.failed, t?.delivered, t?.opened, t?.clicked, t?.bounced, t?.complained, t?.unsubscribed],
    [5, 0, 0, 3, 2, 1, 1, 1, 2, 1, 1],
  );
  equal("newest first, every campaign", (await srv(db, "all totals", "select id from public.email_campaign_totals(null, 20)"))?.length, 2);
}

async function checkUpkeep(db) {
  equal("upkeep keeps a young campaign's rows", await srvOne(db, "upkeep young", "select public.email_round_upkeep()"), 0);
  await db.query("update public.email_campaigns set created_at = now() - interval '401 days' where id = $1", [K1]);
  equal("upkeep deletes an old campaign's rows", await srvOne(db, "upkeep old", "select public.email_round_upkeep()"), 5);
  equal("the campaign itself stays", await one(db, "kept", "select count(*)::int from public.email_campaigns where id = $1", [K1]), 1);
}

async function checkLocked(db) {
  for (const role of ["authenticated", "anon"]) {
    await as(db, role, role === "authenticated" ? U1 : null, async () => {
      for (const sql of [
        `select public.email_campaign_claim('${K1}', 10, 60)`,
        `select public.email_campaign_mark('${K1}', 'b1', '[]'::jsonb)`,
        `select public.email_campaign_release('${K1}', 'b1', 'x', 5)`,
        "select * from public.email_log_event('re_c1', 'opened', null, false)",
        `select public.email_unsubscribe('a@b.example', null)`,
        "select * from public.email_campaign_totals(null, 10)",
        "select public.email_round_upkeep()",
        "select public.email_event_rank('opened')",
      ]) {
        await refused(db, `${role} cannot run ${sql.slice(14, 44)}`, sql, /permission denied/);
      }
      for (const table of ["email_templates", "email_campaigns", "email_campaign_recipients", "email_suppressions"]) {
        await refused(db, `${role} cannot read ${table}`, `select * from public.${table}`, /permission denied/);
      }
    });
  }
}

export async function checkAdminRound(bootDatabase, sql) {
  const db = await bootDatabase();
  for (const file of sql) await db.exec(file);
  await seed(db);
  await checkShape(db);
  await checkSending(db);
  await checkEvents(db);
  await checkUnsubscribe(db);
  await checkTotals(db);
  await checkLocked(db);

  // Every migration again over these rows keeps them.
  const before = await one(db, "before", "select (select count(*) from public.email_log) || ' ' || (select count(*) from public.email_campaign_recipients) || ' ' || (select count(*) from public.email_suppressions) || ' ' || (select opens from public.email_log where provider_id = 're_c1')");
  try {
    for (const file of sql) await db.exec(file);
    check("a rerun over the campaign rows works", true);
  } catch (error) {
    check("a rerun over the campaign rows works", false, error.message);
  }
  equal(
    "a rerun keeps the log, the recipients, the suppressions and the counts",
    await one(db, "after", "select (select count(*) from public.email_log) || ' ' || (select count(*) from public.email_campaign_recipients) || ' ' || (select count(*) from public.email_suppressions) || ' ' || (select opens from public.email_log where provider_id = 're_c1')"),
    before,
  );
  await checkUpkeep(db);
  await db.close();
}
