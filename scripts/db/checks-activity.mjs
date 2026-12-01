// Checks of migration 20261126100000_activity: the usage statistics choice,
// the new feature count fields and their caps, every rollup against the raw
// rows, the active account counts, the admin readers, retention, the site
// visit trim and the grants. Runs on a database of its own, so the rows the
// other checks seed and the totals they expect stay apart. It ends with the
// migration over a database that already holds rows from before it, as on
// the live site.

import { as, check, equal, one, refused, rows } from "./harness.mjs";

const P = "00000000-0000-4000-8000-0000000000a1";
const Q = "00000000-0000-4000-8000-0000000000a2";
const R = "00000000-0000-4000-8000-0000000000a3";

const num = (value) => (value === null || value === undefined ? null : Number(value));
const asServer = (db, fn) => as(db, "service_role", null, fn);

// Every function the migration makes, with its argument types.
export const ACTIVITY_FUNCTIONS = [
  "share_usage_default()",
  "activity_ai(text)",
  "activity_hour(text)",
  "record_app_events(uuid, uuid, jsonb)",
  "record_app_events_capped(uuid, uuid, jsonb, integer, bigint)",
  "record_app_events_capped(uuid, uuid, jsonb, integer, bigint, bigint)",
  "count_ai_hour()",
  "count_active()",
  "trim_site_visit()",
  "purge_expired(integer)",
  "activity_range(date, date)",
  "activity_zone(text)",
  "admin_activity_totals(date, date)",
  "admin_activity_days(date, date)",
  "admin_activity_peak(date, date, text)",
  "admin_activity_breakdown(date, date, text)",
  "admin_user_activity(text, integer, bigint, timestamp with time zone, uuid)",
  "admin_user_days(uuid, date, date)",
  "admin_user_breakdown(uuid, date, date)",
  "admin_user_peak(uuid, date, date, text)",
];

// The callable ones, as a person would try them.
const CALLS = [
  "select public.activity_ai('claude')",
  "select public.activity_hour(null)",
  "select public.record_app_events_capped(null, null, '[]'::jsonb, 1, 1, 1)",
  "select public.purge_expired(1)",
  "select * from public.activity_range(null, null)",
  "select public.activity_zone('UTC')",
  "select * from public.admin_activity_totals(null, null)",
  "select * from public.admin_activity_days(null, null)",
  "select * from public.admin_activity_peak(null, null, 'UTC')",
  "select * from public.admin_activity_breakdown(null, null, 'all')",
  "select * from public.admin_user_activity('chats', 10, null, null, null)",
  `select * from public.admin_user_days('${P}', null, null)`,
  `select * from public.admin_user_breakdown('${P}', null, null)`,
  `select * from public.admin_user_peak('${P}', null, null, 'UTC')`,
];

export const ACTIVITY_TABLES = ["activity_hourly", "activity_daily", "activity_daily_user", "activity_user_hours", "ai_hourly", "active_counts"];

async function seedPeople(db) {
  // R signs up with Global Privacy Control on, so the site sends share_usage false.
  await db.query(
    `insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at) values
       ($1, 'maya_c@users.coere.ai', '{"username":"maya_c"}', now()),
       ($2, 'theo_r@users.coere.ai', '{"username":"theo_r"}', now()),
       ($3, 'lena_k@users.coere.ai', '{"username":"lena_k","share_usage":"false"}', now())`,
    [P, Q, R],
  );
  const share = await rows(db, "share", "select id, share_usage, share_usage_at is not null as at from public.profiles order by id");
  equal("usage statistics start on", share?.slice(0, 2).map((r) => r.share_usage), [true, true]);
  equal("a sign up with Global Privacy Control starts off, and says when", { share: share?.[2]?.share_usage, at: share?.[2]?.at }, { share: false, at: true });
}

