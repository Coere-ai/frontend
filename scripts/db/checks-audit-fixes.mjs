// Checks of migration 20261204000000_audit_fixes (docs/accounts.md 8.10,
// docs/security.md 5 and 11): the site's first build budget counts the holds
// in flight of every account in its first build, under one lock, so calls
// made at once cannot pass it together; it counts a batch not yet metered
// only for the 24 hours Anthropic can run it, and each account's batches
// only up to its own first build allowance, so a few accounts cannot pin it
// for everyone; and admin_security_counts adds the security log up by kind
// and UTC day in the database, so the Security page never reads rows one by
// one. Runs on a database of its own, after every migration.

import { as, check, equal, rows } from "./harness.mjs";

const asServer = (db, fn) => as(db, "service_role", null, fn);
const OVERRUN = 5_000_000;
const LIVE = 128;

const ID = (n) => `00000000-0000-4000-8000-0000000a${String(n).padStart(4, "0")}`;

async function reserve(db, user, worst, expected, o = {}) {
  return asServer(db, async () =>
    (
      await rows(db, `reserve ${worst}`, "select * from public.reserve_spend($1, $2, 360, $3, $4, $5, $6)", [
        user, worst, o.batch ?? false, expected, OVERRUN, LIVE,
      ])
    )?.[0],
  );
}

const setBudget = (db, micros) =>
  db.query(
    "insert into public.site_settings (key, value) values ('budget.first_build_daily', $1::jsonb) on conflict (key) do update set value = excluded.value",
    [JSON.stringify({ micros })],
  );

export async function checkAuditFixes(bootDatabase, sql) {
  const db = await bootDatabase();
  for (const file of sql) await db.exec(file);
  const people = Array.from({ length: 8 }, (_, i) => ID(i + 1));
  for (const [i, id] of people.entries()) {
    await db.query("insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at) values ($1, $2, $3::jsonb, now())", [
      id, `audit${i}@example.com`, JSON.stringify({ username: `audit_${i}` }),
    ]);
  }
  await db.query("delete from public.first_build_daily");

  // 1. Holds in flight count toward the budget. Two first build accounts, a $1 budget, and calls
  //    expected at $0.60 each: each fits alone, both together do not.
  await setBudget(db, 1_000_000);
  const [x, y, z] = people;
  check("a first build call that fits the budget starts", (await reserve(db, x, 900_000, 600_000))?.hold_id != null);
  equal("a second account's call that fits alone but not beside the first is refused", (await reserve(db, y, 900_000, 600_000))?.refused, "site_budget");
  check("one that fits beside it starts", (await reserve(db, z, 500_000, 300_000))?.hold_id != null);
  equal("a hold that ran out still counts until it is charged", await (async () => {
    await db.query("delete from public.spend_holds where user_id = $1", [z]);
    await db.query("update public.spend_holds set expires_at = now() - interval '1 minute' where user_id = $1", [x]);
    return (await reserve(db, y, 900_000, 600_000))?.refused;
  })(), "site_budget");
  await db.query("delete from public.spend_holds");
  await db.query("delete from public.usage_events");
  await db.query("delete from public.first_build_daily");

  // 2. Batches not yet metered. A $30 budget and three accounts with $15 batches each, whose first build
  //    allowance is $10: counted whole they fill it, counted at most at each allowance they leave room.
  await setBudget(db, 30_000_000);
  const [, , , a, b, c, fresh] = people;
  for (const [n, who] of [a, b, c].entries()) {
    await db.query("insert into public.ai_batches (id, user_id, request_count, reserved_micros) values ($1, $2, 500, 15000000)", [`msgbatch_audit_${n}`, who]);
  }
  equal("three accounts' batches fill the budget only up to their own allowances", (await reserve(db, fresh, 1_000_000, 1_000_000))?.refused, "site_budget");
  await db.query("update public.ai_batches set created_at = now() - interval '25 hours' where id = 'msgbatch_audit_0'");
  check("a batch older than a day no longer counts against everyone, so a new account's first call starts", (await reserve(db, fresh, 1_000_000, 1_000_000))?.hold_id != null);
  await db.query("delete from public.spend_holds");
  await db.query("update public.ai_batches set created_at = now() - interval '31 days'");
  check("nor does one a month old", (await reserve(db, fresh, 1_000_000, 1_000_000))?.hold_id != null);
  await db.query("delete from public.spend_holds");
  await db.query("delete from public.ai_batches");

  // 3. The security log by kind and UTC day.
  await db.query(
    `insert into public.security_events (kind, created_at, hits) values
       ('sign_in_failed', now(), 3), ('sign_in_failed', now(), 2), ('sign_in', now(), 1),
       ('sign_in', now() - interval '40 days', 7)`,
  );
  const counts = await asServer(db, () => rows(db, "admin_security_counts", "select kind, day::text, hits::int from public.admin_security_counts(now() - interval '30 days') order by kind"));
  const today = (await db.query("select ((now() at time zone 'utc')::date)::text as d")).rows[0].d;
  equal("the security log is added up by kind and day in the database", counts, [
    { kind: "sign_in", day: today, hits: 1 },
    { kind: "sign_in_failed", day: today, hits: 5 },
  ]);
  await as(db, "authenticated", x, async () => {
    try {
      await db.query("select * from public.admin_security_counts(now())");
      check("a signed in person cannot read the security counts", false, "was allowed");
    } catch (error) {
      check("a signed in person cannot read the security counts", /permission denied/.test(error.message), error.message);
    }
  });

  await db.close();
}
