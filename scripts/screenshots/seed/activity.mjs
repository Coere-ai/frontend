// Seeds the activity the admin's Statistics and Users pages draw: each
// person's chats saved and memory sent by day, AI and hour since they joined,
// and the product's rollups added up from exactly those rows, so the year
// graph, the peak times, the breakdowns and the Users table agree. A few
// people have usage statistics off and have no feature counts at all, as
// record_app_events keeps none for them. Theo Park shared for months and
// then turned it off without deleting what was kept, so his rows stay and
// the admin pages must show none of them. Metered AI calls by hour are the
// usage seed's days spread over the day. Every number comes from a hash of
// the person's id and the day, so every run draws the same pictures. All
// the people are invented (people.mjs).

const AIS = ["chatgpt", "claude", "gemini", "perplexity", "copilot", "deepseek", "grok", "kimi", "meta_ai"];

/** Shared, then turned usage statistics off, with his counts from before kept. */
export const STOPPED_SHARING = "theo_park";

export async function seedActivity(db, { mayaId }) {
  await db.exec(`
    create or replace function pg_temp.h(t text) returns double precision language sql immutable as
      $$ select ('x' || substr(md5(t), 1, 7))::bit(28)::int / 268435455.0 $$;

    -- About one in sixteen people turned usage statistics off. Never Maya, whose page shows her own graphs,
    -- and never Theo, who turns it off below, after his counts were kept.
    update public.profiles set share_usage = false, share_usage_at = now() - interval '3 days'
     where id <> '${mayaId}' and username <> '${STOPPED_SHARING}' and pg_temp.h(id::text || 'share') < 0.06;
    update public.profiles set last_seen_at = coalesce(last_seen_at, now() - interval '2 days') where username = '${STOPPED_SHARING}';

    create temp table seed_days as
    with people as (
      select p.id, p.created_at, pg_temp.h(p.id::text || 'level') as level,
             (array[${AIS.map((a) => `'${a}'`).join(", ")}])[1 + floor(power(pg_temp.h(p.id::text || 'ai'), 2.2) * 9)::int] as main_ai,
             (array[${AIS.map((a) => `'${a}'`).join(", ")}])[1 + floor(pg_temp.h(p.id::text || 'ai2') * 9)::int] as other_ai,
             8 + floor(pg_temp.h(p.id::text || 'peak') * 12)::int as peak, p.last_seen_at
        from public.profiles p
       where p.share_usage and (p.last_seen_at is not null)
    ), days as (
      select p.id, p.created_at, p.level, p.main_ai, p.other_ai, p.peak, d::date as day, extract(dow from d)::int as dow
        -- Up to today, or for someone not seen in a week, up to the day they were last seen.
        from people p, generate_series(date_trunc('day', p.created_at),
                                       date_trunc('day', case when p.last_seen_at < now() - interval '7 days' then p.last_seen_at else now() end), interval '1 day') d
    )
    select id, day, dow, main_ai, other_ai,
           (peak + floor(pg_temp.h(id::text || day::text || 'hour') * 5)::int - 2 + 24) % 24 as hour,
           case when id = '${mayaId}' then 0.9 else level end as level,
           pg_temp.h(id::text || day::text) as roll
      from days
     where pg_temp.h(id::text || day::text) < (case when dow in (0, 6) then 0.25 else 0.6 end) * (0.4 + (case when id = '${mayaId}' then 0.9 else level end));

    create temp table seed_uses as
    select id, day, dow, hour, kind, ai, uses, tokens_sent from (
      select id, day, dow, hour, 'extract_chat' as kind, case when roll < 0.08 then other_ai else main_ai end as ai,
             1 + floor(pg_temp.h(id::text || day::text || 'c') * 9 * level)::bigint as uses, 0::bigint as tokens_sent from seed_days
      union all
      select id, day, dow, hour, 'context_import', main_ai, n, n * (900 + floor(pg_temp.h(id::text || day::text || 't') * 2600))::bigint from (
        select *, floor(pg_temp.h(id::text || day::text || 'i') * 4 * level)::bigint as n from seed_days) x where n > 0
      union all
      select id, day, dow, hour, 'transfer', other_ai, 1, (1500 + floor(pg_temp.h(id::text || day::text || 'tt') * 6000))::bigint
        from seed_days where pg_temp.h(id::text || day::text || 'x') < 0.12
      union all
      select id, day, dow, hour, 'memory_search', '', 1 + floor(pg_temp.h(id::text || day::text || 's') * 6)::bigint, 0 from seed_days
      union all
      select id, day, dow, hour, 'cori_chat', '', 1, 0 from seed_days where pg_temp.h(id::text || day::text || 'k') < 0.2
    ) u;

    insert into public.activity_daily_user (user_id, day, kind, ai, uses, tokens_saved, tokens_sent)
    select id, day, kind, ai, sum(uses), 0, sum(tokens_sent) from seed_uses group by 1, 2, 3, 4;

    insert into public.activity_daily (day, kind, ai, uses, tokens_saved, tokens_sent)
    select day, kind, ai, sum(uses), 0, sum(tokens_sent) from seed_uses group by 1, 2, 3;

    insert into public.activity_hourly (hour, kind, ai, uses, tokens_saved, tokens_sent)
    select (day + make_interval(hours => hour)) at time zone 'utc', kind, ai, sum(uses), 0, sum(tokens_sent) from seed_uses group by 1, 2, 3;

    insert into public.activity_user_hours (user_id, month, dow, hour, uses, chats_saved, memory_sent, tokens_sent)
    select id, date_trunc('month', day)::date, dow, hour, sum(uses),
           coalesce(sum(uses) filter (where kind = 'extract_chat'), 0), coalesce(sum(uses) filter (where kind in ('context_import', 'transfer')), 0), sum(tokens_sent)
      from seed_uses group by 1, 2, 3, 4;

    update public.user_totals t set chats_saved = s.chats, memory_sent = s.sent, tokens_sent = s.tokens
      from (select id, coalesce(sum(uses) filter (where kind = 'extract_chat'), 0) as chats, coalesce(sum(uses) filter (where kind in ('context_import', 'transfer')), 0) as sent,
                   sum(tokens_sent) as tokens from seed_uses group by id) s
     where t.user_id = s.id;

    -- Who was active when: the days and hours people used Coere, and the seed's own last seen times.
    delete from public.active_counts;
    create temp table seed_seen as
      select distinct id, (day + make_interval(hours => hour)) at time zone 'utc' as at from seed_days
      union select id, last_seen_at from public.profiles where last_seen_at is not null;
    insert into public.active_counts (grain, at, accounts)
    select g, date_trunc(g, at, 'UTC'), count(distinct id) from seed_seen, unnest(array['hour', 'day', 'week', 'month']) g group by 1, 2;

    -- Theo turns usage statistics off now. What was kept from before stays until he deletes it.
    update public.profiles set share_usage = false, share_usage_at = now() - interval '1 day' where username = '${STOPPED_SHARING}';

    -- Metered calls by hour: each day's calls per model, spread over the hours people work.
    delete from public.ai_hourly;
    insert into public.ai_hourly (hour, model, requests, input_tokens, output_tokens, cache_write_tokens, cache_read_tokens, cost_micros)
    select (m.day + make_interval(hours => h)) at time zone 'utc', m.model,
           round(m.requests * w.share), round(m.input_tokens * w.share), round(m.output_tokens * w.share),
           round(m.cache_write_tokens * w.share), round(m.cache_read_tokens * w.share), round(m.cost_micros * w.share)
      from public.usage_model_daily m,
           (select h, (1.2 + sin((h - 9) / 24.0 * 2 * pi())) / sum(1.2 + sin((h - 9) / 24.0 * 2 * pi())) over () as share from generate_series(0, 23) h) w;
  `);
}