async function checkRollups(db) {
  const hour = (ago) => `date_trunc('hour', now() at time zone 'utc') at time zone 'utc' - interval '${ago} hours'`;
  const iso = async (ago) => (await one(db, "iso", `select to_char((${hour(ago)}) at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')`));
  const h2 = await iso(2);
  const h5 = await iso(5);
  const batch = [
    { kind: "extract_chat", count: 4, ai: "claude", hour: h2 },
    { kind: "extract_chat", count: 3, ai: "chatgpt", hour: h2 },
    { kind: "extract_chat", count: 2, ai: "claude", hour: h5 },
    { kind: "context_import", count: 2, tokensSaved: 900, tokensSent: 1200, ai: "gemini", hour: h2 },
    { kind: "transfer", count: 1, tokensSaved: 0, tokensSent: 5000, ai: "made_up_ai", hour: h5 },
    { kind: "transfer", count: 1, tokensSaved: 0, tokensSent: 700, ai: "another_one", hour: h5 },
    { kind: "memory_search", count: 5, tokensSent: 99 },
  ];
  await asServer(db, () => rows(db, "record", "select public.record_app_events_capped($1, null, $2::jsonb, 1000, 100000, 100000)", [P, JSON.stringify(batch)]));
  const raw = (await rows(db, "raw", "select kind, ai, sum(count)::int as n, sum(tokens_saved)::int as saved, sum(tokens_sent)::int as sent from public.app_events where user_id = $1 group by 1, 2 order by 1, 2", [P])) ?? [];
  equal("an unknown AI is stored as other, a missing one as nothing", raw.map((r) => `${r.kind}:${r.ai}`), [
    "context_import:gemini", "extract_chat:chatgpt", "extract_chat:claude", "memory_search:", "transfer:other",
  ]);
  equal("tokens sent are kept on imports and transfers only", raw.find((r) => r.kind === "memory_search")?.sent, 0);
  equal("two entries that land on one key are summed", raw.find((r) => r.kind === "transfer")?.sent, 5700);

  for (const table of ["activity_hourly", "activity_daily", "activity_daily_user"]) {
    const sums = (await rows(db, table, `select kind, ai, sum(uses)::int as n, sum(tokens_saved)::int as saved, sum(tokens_sent)::int as sent from public.${table} group by 1, 2 order by 1, 2`)) ?? [];
    equal(`${table} equals the raw rows`, sums, raw);
  }
  const hourly = await rows(db, "hours", "select (extract(epoch from (date_trunc('hour', now() at time zone 'utc') at time zone 'utc') - hour) / 3600)::int as ago, sum(uses)::int as n from public.activity_hourly where kind = 'extract_chat' group by 1 order by 1");
  equal("each count lands in the hour it names", hourly, [{ ago: 2, n: 7 }, { ago: 5, n: 2 }]);
  const grid = await rows(db, "grid", "select sum(uses)::int as uses, sum(chats_saved)::int as chats, sum(memory_sent)::int as sent, sum(tokens_sent)::int as tokens from public.activity_user_hours where user_id = $1", [P]);
  equal("the person's hour grid adds up to the raw rows", grid?.[0], { uses: 18, chats: 9, sent: 4, tokens: 6900 });
  const totals = await rows(db, "totals", "select chats_saved::int as chats, memory_sent::int as sent, tokens_sent::int as tokens, tokens_saved::int as saved, extractions::int as ex from public.user_totals where user_id = $1", [P]);
  equal("user_totals adds chats saved, memory sent and tokens sent", totals?.[0], { chats: 9, sent: 4, tokens: 6900, saved: 900, ex: 9 });
}

async function checkCaps(db) {
  await db.exec("begin");
  const send = (events, dayCount, daySaved, daySent) =>
    asServer(db, () => rows(db, "capped", "select public.record_app_events_capped($1, null, $2::jsonb, $3, $4, $5)", [Q, JSON.stringify(events), dayCount, daySaved, daySent]));
  // Ten entries of one kind, each its own AI: the day's 10 per kind holds across them all.
  const ais = ["chatgpt", "claude", "gemini", "deepseek", "kimi", "perplexity", "grok", "copilot", "meta_ai", "other"];
  await send(ais.map((ai) => ({ kind: "context_import", count: 3, ai, tokensSaved: 100, tokensSent: 400 })), 10, 250, 1000);
  const t = await rows(db, "caps", "select sum(count)::int as n, sum(tokens_saved)::int as saved, sum(tokens_sent)::int as sent, count(*)::int as entries from public.app_events where user_id = $1", [Q]);
  equal("the day's bounds hold across entries of one kind, whatever their AI or hour", t?.[0], { n: 10, saved: 250, sent: 1000, entries: 4 });
  await send([{ kind: "context_import", count: 1, ai: "claude" }, { kind: "transfer", count: 2, ai: "claude", tokensSent: 9 }], 10, 250, 1000);
  equal("a kind with no room left is dropped, another kind still counts", await one(db, "after", "select sum(count)::int from public.app_events where user_id = $1", [Q]), 12);
  equal("tokens sent past the day's bound are dropped", await one(db, "sent", "select sum(tokens_sent)::int from public.app_events where user_id = $1", [Q]), 1000);
  await db.exec("rollback");
}

