// Checks of migration 20261201000000_share_usage_readers: a person who
// turned usage statistics off gets no feature count from any admin
// function. Every function whose name starts with admin_ is found in the
// database, so a new one cannot be missed: it must be listed below as a
// reader of one person, a product wide reader, or one that carries no
// feature count at all. Runs on a database of its own.

import { as, check, equal, one, rows } from "./harness.mjs";

const ID = (n) => `00000000-0000-4000-8000-0000000000c${n}`;
const SHARES = ID(1);
const OFF = ID(2);

// Invented people. Nadia shares; Omar shared for months and then turned it off.
const PEOPLE = [
  { id: SHARES, username: "nadia_hale", chats: 12, sent: 3, tokens: 800, saved: 300, cost: 40 },
  { id: OFF, username: "omar_vance", chats: 90, sent: 9, tokens: 9000, saved: 5000, cost: 70 },
];

// The feature count columns a reader may answer. Spend, requests and AI tokens are billing.
const FEATURE = ["chats_saved", "memory_sent", "tokens_sent", "tokens_saved", "uses"];

// Each reader of one person, called for Omar; every row must hold no feature count.
const PERSON = {
  admin_user_activity: [
    "select * from public.admin_user_activity('chats', 200, null, null, null)",
    "select * from public.admin_user_activity('tokens', 200, null, null, null)",
    "select * from public.admin_user_activity('spend', 200, null, null, null)",
    "select * from public.admin_user_activity('last_active', 200, null, null, null)",
  ],
  admin_people: [
    "select * from public.admin_people('chats', 'all', '', 200, null, null, null)",
    "select * from public.admin_people('tokens', '30d', '', 200, null, null, null)",
    "select * from public.admin_people('spend', 'all', '', 200, null, null, null)",
    "select * from public.admin_people('last_active', 'all', '', 200, null, null, null)",
    "select * from public.admin_people('joined', '30d', '', 200, null, null, null)",
  ],
  admin_user_days: [`select * from public.admin_user_days('${OFF}', null, null)`],
  admin_user_breakdown: [`select * from public.admin_user_breakdown('${OFF}', null, null)`],
  admin_user_peak: [`select * from public.admin_user_peak('${OFF}', null, null, 'UTC')`, `select * from public.admin_user_peak('${OFF}', null, null, 'Asia/Tokyo')`],
};

// Product wide readers: sums over everyone's rollups, never a row for a person.
// Omar's events after he turned it off must not move them.
const PRODUCT = {
  admin_activity_totals: "select * from public.admin_activity_totals(null, null)",
  admin_activity_days: "select * from public.admin_activity_days(null, null)",
  admin_activity_peak: "select * from public.admin_activity_peak(null, null, 'UTC')",
  admin_activity_breakdown: "select * from public.admin_activity_breakdown(null, null, 'all')",
  admin_growth_summary: "select * from public.admin_growth_summary(null, null)",
  admin_growth_series: "select * from public.admin_growth_series(null, null, 'day')",
  admin_growth_funnel: "select * from public.admin_growth_funnel(null, null)",
  admin_growth_timings: "select * from public.admin_growth_timings(null, null)",
  admin_retention_cohorts: "select * from public.admin_retention_cohorts(null, null, 12)",
  admin_retention_weekly: "select * from public.admin_retention_weekly(null, null)",
};

// Readers with no feature count among their columns at all. admin_retention_summary reads
// active days only from growth_active_days, which a person who does not share never gets
// (checks-growth.mjs), and its mean account age moves with the clock, so it is not compared here.
// The admin_build_* readers (file 17, T13d) read the server's own build runs, steps and events.
// admin_payments and admin_revenue (file 22) read payments and subscriptions, which are billing.
const NONE = ["admin_payments", "admin_revenue", "admin_build_run", "admin_build_runs", "admin_build_summary", "admin_dev_errors", "admin_request_counts", "admin_retention_summary", "admin_growth_sources", "admin_growth_invites", "admin_growth_referrals", "admin_retention_reasons", "admin_retention_notes", "admin_email_counts", "admin_levels", "admin_security_counts", "admin_security_ips", "admin_storage_totals", "admin_storage_usage", "admin_table_stats", "admin_top_accounts", "admin_usage_by_kind", "admin_usage_by_model"];

async function seed(db) {
  const today = "(now() at time zone 'utc')::date";
  for (const p of PEOPLE) {
    await db.query(`insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at) values ($1, $2, $3, now())`, [
      p.id,
      `${p.username}@users.coere.ai`,
      JSON.stringify({ username: p.username }),
    ]);
    await db.query(`update public.profiles set last_seen_at = now() where id = $1`, [p.id]);
    await db.query(
      `insert into public.user_totals (user_id, chats_saved, memory_sent, tokens_sent, tokens_saved, cost_micros, requests, input_tokens, output_tokens)
         values ($1, $2, $3, $4, $5, $6, 2, 10, 5)
         on conflict (user_id) do update set chats_saved = excluded.chats_saved, memory_sent = excluded.memory_sent,
           tokens_sent = excluded.tokens_sent, tokens_saved = excluded.tokens_saved, cost_micros = excluded.cost_micros,
           requests = excluded.requests, input_tokens = excluded.input_tokens, output_tokens = excluded.output_tokens`,
      [p.id, p.chats, p.sent, p.tokens, p.saved, p.cost],
    );
    await db.query(
      `insert into public.activity_daily_user (user_id, day, kind, ai, uses, tokens_sent, tokens_saved) values
         ($1, ${today} - 2, 'extract_chat', 'claude', $2, 0, 0), ($1, ${today} - 3, 'context_import', 'chatgpt', $3, $4, $5)`,
      [p.id, p.chats, p.sent, p.tokens, p.saved],
    );
    await db.query(
      `insert into public.activity_user_hours (user_id, month, dow, hour, uses, chats_saved, memory_sent, tokens_sent)
         values ($1, date_trunc('month', ${today} - 2)::date, 2, 14, $2, $2, $3, $4)`,
      [p.id, p.chats, p.sent, p.tokens],
    );
    await db.query(`insert into public.usage_daily (user_id, day, requests, input_tokens, output_tokens, cost_micros) values ($1, ${today} - 1, 2, 10, 5, $2)`, [p.id, p.cost]);
  }
  await db.query(`update public.profiles set share_usage = false, share_usage_at = now() where id = $1`, [OFF]);
}

