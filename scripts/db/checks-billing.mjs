// Checks of migration 20261217100000_billing (docs/admin.md 16): plans'
// list price, subscriptions and payments, server only, and the operator's
// reads of what each account paid. Runs on a database of its own, after
// every migration, then again over its rows.

import { as, check, equal, one, refused, rows } from "./harness.mjs";

const asServer = (db, fn) => as(db, "service_role", null, fn);
const U = [1, 2, 3].map((n) => `00000000-0000-4000-8000-0000000000b${n}`);

export async function checkBilling(bootDatabase, sql) {
  const db = await bootDatabase();
  for (const file of sql) await db.exec(file);
  await db.query(`insert into auth.users (id, email) select id::uuid, id || '@example.com' from unnest($1::text[]) as id on conflict do nothing`, [U]);
  equal("each account has a profile", await one(db, "profiles", "select count(*)::int from public.profiles where id = any($1::uuid[])", [U]), 3);

  equal("every plan's price starts at 0", await one(db, "price", "select count(*)::int from public.plans where price_micros <> 0"), 0);
  const empty = await asServer(db, () => rows(db, "revenue", "select * from public.admin_revenue()"));
  equal("with no payments every total is 0", empty?.[0], { lifetime_micros: 0, month_micros: 0, paying: 0, subscriptions: 0, mrr_micros: 0 });
  equal("no account has paid", await asServer(db, () => one(db, "paid", "select count(*)::int from public.admin_payments($1::uuid[])", [U])), 0);

  await asServer(db, async () => {
    await db.query(`insert into public.subscriptions (user_id, plan_id, price_micros) values ($1, 'ultra', 20000000)`, [U[0]]);
    await db.query(`insert into public.subscriptions (user_id, plan_id, price_micros, billing_interval) values ($1, 'team', 120000000, 'year')`, [U[1]]);
    await db.query(`insert into public.subscriptions (user_id, plan_id, price_micros, status) values ($1, 'ultra', 20000000, 'canceled')`, [U[2]]);
    await db.query(`insert into public.payments (user_id, amount_micros) values ($1, 20000000), ($1, 20000000), ($2, 120000000)`, [U[0], U[1]]);
    await db.query(`insert into public.payments (user_id, amount_micros, kind) values ($1, -5000000, 'refund')`, [U[0]]);
  });

  const paid = await asServer(db, () => rows(db, "paid", "select user_id, paid_micros, charges from public.admin_payments($1::uuid[]) order by user_id", [U]));
  equal("each account's payments add up, refunds taken off", paid?.map((r) => [r.paid_micros, r.charges]), [[35000000, 2], [120000000, 1]]);
  const totals = await asServer(db, () => rows(db, "revenue", "select * from public.admin_revenue()"));
  equal("the totals count the live subscriptions and a yearly price as a twelfth", totals?.[0], { lifetime_micros: 155000000, month_micros: 155000000, paying: 2, subscriptions: 2, mrr_micros: 30000000 });

  await refused(db, "a charge cannot be negative", `insert into public.payments (user_id, amount_micros) values ('${U[0]}', -1)`, /payments_amount_sane/);
  await refused(db, "a refund cannot be positive", `insert into public.payments (user_id, amount_micros, kind) values ('${U[0]}', 1, 'refund')`, /payments_amount_sane/);
  await refused(db, "a status must be known", `insert into public.subscriptions (user_id, plan_id, status) values ('${U[2]}', 'ultra', 'paused') on conflict (user_id) do update set status = excluded.status`, /subscriptions_status_known/);

  for (const role of ["anon", "authenticated"]) {
    await as(db, role, role === "authenticated" ? U[0] : null, async () => {
      await refused(db, `${role} cannot read payments`, "select * from public.payments", /permission denied/);
      await refused(db, `${role} cannot read subscriptions`, "select * from public.subscriptions", /permission denied/);
      await refused(db, `${role} cannot call admin_revenue`, "select * from public.admin_revenue()", /permission denied/);
    });
  }

  await db.query("delete from auth.users where id = $1", [U[0]]);
  equal("a deleted account's subscription goes", await one(db, "subs", "select count(*)::int from public.subscriptions where user_id = $1", [U[0]]), 0);
  equal("its payments stay for the books, with no account", await one(db, "kept", "select count(*)::int from public.payments where user_id is null"), 3);

  try {
    for (const file of sql) await db.exec(file);
    check("a rerun over the billing rows works", true);
  } catch (error) {
    check("a rerun over the billing rows works", false, error.message);
  }
  equal("a rerun keeps the payments", await one(db, "payments", "select count(*)::int from public.payments"), 4);
  await db.close();
}