async function checkHourClamp(db) {
  await db.exec("begin");
  const at = (h) => asServer(db, () => one(db, "clamp", "select extract(epoch from (date_trunc('hour', now() at time zone 'utc') at time zone 'utc') - public.activity_hour($1))::int / 3600", [h]));
  equal("a missing hour is the hour it arrives", await at(null), 0);
  equal("a malformed hour is the hour it arrives", await at("yesterday at noon"), 0);
  equal("a future hour is held to now", await at("2999-01-01T00:00:00Z"), 0);
  equal("an hour older than 7 days is held to 7 days ago", await at("2001-01-01T00:00:00Z"), 168);
  const mid = await one(db, "mid", "select to_char((now() - interval '3 hours') at time zone 'utc', 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"')");
  equal("an hour is floored", await at(mid), 3);
  await db.exec("rollback");
}

async function checkOptedOut(db) {
  const before = await rows(db, "before", `select (select count(*) from public.app_events)::int as events, (select coalesce(sum(uses), 0) from public.activity_hourly)::int as hourly,
    (select coalesce(sum(context_imports), 0) from public.daily_totals)::int as daily`);
  await asServer(db, () =>
    rows(db, "opted out", "select public.record_app_events_capped($1, null, $2::jsonb, 1000, 100000, 100000)", [
      R, JSON.stringify([{ kind: "context_import", count: 2, tokensSaved: 10, tokensSent: 20, ai: "claude" }, { kind: "memory_built", count: 1 }]),
    ]),
  );
  const after = await rows(db, "after", `select (select count(*) from public.app_events)::int as events, (select coalesce(sum(uses), 0) from public.activity_hourly)::int as hourly,
    (select coalesce(sum(context_imports), 0) from public.daily_totals)::int as daily`);
  equal("with usage statistics off nothing is stored or added", after, before);
  const mine = await rows(db, "mine", `select ut.context_imports::int as imports, ut.memory_sent::int as sent,
    (select count(*) from public.activity_daily_user a where a.user_id = $1)::int as days,
    (select count(*) from public.activity_user_hours h where h.user_id = $1)::int as hours from public.user_totals ut where ut.user_id = $1`, [R]);
  equal("and nothing is added to the person's own rows", mine?.[0], { imports: 0, sent: 0, days: 0, hours: 0 });
  check("the first build still ends, since that is billing", await one(db, "built", "select first_build_at is not null from public.profiles where id = $1", [R]));
}

async function checkAiHourly(db) {
  const call = "select public.record_usage($1, null, 'message', $2, $3, $4, 0, 0, $5, 200, 900, 'req_a')";
  await asServer(db, async () => {
    await rows(db, "usage 1", call, [P, "claude-haiku-5-5", 100, 20, 30]);
    await rows(db, "usage 2", call, [Q, "claude-haiku-5-5", 50, 5, 10]);
    await rows(db, "usage 3", call, [R, "claude-sonnet-5-5", 10, 1, 7]);
  });
  const raw = await rows(db, "raw", "select coalesce(model, '') as model, count(*)::int as n, sum(input_tokens)::int as i, sum(cost_micros)::int as c from public.usage_events group by 1 order by 1");
  const hourly = await rows(db, "hourly", "select model, sum(requests)::int as n, sum(input_tokens)::int as i, sum(cost_micros)::int as c from public.ai_hourly group by 1 order by 1");
  equal("ai_hourly equals usage_events, opted out calls included", hourly, raw);
}

async function checkActive(db) {
  await db.exec("begin");
  await db.exec("delete from public.active_counts");
  const seen = (who, at) => db.query("update public.profiles set last_seen_at = $2::timestamptz where id = $1", [who, at]);
  await seen(P, "2026-01-05T10:10:00Z"); // a Monday
  await seen(P, "2026-01-05T10:40:00Z");
  await seen(Q, "2026-01-05T10:20:00Z");
  await seen(P, "2026-01-05T11:05:00Z");
  await seen(P, "2026-01-06T09:00:00Z");
  await seen(P, "2026-01-12T09:00:00Z");
  await seen(P, "2026-02-02T09:00:00Z");
  await seen(P, "2026-02-01T09:00:00Z"); // backwards: counts nothing
  const counts = await rows(db, "counts", "select grain, to_char(at at time zone 'utc', 'YYYY-MM-DD HH24') as at, accounts::int as n from public.active_counts order by grain, at");
  equal("each account counts once per hour, day, week and month", counts, [
    { grain: "day", at: "2026-01-05 00", n: 2 }, { grain: "day", at: "2026-01-06 00", n: 1 }, { grain: "day", at: "2026-01-12 00", n: 1 }, { grain: "day", at: "2026-02-02 00", n: 1 },
    { grain: "hour", at: "2026-01-05 10", n: 2 }, { grain: "hour", at: "2026-01-05 11", n: 1 }, { grain: "hour", at: "2026-01-06 09", n: 1 },
    { grain: "hour", at: "2026-01-12 09", n: 1 }, { grain: "hour", at: "2026-02-02 09", n: 1 },
    { grain: "month", at: "2026-01-01 00", n: 2 }, { grain: "month", at: "2026-02-01 00", n: 1 },
    { grain: "week", at: "2026-01-05 00", n: 2 }, { grain: "week", at: "2026-01-12 00", n: 1 }, { grain: "week", at: "2026-02-02 00", n: 1 },
  ]);
  await db.exec("rollback");
  // device_auth's own write is what counts in production.
  await db.query("insert into public.devices (user_id, name, token_hash, token_hint) values ($1, 'Chrome', 'hash_act', 'aaaa')", [Q]);
  await asServer(db, () => rows(db, "device_auth", "select * from public.device_auth('hash_act')"));
  equal("device_auth's last_seen_at write counts the account this hour", await one(db, "now", "select accounts::int from public.active_counts where grain = 'hour' and at = date_trunc('hour', now() at time zone 'utc') at time zone 'utc'"), 1);
}

async function checkReaders(db) {
  await asServer(db, async () => {
    const t = (await rows(db, "totals", "select * from public.admin_activity_totals(null, null)"))?.[0];
    equal("the tiles add up", {
      accounts: num(t?.accounts), sharing: num(t?.sharing), today: num(t?.active_today), signups: num(t?.sign_ups),
      chats: num(t?.chats_saved), sent: num(t?.memory_sent), tokens: num(t?.tokens_sent), requests: num(t?.ai_requests),
    }, { accounts: 3, sharing: 2, today: 1, signups: 3, chats: 9, sent: 4, tokens: 6900, requests: 3 });

    const days = await rows(db, "days", "select * from public.admin_activity_days(current_date - 6, current_date)");
    equal("days has one row for every day of the range", days?.length, 7);
    equal("days adds up to the tiles", (days ?? []).reduce((s, d) => s + num(d.chats_saved), 0), 9);
    const year = await rows(db, "year", "select count(*)::int as n from public.admin_activity_days('2000-01-01', current_date)");
    equal("a range is held to 400 days", year?.[0]?.n, 400);

    const peak = await rows(db, "peak", "select * from public.admin_activity_peak(current_date - 1, current_date, 'UTC')");
    equal("peak has a cell for every day of week and hour the range covers", peak?.length, 48);
    equal("peak adds up to the hourly rows", (peak ?? []).reduce((s, c) => s + num(c.chats_saved), 0), await one(db, "h", "select sum(uses)::int from public.activity_hourly where kind = 'extract_chat'"));
    const zoned = await rows(db, "zoned", "select sum(chats_saved)::int as n from public.admin_activity_peak(current_date - 1, current_date, 'Asia/Kolkata')");
    check("peak groups in a named time zone", zoned?.[0]?.n !== undefined);
    await refused(db, "peak refuses a time zone Postgres does not know", "select * from public.admin_activity_peak(null, null, 'Mars/Olympus')", /unknown time zone/);

    const by = await rows(db, "breakdown", "select direction, kind, ai, uses::int as n, tokens_sent::int as sent from public.admin_activity_breakdown(null, null, 'all') where direction <> '' order by direction, kind, ai");
    equal("breakdown names the direction and the AI", by, [
      { direction: "in", kind: "extract_chat", ai: "chatgpt", n: 3, sent: 0 },
      { direction: "in", kind: "extract_chat", ai: "claude", n: 6, sent: 0 },
      { direction: "out", kind: "context_import", ai: "gemini", n: 2, sent: 1200 },
      { direction: "out", kind: "transfer", ai: "other", n: 2, sent: 5700 },
    ]);
    const weekly = await rows(db, "weekly", "select count(distinct period)::int as n from public.admin_activity_breakdown(current_date - 30, current_date, 'week')");
    check("breakdown groups by week", (weekly?.[0]?.n ?? 0) >= 1);
    await refused(db, "breakdown refuses an unknown grain", "select * from public.admin_activity_breakdown(null, null, 'decade')", /unknown grain/);

    // Paging: one row a page walks every account once, in order, for each sort.
    for (const sort of ["chats", "tokens", "spend", "last_active"]) {
      const seen = [];
      let after = { num: null, at: null, id: null };
      for (let i = 0; i < 5; i += 1) {
        const page = await rows(db, `page ${sort}`, "select * from public.admin_user_activity($1, 1, $2, $3, $4)", [sort, after.num, after.at, after.id]);
        if (!page || page.length === 0) break;
        const r = page[0];
        seen.push(r.username);
        after = { num: sort === "chats" ? r.chats_saved : sort === "tokens" ? r.tokens_sent : r.cost_micros, at: r.last_seen_at, id: r.user_id };
      }
      // lena_k signed up with usage statistics off, so the feature count sorts leave her out (20261201000000_share_usage_readers).
      const listed = sort === "chats" || sort === "tokens" ? 2 : 3;
      equal(`admin_user_activity pages through every account by ${sort}`, seen.length, listed);
      equal(`admin_user_activity names each account once by ${sort}`, new Set(seen).size, listed);
      if (listed === 2) check(`admin_user_activity leaves out a person who does not share by ${sort}`, !seen.includes("lena_k"), JSON.stringify(seen));
    }
    const first = (await rows(db, "first", "select * from public.admin_user_activity('chats', 10, null, null, null)"))?.[0];
    equal("the busiest saver comes first, by username and never by email", { user: first?.username, chats: num(first?.chats_saved), email: "email" in (first ?? {}) }, { user: "maya_c", chats: 9, email: false });
    await refused(db, "admin_user_activity refuses an unknown sort", "select * from public.admin_user_activity('email', 10, null, null, null)", /unknown sort/);

    const mine = await rows(db, "user days", "select sum(chats_saved)::int as chats, sum(ai_requests)::int as requests, count(*)::int as n from public.admin_user_days($1, current_date - 6, current_date)", [P]);
    equal("a person's days add up", mine?.[0], { chats: 9, requests: 1, n: 7 });
    const theirs = await rows(db, "user breakdown", "select kind, ai, uses::int as n from public.admin_user_breakdown($1, null, null) where kind = 'extract_chat' order by ai", [P]);
    equal("a person's breakdown", theirs, [{ kind: "extract_chat", ai: "chatgpt", n: 3 }, { kind: "extract_chat", ai: "claude", n: 6 }]);
    const grid = await rows(db, "user peak", "select sum(uses)::int as n, count(*)::int as cells from public.admin_user_peak($1, null, null, 'UTC')", [P]);
    equal("a person's peak grid adds up", grid?.[0]?.n, 18);
    const shifted = await rows(db, "user peak tz", "select dow, hour from public.admin_user_peak($1, null, null, 'Asia/Tokyo') order by uses desc limit 1", [P]);
    const utc = await rows(db, "user peak utc", "select dow, hour from public.admin_user_peak($1, null, null, 'UTC') order by uses desc limit 1", [P]);
    const cell = (r) => (r ? r.dow * 24 + r.hour : null);
    equal("a person's grid shifts by whole hours", ((cell(shifted?.[0]) - cell(utc?.[0]) + 168) % 168), 9);
  });
}

async function checkPurge(db) {
  await db.exec("begin");
  await db.query(`insert into public.site_visits (session_id, visitor_id, created_at) select 'old' || g, 'v', now() - interval '26 months' from generate_series(1, 4) g`);
  await db.query(`insert into public.site_visits (session_id, visitor_id, created_at) values ('recent', 'v', now() - interval '24 months')`);
  await db.query(`insert into public.app_events (user_id, kind, count, created_at, used_at) values ($1, 'voice', 1, now() - interval '26 months', now() - interval '26 months'), ($1, 'voice', 1, now() - interval '24 months', now() - interval '24 months')`, [P]);
  await db.query(`insert into public.security_events (kind, created_at) values ('sign_in', now() - interval '30 months'), ('sign_in', now())`);
  await db.query(`insert into public.activity_daily_user (user_id, day, kind, ai, uses) values ($1, current_date - 800, 'voice', '', 1), ($1, current_date - 700, 'voice', '', 1)`, [P]);
  await db.query(`insert into public.activity_user_hours (user_id, month, dow, hour, uses) values ($1, date_trunc('month', current_date - 800)::date, 1, 1, 1)`, [P]);
  const usageBefore = await one(db, "usage", "select count(*)::int from public.usage_events");
  await db.query("update public.usage_events set created_at = now() - interval '30 months'");

  const purge = (n) => asServer(db, () => one(db, "purge", "select public.purge_expired($1)", [n]));
  const first = await purge(3);
  equal("a call deletes at most p_limit rows", { ran: first?.ran, more: first?.more, deleted: first?.deleted }, { ran: true, more: true, deleted: { site_visits: 3 } });
  equal("a call soon after that left more waits a minute", (await purge(100))?.ran, false);
  await db.query("update public.site_settings set value = jsonb_set(value, '{at}', to_jsonb(now() - interval '2 minutes')) where key = 'retention.purge'");
  const second = await purge(100);
  const sorted = (o) => Object.fromEntries(Object.entries(o ?? {}).sort(([a], [b]) => a.localeCompare(b)));
  equal("the next call takes the rest", sorted(second?.deleted), sorted({ site_visits: 1, site_events: 0, site_section_views: 0, app_events: 1, security_events: 1, activity_daily_user: 1, activity_user_hours: 1 }));
  equal("once done it waits a day", (await purge(100))?.ran, false);
  const left = await rows(db, "left", `select (select count(*) from public.site_visits)::int as visits, (select count(*) from public.app_events where kind = 'voice')::int as events,
    (select count(*) from public.security_events)::int as security, (select count(*) from public.activity_daily_user where kind = 'voice')::int as days,
    (select count(*) from public.usage_events)::int as usage`);
  equal("only rows past 25 months go, and usage_events stays", left?.[0], { visits: 1, events: 1, security: 1, days: 1, usage: usageBefore });
  await db.exec("rollback");
  await as(db, "authenticated", P, async () => {
    await refused(db, "a person cannot purge", "select public.purge_expired(10)", /permission denied/);
  });
}

async function checkSiteVisitTrim(db) {
  await db.exec("begin");
  await db.query(`insert into public.site_visits (session_id, visitor_id, user_agent, latitude, longitude) values ('trim', 'v', 'Mozilla/5.0 (X11)', 51.50735, -0.12776)`);
  equal("a visit keeps no user agent and its place to 1 decimal", (await rows(db, "trim", "select user_agent, latitude, longitude from public.site_visits where session_id = 'trim'"))?.[0], { user_agent: null, latitude: 51.5, longitude: -0.1 });
  await db.query(`update public.site_visits set user_agent = 'Mozilla/5.0', latitude = 40.71277 where session_id = 'trim'`);
  equal("an update is held to the same", (await rows(db, "trim 2", "select user_agent, latitude from public.site_visits where session_id = 'trim'"))?.[0], { user_agent: null, latitude: 40.7 });
  await db.exec("rollback");
}

async function checkGrants(db) {
  for (const role of ["anon", "authenticated"]) {
    const open = await rows(db, `${role} functions`, `select f from unnest($1::text[]) f where has_function_privilege($2, 'public.' || f, 'execute')`, [ACTIVITY_FUNCTIONS, role]);
    equal(`${role} may execute none of the new functions`, open?.map((r) => r.f), []);
    await as(db, role, role === "authenticated" ? P : null, async () => {
      for (const sql of CALLS) await refused(db, `${role} is refused ${sql.slice(0, 60)}`, sql, /permission denied/);
      for (const table of ACTIVITY_TABLES) await refused(db, `${role} reads nothing from ${table}`, `select * from public.${table}`, /permission denied/);
    });
  }
  const noRls = await rows(db, "rls", "select relname from pg_class where relnamespace = 'public'::regnamespace and relname = any($1) and not relrowsecurity", [ACTIVITY_TABLES]);
  equal("Row Level Security is on for every new table", noRls, []);
  await as(db, "authenticated", P, async () => {
    equal("a person reads their own choice", await one(db, "own", "select share_usage from public.profiles where id = $1", [P]), true);
    await refused(db, "a person cannot change it directly", "update public.profiles set share_usage = false where id = $1", /permission denied/, [P]);
  });
}

export async function checkActivity(bootDatabase, sql, activityAt) {
  const db = await bootDatabase();
  for (const s of sql) await db.exec(s);
  await seedPeople(db);
  await checkRollups(db);
  await checkCaps(db);
  await checkHourClamp(db);
  await checkOptedOut(db);
  await checkAiHourly(db);
  await checkActive(db);
  await checkReaders(db);
  await checkPurge(db);
  await checkSiteVisitTrim(db);
  await checkGrants(db);
  await db.close();
  await checkActivityUpgrade(bootDatabase, sql, activityAt);
}

// The migration over a database with rows from before it: the history goes
// into the rollups once, and a second run adds nothing.
async function checkActivityUpgrade(bootDatabase, sql, activityAt) {
  const db = await bootDatabase();
  for (const s of sql.slice(0, activityAt)) await db.exec(s);
  await db.query(`insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at) values ($1, 'maya_c@users.coere.ai', '{"username":"maya_c"}', now())`, [P]);
  await asServer(db, async () => {
    await rows(db, "old events", "select public.record_app_events_capped($1, null, $2::jsonb, 1000, 100000)", [P, JSON.stringify([{ kind: "extract_chat", count: 5 }, { kind: "context_import", count: 2, tokensSaved: 40 }])]);
    await rows(db, "old usage", "select public.record_usage($1, null, 'message', 'claude-haiku-5-5', 10, 2, 0, 0, 3, 200, 9, 'req_u')", [P]);
  });
  await db.query("update public.profiles set last_seen_at = now() where id = $1", [P]);
  await db.query(`insert into public.site_visits (session_id, visitor_id, user_agent, latitude, longitude) values ('before', 'v', 'Mozilla/5.0', 51.50735, -0.12776)`);
  const last = sql[activityAt];
  await db.exec(last);
  const read = async () => rows(db, "upgrade", `select (select sum(uses) from public.activity_daily)::int as daily, (select sum(uses) from public.activity_hourly)::int as hourly,
    (select sum(uses) from public.activity_daily_user)::int as mine, (select sum(requests) from public.ai_hourly)::int as ai,
    (select accounts from public.active_counts where grain = 'day')::int as active, (select memory_sent from public.user_totals where user_id = '${P}')::int as sent,
    (select chats_saved from public.user_totals where user_id = '${P}')::int as chats, (select count(*) from public.app_events where used_at is null)::int as unmarked`);
  const once = await read();
  equal("the history goes into the rollups", once?.[0], { daily: 7, hourly: 7, mine: 7, ai: 1, active: 1, sent: 2, chats: 5, unmarked: 0 });
  equal("an old visit row is trimmed", (await rows(db, "visit", "select user_agent, latitude from public.site_visits where session_id = 'before'"))?.[0], { user_agent: null, latitude: 51.5 });
  await db.exec(last);
  equal("a second run adds nothing to the rollups", await read(), once);
  await db.close();
}
