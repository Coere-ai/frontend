// node scripts/db/perf-activity.mjs [out dir]
//
// Times the activity readers of migration 20261126100000_activity, and the
// people list, levels, storage totals and peak times of
// 20261126300000_admin_people, on a real
// Postgres at launch scale: 100,000 accounts, a year of rollups the size 50
// million feature counts make, and 5 million raw app_events rows. Each admin
// reader must answer under 300 ms, and record_app_events_capped under 20 ms
// at the 95th percentile. It writes each reader's EXPLAIN (ANALYZE, BUFFERS),
// with the plans of the statements inside it, to the out dir, and exits non
// zero when a bound is missed.
//
// It needs a Postgres 16 it may drop and make a database on, reached through
// psql and the usual PGHOST, PGPORT and PGUSER. A throwaway one:
//
//   initdb -D <dir>/data -U postgres --auth=trust
//   pg_ctl -D <dir>/data -o "-p 55436 -k <dir> -c listen_addresses=''" start
//   PGHOST=<dir> PGPORT=55436 PGUSER=postgres node scripts/db/perf-activity.mjs <dir>/out
//
// The raw rows are inserted directly, since 5 million function calls would
// take hours; the function is then timed on top of them. Every name in the
// seed is made up.

import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { SUPABASE_STUBS } from "./supabase-stubs.mjs";

const DB = process.env.PERF_DB ?? "coere_perf";
const USERS = Number(process.env.PERF_USERS ?? 100_000);
const RAW = Number(process.env.PERF_RAW ?? 5_000_000);
const OUT = process.argv[2] ?? "perf-activity";
const READER_MS = 300;
const RECORD_P95_MS = 20;

const MIGRATIONS = ["20261103000000_coere.sql", "20261124000000_build_lane_holds.sql", "20261125000000_proxy_settle.sql", "20261126100000_activity.sql", "20261126300000_admin_people.sql"].map((name) =>
  fileURLToPath(new URL(`../../supabase/migrations/${name}`, import.meta.url)),
);

