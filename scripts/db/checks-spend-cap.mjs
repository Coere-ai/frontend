// Checks of migration 20261203200000_spend_cap (docs/accounts.md 8.10): the
// $10 a month ceiling every account has, stored in site_settings and read
// by spend_ceiling_micros(), and the hard rule reserve_spend now keeps. A
// hold is refused when the month's spend, plus every hold and unmetered
// batch, plus the call's whole worst case would pass the ceiling, or, once
// the first build is done, the plan's monthly limit. The four argument
// reserve_spend and a plain insert into spend_holds are held to the same
// rule by a trigger. Runs on a database of its own, after every migration.

import { as, check, equal, one, refused, rows } from "./harness.mjs";

const asServer = (db, fn) => as(db, "service_role", null, fn);
const OVERRUN = 5_000_000;
const LIVE = 128;
const CEILING = 10_000_000;

// Three accounts on Free: P stays in its first build, with its own $100
// allowance so only the ceiling binds it; Q and R have finished theirs.
const P = "00000000-0000-4000-8000-0000000000f1";
const Q = "00000000-0000-4000-8000-0000000000f2";
const R = "00000000-0000-4000-8000-0000000000f3";

async function reserve(db, user, worst, expected, o = {}) {
  return asServer(db, async () =>
    (
      await rows(db, `reserve ${worst}`, "select * from public.reserve_spend($1, $2, 360, $3, $4, $5, $6)", [
        user, worst, o.batch ?? false, expected, o.overrun ?? OVERRUN, o.live ?? LIVE,
      ])
    )?.[0],
  );
}

/** Records spend for the account this month, as a settled call would. */
async function spend(db, user, micros) {
  await asServer(db, () =>
    rows(db, `spend ${micros}`, "select public.record_usage($1, null, 'message', 'claude-haiku-4-5', 0, 0, 0, 0, $2, 200, 0, null)", [user, micros]),
  );
}

const clear = (db) => db.query("delete from public.spend_holds");
const setCeiling = (db, value) =>
  db.query("insert into public.site_settings (key, value) values ('spend.monthly_ceiling', $1::jsonb) on conflict (key) do update set value = excluded.value", [JSON.stringify(value)]);