/** The feature counts a row holds, as numbers, or null when it holds none of those columns. */
const featureOf = (row) => FEATURE.filter((c) => c in row).map((c) => Number(row[c]));

async function checkPerson(db) {
  for (const [fn, calls] of Object.entries(PERSON)) {
    for (const sql of calls) {
      const got = await rows(db, sql, sql);
      if (!got) continue;
      const mine = got.filter((r) => !("user_id" in r) || r.user_id === OFF);
      const leaked = mine.filter((r) => featureOf(r).some((n) => n !== 0));
      check(`${fn} gives a person who does not share no feature count: ${sql.slice(14, 90)}`, leaked.length === 0, JSON.stringify(leaked.slice(0, 2)));
      if (calls === PERSON.admin_user_activity && /'(chats|tokens)'/.test(sql)) {
        check(`${fn} leaves them out of a feature count sort: ${sql.slice(14, 90)}`, !got.some((r) => r.user_id === OFF), JSON.stringify(got.map((r) => r.username)));
      }
    }
  }
  // Billing stays, and the person who shares keeps every count.
  const spend = (await rows(db, "spend", "select * from public.admin_user_activity('spend', 200, null, null, null)")) ?? [];
  const omar = spend.find((r) => r.user_id === OFF);
  equal("their spend and requests are still shown", [Number(omar?.cost_micros), Number(omar?.requests)], [70, 2]);
  const nadia = spend.find((r) => r.user_id === SHARES);
  equal("a person who shares keeps their counts", [nadia?.chats_saved, nadia?.memory_sent, nadia?.tokens_sent, nadia?.tokens_saved].map(Number), [12, 3, 800, 300]);
  const days = (await rows(db, "days", `select * from public.admin_user_days('${OFF}', null, null)`)) ?? [];
  equal("their days still carry their AI use", days.reduce((s, d) => s + Number(d.ai_cost_micros), 0), 70);
  const nadiaDays = (await rows(db, "nadia days", `select * from public.admin_user_days('${SHARES}', null, null)`)) ?? [];
  equal("the days of a person who shares add up", nadiaDays.reduce((s, d) => s + Number(d.chats_saved), 0), 12);
  equal("the kinds of a person who shares are there", (await rows(db, "nadia kinds", `select * from public.admin_user_breakdown('${SHARES}', null, null)`))?.length, 2);
  equal("the hours of a person who shares are there", (await rows(db, "nadia hours", `select * from public.admin_user_peak('${SHARES}', null, null, 'UTC')`))?.length, 1);
  equal("their counts from before stay stored until they delete them", await one(db, "kept", "select chats_saved::int from public.user_totals where user_id = $1", [OFF]), 90);
}

async function checkProduct(db) {
  const before = {};
  for (const [fn, sql] of Object.entries(PRODUCT)) before[fn] = JSON.stringify(await rows(db, fn, sql));
  const events = [
    { kind: "extract_chat", count: 7, ai: "claude" },
    { kind: "context_import", count: 2, ai: "gemini", tokensSaved: 400, tokensSent: 900 },
  ];
  await rows(db, "omar sends", "select public.record_app_events_capped($1, null, $2::jsonb, 1000, 100000, 100000)", [OFF, JSON.stringify(events)]);
  for (const [fn, sql] of Object.entries(PRODUCT)) equal(`${fn} does not move for a person who does not share`, JSON.stringify(await rows(db, fn, sql)), before[fn]);
}

async function checkEveryFunction(db) {
  const found = ((await rows(db, "admin functions", "select distinct proname from pg_proc where proname like 'admin\\_%' and pronamespace = 'public'::regnamespace order by 1")) ?? []).map((r) => r.proname);
  const known = new Set([...Object.keys(PERSON), ...Object.keys(PRODUCT), ...NONE]);
  equal("every admin function is checked for a person who does not share", found.filter((f) => !known.has(f)), []);
  for (const fn of NONE) {
    const cols = (await rows(db, `${fn} columns`, "select unnest(proargnames) as c from pg_proc where proname = $1 and pronamespace = 'public'::regnamespace", [fn])) ?? [];
    // An invite's `uses` counts the accounts that used the link, not feature uses.
    const allowed = fn === "admin_growth_invites" ? ["uses"] : [];
    equal(`${fn} answers no feature count`, cols.map((r) => r.c).filter((c) => FEATURE.includes(c) && !allowed.includes(c)), []);
  }
}

export async function checkShareUsage(bootDatabase, sql) {
  const db = await bootDatabase();
  for (const s of sql) await db.exec(s);
  await seed(db);
  await as(db, "service_role", null, async () => {
    await checkPerson(db);
    await checkProduct(db);
  });
  await checkEveryFunction(db);
  await db.close();
}