function psql(sql, { db = DB, quiet = true } = {}) {
  const args = ["-X", "-v", "ON_ERROR_STOP=1", "-d", db, ...(quiet ? ["-q", "-At"] : [])];
  const r = spawnSync("psql", args, { input: sql, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  if (r.status !== 0) throw new Error(`psql failed: ${r.stderr.slice(0, 2000)}`);
  return { out: r.stdout, err: r.stderr };
}

const step = (name, sql) => {
  const t = Date.now();
  psql(sql);
  console.log(`${name}: ${((Date.now() - t) / 1000).toFixed(1)} s`);
};

// Roles live across databases, so a second run must not make them again.
const stubs = SUPABASE_STUBS.replace(/create role (\w+) ([^;]*);/g, (_, role, rest) =>
  `do $r$ begin if not exists (select 1 from pg_roles where rolname = '${role}') then create role ${role} ${rest}; end if; end $r$;`,
);

const SEED = `
set synchronous_commit = off;
insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at)
select gen_random_uuid(), 'person' || g || '@users.coere.ai', jsonb_build_object('username', 'person_' || g), now() - (g % 365) * interval '1 day'
  from generate_series(1, ${USERS}) g;

create table perf_people as select row_number() over (order by id) as n, id from public.profiles;
create unique index on perf_people (n);

-- Six in ten seen in the last 60 days, through the trigger as device_auth writes it.
update public.profiles set last_seen_at = now() - random() * interval '60 days' where random() < 0.6;
update public.profiles set share_usage = false, share_usage_at = now() where random() < 0.05;
update public.user_totals set chats_saved = (random() * 3000)::bigint, memory_sent = (random() * 400)::bigint,
  tokens_sent = (random() * 4000000)::bigint, cost_micros = (random() * 20000000)::bigint, requests = (random() * 5000)::bigint;

-- A year of the product's hours: 4 kinds by 10 AIs.
insert into public.activity_hourly (hour, kind, ai, uses, tokens_saved, tokens_sent)
select h, k, a, (random() * 400)::bigint, 0, case when k in ('context_import', 'transfer') then (random() * 900000)::bigint else 0 end
  from generate_series(date_trunc('hour', now()) - interval '365 days', date_trunc('hour', now()), interval '1 hour') h,
       unnest(array['extract_chat', 'context_import', 'transfer', 'memory_search']) k,
       unnest(array['chatgpt', 'claude', 'gemini', 'deepseek', 'kimi', 'perplexity', 'grok', 'copilot', 'meta_ai', 'other']) a;
insert into public.activity_daily (day, kind, ai, uses, tokens_saved, tokens_sent)
select (hour at time zone 'utc')::date, kind, ai, sum(uses), sum(tokens_saved), sum(tokens_sent) from public.activity_hourly group by 1, 2, 3;

-- Thirty days a person over the year, 2 kinds a day: 6 million rows at 100,000 people, about
-- what 50 million counts make once a day's counts of a kind and AI share a row.
insert into public.activity_daily_user (user_id, day, kind, ai, uses, tokens_saved, tokens_sent)
select p.id, current_date - ((p.n * 7 + g * 12) % 365)::int, k, (array['chatgpt', 'claude', 'gemini'])[1 + (p.n + g) % 3],
       1 + (random() * 40)::bigint, 0, case when k = 'context_import' then (random() * 50000)::bigint else 0 end
  from perf_people p, generate_series(1, 30) g, unnest(array['extract_chat', 'context_import']) k
on conflict do nothing;

insert into public.activity_user_hours (user_id, month, dow, hour, uses, chats_saved, memory_sent, tokens_sent)
select p.id, (date_trunc('month', current_date) - m * interval '1 month')::date, ((p.n + c) % 7)::smallint, ((p.n * 3 + c * 5) % 24)::smallint,
       1 + (random() * 90)::bigint, (random() * 60)::bigint, (random() * 8)::bigint, (random() * 90000)::bigint
  from perf_people p, generate_series(0, 11) m, generate_series(1, 2) c
on conflict do nothing;

insert into public.ai_hourly (hour, model, requests, input_tokens, output_tokens, cost_micros)
select h, m, (random() * 3000)::bigint, (random() * 9000000)::bigint, (random() * 900000)::bigint, (random() * 40000000)::bigint
  from generate_series(date_trunc('hour', now()) - interval '365 days', date_trunc('hour', now()), interval '1 hour') h,
       unnest(array['claude-haiku-5-5', 'claude-sonnet-5-5', '']) m;

insert into public.active_counts (grain, at, accounts)
select g, date_trunc(g, t), (random() * 20000)::bigint
  from (values ('hour'), ('day'), ('week'), ('month')) v(g),
       generate_series(now() - interval '365 days', now() - interval '61 days', interval '1 hour') t
on conflict do nothing;

insert into public.usage_daily (user_id, day, requests, input_tokens, output_tokens, cost_micros)
select p.id, current_date - ((p.n * 11 + g * 17) % 365)::int, (random() * 200)::bigint, (random() * 900000)::bigint, (random() * 90000)::bigint, (random() * 900000)::bigint
  from perf_people p, generate_series(1, 20) g
on conflict do nothing;

insert into public.daily_totals (day, new_users, requests, input_tokens, output_tokens, cost_micros)
select current_date - g, (random() * 400)::int, (random() * 900000)::bigint, (random() * 9e9)::bigint, (random() * 9e8)::bigint, (random() * 9e9)::bigint
  from generate_series(0, 400) g
on conflict (day) do update set requests = excluded.requests, input_tokens = excluded.input_tokens, output_tokens = excluded.output_tokens, cost_micros = excluded.cost_micros;

-- Six in ten people have a backup: the copy and its index in the memory bucket.
insert into storage.objects (bucket_id, name, metadata)
select 'memory', p.id || '/' || f, jsonb_build_object('size', (200000 + random() * 4000000)::bigint)
  from perf_people p, unnest(array['memory.coere', 'index.json']) f where p.n % 5 < 3;

-- The raw feature counts, over 25 months, some of them from today.
insert into public.app_events (user_id, kind, count, tokens_saved, ai, used_at, tokens_sent, created_at)
select p.id, (array['extract_chat', 'context_import', 'memory_search', 'transfer'])[1 + g % 4], 1 + g % 30, 0,
       (array['chatgpt', 'claude', 'gemini'])[1 + g % 3], t, 0, t
  from (select g, 1 + (g::bigint * 7919) % ${USERS} as n, now() - ((g % 760) * interval '1 day') - (g % 24) * interval '1 hour' as t from generate_series(1, ${RAW}) g) s
  join perf_people p on p.n = s.n;

analyze;
`;

const READERS = [
  ["totals-30d", "select * from public.admin_activity_totals(current_date - 29, current_date)"],
  ["totals-year", "select * from public.admin_activity_totals(current_date - 364, current_date)"],
  ["days-year", "select * from public.admin_activity_days(current_date - 364, current_date)"],
  ["days-400", "select * from public.admin_activity_days('2000-01-01', current_date)"],
  ["peak-30d-utc", "select * from public.admin_activity_peak(current_date - 29, current_date, 'UTC')"],
  ["peak-year-zone", "select * from public.admin_activity_peak(current_date - 364, current_date, 'America/New_York')"],
  ["breakdown-year", "select * from public.admin_activity_breakdown(current_date - 364, current_date, 'all')"],
  ["breakdown-year-month", "select * from public.admin_activity_breakdown(current_date - 364, current_date, 'month')"],
  ["users-chats", "select * from public.admin_user_activity('chats', 50, null, null, null)"],
  ["users-tokens", "select * from public.admin_user_activity('tokens', 50, null, null, null)"],
  ["users-spend", "select * from public.admin_user_activity('spend', 50, null, null, null)"],
  ["users-last-active", "select * from public.admin_user_activity('last_active', 50, null, null, null)"],
  ["users-chats-deep", "select * from public.admin_user_activity('chats', 50, (select chats_saved from public.user_totals order by chats_saved desc, user_id desc offset 60000 limit 1), null, (select user_id from public.user_totals order by chats_saved desc, user_id desc offset 60000 limit 1))"],
  ["users-last-active-deep", "select * from public.admin_user_activity('last_active', 50, null, (select last_seen_at from public.profiles where last_seen_at is not null order by last_seen_at desc, id desc offset 50000 limit 1), (select id from public.profiles where last_seen_at is not null order by last_seen_at desc, id desc offset 50000 limit 1))"],
  ["levels", "select * from public.admin_levels()"],
  ["storage-totals", "select * from public.admin_storage_totals()"],
  ["peak-year-utc", "select * from public.admin_activity_peak(current_date - 364, current_date, 'UTC')"],
  ["peak-year-half-hour-zone", "select * from public.admin_activity_peak(current_date - 364, current_date, 'Asia/Kolkata')"],
  ["people-joined", "select * from public.admin_people('joined', 'all', '', 50, null, null, null)"],
  ["people-joined-deep", "select * from public.admin_people('joined', 'all', '', 50, null, (select created_at from public.profiles order by created_at desc, id desc offset 60000 limit 1), (select id from public.profiles order by created_at desc, id desc offset 60000 limit 1))"],
  ["people-chats", "select * from public.admin_people('chats', 'all', '', 50, null, null, null)"],
  ["people-last-active", "select * from public.admin_people('last_active', 'all', '', 50, null, null, null)"],
  ["people-chats-30d", "select * from public.admin_people('chats', '30d', '', 50, null, null, null)"],
  ["people-tokens-30d", "select * from public.admin_people('tokens', '30d', '', 50, null, null, null)"],
  ["people-spend-30d", "select * from public.admin_people('spend', '30d', '', 50, null, null, null)"],
  ["people-search", "select * from public.admin_people('chats', 'all', 'person_42', 50, null, null, null)"],
  ["people-search-wide", "select * from public.admin_people('joined', 'all', 'p', 50, null, null, null)"],
  ["people-search-wide-30d", "select * from public.admin_people('spend', '30d', 'p', 50, null, null, null)"],
  ["user-days-year", "select * from public.admin_user_days((select id from perf_people where n = 4242), current_date - 364, current_date)"],
  ["user-breakdown-year", "select * from public.admin_user_breakdown((select id from perf_people where n = 4242), current_date - 364, current_date)"],
  ["user-peak-year", "select * from public.admin_user_peak((select id from perf_people where n = 4242), current_date - 364, current_date, 'Europe/Berlin')"],
];

// The plans of the statements inside each function come back as notices.
const EXPLAIN_SETUP = `load 'auto_explain';
set auto_explain.log_min_duration = 0; set auto_explain.log_analyze = on; set auto_explain.log_buffers = on;
set auto_explain.log_nested_statements = on; set auto_explain.log_level = notice; set client_min_messages = notice;
`;

const RECORD = `
do $$
declare
  v_people uuid[] := array(select id from perf_people where n % 200 = 0);
  v_batch jsonb := '[{"kind":"extract_chat","count":12,"ai":"claude"},{"kind":"extract_chat","count":4,"ai":"chatgpt"},
    {"kind":"context_import","count":2,"tokensSaved":9000,"tokensSent":4000,"ai":"gemini"},{"kind":"transfer","count":1,"tokensSaved":0,"tokensSent":30000,"ai":"claude"},
    {"kind":"memory_search","count":20},{"kind":"cori_chat","count":3},{"kind":"voice","count":2},{"kind":"rewrite","count":1},
    {"kind":"extract_all","count":1,"ai":"claude"},{"kind":"memory_built","count":1}]';
  v_t timestamptz;
begin
  create temp table perf_record (ms double precision);
  for i in 1 .. 500 loop
    v_t := clock_timestamp();
    perform public.record_app_events_capped(v_people[1 + i % array_length(v_people, 1)], null, v_batch, 20000, 200000000, 200000000);
    insert into perf_record values (extract(epoch from clock_timestamp() - v_t) * 1000);
  end loop;
end;
$$;
select round(percentile_cont(0.5) within group (order by ms)::numeric, 2) || ' ' || round(percentile_cont(0.95) within group (order by ms)::numeric, 2) from perf_record;
`;

function main() {
  mkdirSync(OUT, { recursive: true });
  psql(`drop database if exists ${DB}; create database ${DB};`, { db: "postgres" });
  step("stubs and migrations", [stubs, ...MIGRATIONS.map((f) => readFileSync(f, "utf8"))].join("\n;\n"));
  step(`seed ${USERS} people and ${RAW} raw rows`, SEED);
  const sizes = psql(`select relname || ' ' || n_live_tup from pg_stat_user_tables where relname in
    ('profiles', 'objects', 'app_events', 'activity_hourly', 'activity_daily', 'activity_daily_user', 'activity_user_hours', 'ai_hourly', 'active_counts', 'usage_daily') order by 1`).out;
  const report = [`rows:\n${sizes}`];
  let failed = 0;
  for (const [name, sql] of READERS) {
    const ms = [];
    for (let i = 0; i < 4; i += 1) {
      const t = psql(`\\timing on\n${sql};`, { quiet: false }).out.match(/Time: ([\d.]+) ms/);
      ms.push(Number(t?.[1] ?? NaN));
    }
    const warm = Math.max(...ms.slice(1));
    const plan = psql(`${EXPLAIN_SETUP}explain (analyze, buffers) ${sql};`, { quiet: false });
    writeFileSync(`${OUT}/${name}.txt`, `${sql}\n\n${plan.out}\n${plan.err}`);
    const ok = warm < READER_MS;
    if (!ok) failed += 1;
    report.push(`${ok ? "ok  " : "SLOW"} ${name}: first ${ms[0].toFixed(1)} ms, warm worst ${warm.toFixed(1)} ms`);
  }
  const [p50, p95] = psql(RECORD).out.trim().split("\n").at(-1).split(" ").map(Number);
  if (!(p95 < RECORD_P95_MS)) failed += 1;
  report.push(`${p95 < RECORD_P95_MS ? "ok  " : "SLOW"} record_app_events_capped, 10 entries: p50 ${p50} ms, p95 ${p95} ms`);
  const text = report.join("\n");
  writeFileSync(`${OUT}/summary.txt`, `${text}\n`);
  console.log(text);
  process.exitCode = failed === 0 ? 0 : 1;
}

main();