export async function checkSpendCap(bootDatabase, sql) {
  const db = await bootDatabase();
  for (const file of sql) await db.exec(file);
  await db.query(
    `insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at) values
       ($1, 'p@example.com', '{"username":"cap_p"}', now()),
       ($2, 'q@example.com', '{"username":"cap_q"}', now()),
       ($3, 'r@example.com', '{"username":"cap_r"}', now())`,
    [P, Q, R],
  );
  await db.query("update public.profiles set first_build_limit_micros = 100000000 where id = $1", [P]);
  // Q's first build is done, its plan's monthly limit raised to $100, so only the ceiling binds it.
  await asServer(db, () => rows(db, "memory_built", "select public.record_app_events($1, null, $2::jsonb)", [Q, JSON.stringify([{ kind: "memory_built", count: 1 }])]));
  await db.query("update public.profiles set monthly_limit_micros = 100000000 where id = $1", [Q]);
  await asServer(db, () => rows(db, "R built", "select public.record_app_events($1, null, $2::jsonb)", [R, JSON.stringify([{ kind: "memory_built", count: 1 }])]));

  equal(
    "the ceiling is seeded at $10",
    await one(db, "seed", "select value from public.site_settings where key = 'spend.monthly_ceiling'"),
    { micros: CEILING },
  );
  equal("and reads as $10", Number(await asServer(db, () => one(db, "ceiling", "select public.spend_ceiling_micros()"))), CEILING);

  // Worst cases that the old rules let pass the limit by up to $5 together.
  check("a call whose worst case fits starts", (await reserve(db, P, 6_000_000, 1_000_000))?.hold_id != null);
  equal("one whose worst case would pass $10 beside it waits", (await reserve(db, P, 5_000_000, 1_000_000))?.refused, "pending");
  equal("a batch too", (await reserve(db, P, 5_000_000, 0, { batch: true }))?.refused, "pending");
  check("one that fits exactly starts", (await reserve(db, P, 4_000_000, 100_000))?.hold_id != null);
  equal("and then not one micro dollar more", (await reserve(db, P, 1, 1))?.refused, "pending");
  await clear(db);

  // Spend already recorded this month counts whole, first build spend included.
  await spend(db, P, 9_000_000);
  equal("a call whose worst case passes what is left is refused as the ceiling", (await reserve(db, P, 2_000_000, 100_000))?.refused, "ceiling");
  equal("a batch is refused the same way", (await reserve(db, P, 2_000_000, 0, { batch: true }))?.refused, "ceiling");
  const last = await reserve(db, P, 1_000_000, 100_000);
  check("the last dollar can still be held", last?.hold_id != null);

  // A hold that ran out unreleased is charged, and the charge counts.
  await db.query("update public.spend_holds set expires_at = now() - interval '1 second', charge_micros = 1000000 where id = $1", [last?.hold_id]);
  equal("an expired hold's charge fills the month", (await reserve(db, P, 1, 1))?.refused, "ceiling");
  equal(
    "and was recorded as spend",
    Number(await one(db, "month", "select cost_micros from public.usage_monthly where user_id = $1 and month = date_trunc('month', now() at time zone 'utc')::date", [P])),
    CEILING,
  );
  await clear(db);

  // Unmetered batches count whole.
  await db.query("insert into public.ai_batches (id, user_id, request_count, reserved_micros) values ('msgbatch_cap_q', $1, 1, 9500000)", [Q]);
  equal("a batch not yet metered counts against the ceiling", (await reserve(db, Q, 600_000, 100_000))?.refused, "ceiling");
  await db.query("delete from public.ai_batches where id = 'msgbatch_cap_q'");

  // Q has spent $10 this month, all before its first build finished, so its month after the build is empty.
  await db.query("update public.profiles set first_build_at = null, first_build_mark_micros = 0 where id = $1", [Q]);
  await spend(db, Q, CEILING);
  await asServer(db, () => rows(db, "memory_built again", "select public.record_app_events($1, null, $2::jsonb)", [Q, JSON.stringify([{ kind: "memory_built", count: 1 }])]));
  const state = await asServer(db, async () => (await rows(db, "state", "select month_cost_micros::bigint as month, monthly_limit_micros::bigint as lim from public.spend_state($1)", [Q]))?.[0]);
  equal("the plan's month counts nothing yet", [Number(state?.month), Number(state?.lim)], [0, 100_000_000]);
  equal("the ceiling still counts the whole month", (await reserve(db, Q, 1, 1))?.refused, "ceiling");
  await asServer(db, () =>
    refused(db, "the four argument reserve_spend is held to the ceiling", "select * from public.reserve_spend($1, 1, 900, false)", /spend_cap/, [Q]),
  );
  await asServer(db, () =>
    refused(
      db,
      "and so is a hold written straight into the table",
      "insert into public.spend_holds (user_id, amount_micros, expires_at) values ($1, 1, now() + interval '1 minute')",
      /spend_cap/,
      [Q],
    ),
  );
  equal("nothing was held", await one(db, "holds", "select count(*)::int from public.spend_holds"), 0);

  // The operator raises the ceiling on the Limits page.
  await setCeiling(db, { micros: 20_000_000 });
  check("a raised ceiling lets the account go on", (await reserve(db, Q, 5_000_000, 1_000_000))?.hold_id != null);
  await clear(db);
  await setCeiling(db, { micros: "lots" });
  equal("a broken value reads as $10", Number(await asServer(db, () => one(db, "broken", "select public.spend_ceiling_micros()"))), CEILING);
  equal("and refuses again", (await reserve(db, Q, 1, 1))?.refused, "ceiling");
  await db.query("delete from public.site_settings where key = 'spend.monthly_ceiling'");
  equal("a missing value reads as $10", Number(await asServer(db, () => one(db, "missing", "select public.spend_ceiling_micros()"))), CEILING);
  await setCeiling(db, { micros: 5e15 });
  equal("a value above $1,000 reads as $1,000", Number(await asServer(db, () => one(db, "high", "select public.spend_ceiling_micros()"))), 1_000_000_000);
  await setCeiling(db, { micros: 0 });
  equal("a ceiling of nothing stops every call", (await reserve(db, P, 1, 1))?.refused, "ceiling");

  // After the first build the plan's monthly limit is as hard as the ceiling: $5 on Free.
  await setCeiling(db, { micros: CEILING });
  equal("a worst case past the plan's month is refused as the month", (await reserve(db, R, 6_000_000, 1_000_000))?.refused, "monthly");
  check("one inside it starts", (await reserve(db, R, 3_000_000, 1_000_000))?.hold_id != null);
  equal("and the next waits while the first is in flight", (await reserve(db, R, 3_000_000, 1_000_000))?.refused, "pending");
  await clear(db);

  // An operator's value survives a rerun of the migration.
  await setCeiling(db, { micros: 12_000_000 });
  await db.exec(sql.find((s) => s.includes("spend_ceiling_micros")) ?? "");
  equal("a rerun keeps the operator's ceiling", await one(db, "kept", "select value from public.site_settings where key = 'spend.monthly_ceiling'"), { micros: 12_000_000 });

  await as(db, "authenticated", P, async () => {
    await refused(db, "a person cannot read the cap rule", "select public.spend_cap_refusal($1, 1)", /permission denied/, [P]);
    await refused(db, "or the ceiling", "select public.spend_ceiling_micros()", /permission denied/);
  });
  await db.close();
}
