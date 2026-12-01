// Checks of migration 20261203300000_admin_readers: the Spending page's
// split by kind of call adds each kind's calls, tokens and cost from the
// day asked for, counts every call, leaves out older ones, runs as its
// caller, and nobody but the server may call it. Runs on a database of its
// own, so the rows the other checks seed stay apart.

import { as, check, equal, refused, rows } from "./harness.mjs";

const USER = "00000000-0000-4000-8000-0000000000c1";

async function seed(db) {
  await db.query(`insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at) values ($1, 'reader@users.coere.ai', '{"username":"reader"}', now())`, [USER]);
  const today = "(now() at time zone 'utc')::date";
  // Two messages today, a batch result yesterday, a token count with no cost,
  // and a message 40 days ago that a recent range must leave out.
  await db.query(
    `insert into public.usage_events (user_id, kind, model, input_tokens, output_tokens, cost_micros, created_at) values
       ($1, 'message', 'claude-haiku-5-5', 100, 20, 500, (${today})::timestamp at time zone 'UTC' + interval '1 hour'),
       ($1, 'message', 'claude-opus-5-5', 10, 5, 1500, (${today})::timestamp at time zone 'UTC' + interval '2 hours'),
       ($1, 'batch_result', 'claude-haiku-5-5', 1000, 300, 250, (${today} - 1)::timestamp at time zone 'UTC' + interval '5 hours'),
       ($1, 'count_tokens', null, 40, 0, 0, (${today} - 1)::timestamp at time zone 'UTC'),
       ($1, 'message', 'claude-haiku-5-5', 7, 7, 9999, (${today} - 40)::timestamp at time zone 'UTC')`,
    [USER],
  );
}

async function checkSplit(db) {
  const week = await rows(db, "the last week by kind", "select * from public.admin_usage_by_kind(((now() at time zone 'utc')::date - 6))");
  equal(
    "the last week adds each kind, largest cost first",
    week?.map((r) => [r.kind, Number(r.requests), Number(r.input_tokens), Number(r.output_tokens), Number(r.cost_micros)]),
    [
      ["message", 2, 110, 25, 2000],
      ["batch_result", 1, 1000, 300, 250],
      ["count_tokens", 1, 40, 0, 0],
    ],
  );
  const today = await rows(db, "today by kind", "select * from public.admin_usage_by_kind((now() at time zone 'utc')::date)");
  equal("a day starts at UTC midnight", today?.map((r) => [r.kind, Number(r.requests)]), [["message", 2]]);
  const all = await rows(db, "all time by kind", "select * from public.admin_usage_by_kind(null)");
  equal("all time counts the old message too", all?.map((r) => [r.kind, Number(r.requests), Number(r.cost_micros)]), [
    ["message", 3, 11999],
    ["batch_result", 1, 250],
    ["count_tokens", 1, 0],
  ]);
}

async function checkGrants(db) {
  for (const role of ["anon", "authenticated"]) {
    const open = await rows(db, `${role} may call`, "select has_function_privilege($1, 'public.admin_usage_by_kind(date)', 'execute') as ok", [role]);
    equal(`${role} may not execute admin_usage_by_kind`, open?.[0]?.ok, false);
    await as(db, role, role === "authenticated" ? USER : null, async () => {
      await refused(db, `${role} is refused the split by kind`, "select * from public.admin_usage_by_kind(null)", /permission denied/);
    });
  }
  const server = await rows(db, "service_role may call", "select has_function_privilege('service_role', 'public.admin_usage_by_kind(date)', 'execute') as ok");
  equal("the server may execute admin_usage_by_kind", server?.[0]?.ok, true);
  const definer = await rows(db, "invoker", "select proname from pg_proc where proname = 'admin_usage_by_kind' and prosecdef");
  check("admin_usage_by_kind runs as its caller", definer?.length === 0, JSON.stringify(definer));
}

export async function checkSpendingReaders(bootDatabase, sql) {
  const db = await bootDatabase();
  for (const s of sql) await db.exec(s);
  await seed(db);
  await checkSplit(db);
  await checkGrants(db);
  await db.close();
}
