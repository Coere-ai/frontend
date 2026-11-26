-- Coere: the admin panel's people list and the Statistics page's levels.
--
-- Runs after 20261126100000_activity.sql, whose rollups and readers it
-- builds on. Paste into the Supabase SQL editor and run, before the site that
-- calls it deploys. Safe to run again: a second run changes nothing. `npm run
-- db:check` runs every migration twice against a local Postgres and tests
-- what this builds (scripts/db/checks-admin-people.mjs).
--
-- What it adds (docs/accounts.md 9):
--
--   * admin_levels(): the counts the Statistics and Users pages show as they
--     stand now (accounts, organizations, suspended accounts, live devices,
--     memories and chats), added up in the database, so no page reads every
--     user_totals or profiles row to add them itself.
--   * admin_people(): the Users table a page at a time, searchable by
--     username, sorted by chats saved, tokens moved, AI spend, last active or
--     joined, over all time or the last 30 days. A person with usage
--     statistics off reads 0 for every feature count and has no place in the
--     chats or tokens sorts, even for the counts kept from before they
--     turned it off. Spend is billing and always shows.
--   * admin_storage_totals(): each bucket's objects and bytes, one row a
--     bucket, for the Statistics page, which needs only the memory bucket's
--     size and not a row for every account's folder (admin_storage_usage).
--   * admin_activity_peak(), made again so a year in a named time zone stays
--     fast: each table is added up by UTC hour first, and only those hours
--     are moved into the zone, not every rollup row.
--
-- All are for /admin only, through the server's key: security invoker and
-- executable by service_role alone, like admin_usage_by_model. Counts, ids
-- and fixed fields only. Never the placeholder email.

-- Joined, newest first, a page at a time; and a username prefix search.
create index if not exists profiles_created_idx on public.profiles (created_at desc, id desc);
create index if not exists profiles_username_search_idx on public.profiles (lower(username) text_pattern_ops);

-- A sort by the last 30 days adds up a month of one kind's rows for
-- everyone. These carry every column it reads, so it walks the index alone
-- and never jumps around the table.
create index if not exists activity_daily_user_recent_idx on public.activity_daily_user (kind, day) include (user_id, uses, tokens_sent);
create index if not exists usage_daily_recent_idx on public.usage_daily (day, user_id) include (cost_micros, input_tokens, output_tokens);

-- The few people with usage statistics off, so a feature count sort leaves
-- them out with one small index probe a row.
create index if not exists profiles_not_sharing_idx on public.profiles (id) where not share_usage;

create or replace function public.admin_levels()
returns table (accounts bigint, organizations bigint, suspended bigint, live_devices bigint, memories bigint, chats bigint)
language sql
stable
security invoker
set search_path = ''
as $$
  select (select count(*) from public.profiles)::bigint,
         (select count(*) from public.organizations)::bigint,
         (select count(*) from public.profiles p where p.status = 'suspended')::bigint,
         (select count(*) from public.devices d where d.revoked_at is null)::bigint,
         (select coalesce(sum(t.memories), 0) from public.user_totals t)::bigint,
         (select coalesce(sum(t.chats), 0) from public.user_totals t)::bigint;
$$;

-- The Users table, a page of p_limit (at most 200) at a time, newest value
-- first. p_sort is 'chats' (chats saved), 'tokens' (tokens sent into chats),
-- 'spend' (AI cost), 'last_active' or 'joined'. p_window is 'all' or '30d':
-- the numbers are all time, or the last 30 UTC days (today included). A sort
-- by a number over 30 days lists only the people with some of it in those
-- days. p_query keeps the usernames that start with it, any case.
--
-- The next page starts after the last row: its number in p_after_num for
-- the three numbers, its time in p_after_at for joined and last active
-- (null once the page is past everyone ever seen), and its id.
--
-- A person who turned usage statistics off has objected to their feature
-- counts being used. Their counts from before stay stored until they delete
-- them, so here they read 0 and the chats and tokens sorts leave them out:
-- neither a row, a rank nor a page cursor can carry them. Spend is billing
-- and is always shown.
create or replace function public.admin_people(
  p_sort text, p_window text, p_query text, p_limit integer,
  p_after_num bigint, p_after_at timestamptz, p_after_id uuid
) returns table (user_id uuid, username text, display_name text, created_at timestamptz, last_seen_at timestamptz,
                 share_usage boolean, chats_saved bigint, memory_sent bigint, tokens_sent bigint,
                 ai_tokens bigint, cost_micros bigint)
language plpgsql
stable
security invoker
set search_path = ''
-- Each branch is planned for the sort and window it runs with: a plan made
-- for any sort would add up every kind and window it might need.
set plan_cache_mode = force_custom_plan
as $$
declare
  v_limit  integer := least(greatest(coalesce(p_limit, 50), 1), 200);
  v_window text    := coalesce(nullif(p_window, ''), 'all');
  v_query  text    := lower(left(coalesce(p_query, ''), 64));
  v_since  date    := (now() at time zone 'utc')::date - 29;
  v_like   text;
  v_ids    uuid[];
begin
  if p_sort is null or p_sort not in ('chats', 'tokens', 'spend', 'last_active', 'joined') then
    raise exception 'unknown sort' using errcode = '22023';
  end if;
  if v_window not in ('all', '30d') then
    raise exception 'unknown window' using errcode = '22023';
  end if;
  v_like := replace(replace(replace(v_query, '\', '\\'), '%', '\%'), '_', '\_') || '%';

  if v_query <> '' and (v_window = 'all' or p_sort in ('joined', 'last_active')) then
    -- A search: the matching people, each with its sort value, sorted here.
    with c as (
      select p.id, p.created_at, p.last_seen_at from public.profiles p
       where lower(p.username) like v_like and (p_sort not in ('chats', 'tokens') or p.share_usage)
    ), w as (
      select c.id, c.created_at, c.last_seen_at,
             case p_sort when 'chats' then coalesce(t.chats_saved, 0) when 'tokens' then coalesce(t.tokens_sent, 0) else coalesce(t.cost_micros, 0) end as n
        from c left join public.user_totals t on t.user_id = c.id
    )
    select array_agg(x.id order by x.rn) into v_ids from (
      select w.id, row_number() over (order by
               case when p_sort in ('chats', 'tokens', 'spend') then w.n end desc,
               case when p_sort = 'joined' then w.created_at end desc,
               case when p_sort = 'last_active' then w.last_seen_at end desc nulls last,
               w.id desc) as rn
        from w
       where p_after_id is null
          or (p_sort in ('chats', 'tokens', 'spend') and (w.n, w.id) < (p_after_num, p_after_id))
          or (p_sort = 'joined' and (w.created_at, w.id) < (p_after_at, p_after_id))
          or (p_sort = 'last_active' and (
                (p_after_at is not null and (w.last_seen_at is null or (w.last_seen_at, w.id) < (p_after_at, p_after_id)))
             or (p_after_at is null and w.last_seen_at is null and w.id < p_after_id)))
       order by rn limit v_limit
    ) x;

  elsif p_sort = 'joined' then
    -- From here a search is only a filter on the 30 day sums.
    select array_agg(x.id order by x.created_at desc, x.id desc) into v_ids from (
      select p.id, p.created_at from public.profiles p
       where p_after_id is null or (p.created_at, p.id) < (p_after_at, p_after_id)
       order by p.created_at desc, p.id desc limit v_limit
    ) x;

  elsif v_window = 'all' and p_sort = 'chats' then
    -- The running totals' own index, highest first, the people who share alone.
    select array_agg(x.user_id order by x.n desc, x.user_id desc) into v_ids from (
      select t.user_id, t.chats_saved as n from public.user_totals t
       where (p_after_id is null or (t.chats_saved, t.user_id) < (p_after_num, p_after_id))
         and not exists (select 1 from public.profiles p where p.id = t.user_id and not p.share_usage)
       order by t.chats_saved desc, t.user_id desc limit v_limit
    ) x;

  elsif v_window = 'all' and p_sort = 'tokens' then
    select array_agg(x.user_id order by x.n desc, x.user_id desc) into v_ids from (
      select t.user_id, t.tokens_sent as n from public.user_totals t
       where (p_after_id is null or (t.tokens_sent, t.user_id) < (p_after_num, p_after_id))
         and not exists (select 1 from public.profiles p where p.id = t.user_id and not p.share_usage)
       order by t.tokens_sent desc, t.user_id desc limit v_limit
    ) x;

  elsif v_window = 'all' or p_sort = 'last_active' then
    -- The indexed walks admin_user_activity already makes, for spend and last active.
    select array_agg(a.user_id order by a.ord) into v_ids
      from public.admin_user_activity(p_sort, v_limit, p_after_num, p_after_at, p_after_id) with ordinality as a(user_id, username, display_name,
             created_at, last_seen_at, share_usage, chats_saved, memory_sent, tokens_sent, tokens_saved, requests, ai_tokens, cost_micros, ord);

  elsif p_sort = 'spend' then
    select array_agg(x.user_id order by x.n desc, x.user_id desc) into v_ids from (
      select y.user_id, y.n from (
        select u.user_id, sum(u.cost_micros)::bigint as n from public.usage_daily u where u.day >= v_since group by u.user_id
      ) y
       where y.n > 0 and (p_after_id is null or (y.n, y.user_id) < (p_after_num, p_after_id))
         and (v_query = '' or y.user_id in (select p.id from public.profiles p where lower(p.username) like v_like))
       order by y.n desc, y.user_id desc limit v_limit
    ) x;

  else
    select array_agg(x.user_id order by x.n desc, x.user_id desc) into v_ids from (
      select y.user_id, y.n from (
        select a.user_id, sum(case when p_sort = 'chats' then a.uses else a.tokens_sent end)::bigint as n
          from public.activity_daily_user a
         where a.day >= v_since and a.kind = any (case when p_sort = 'chats' then array['extract_chat'] else array['context_import', 'transfer'] end)
         group by a.user_id
      ) y
       where y.n > 0 and (p_after_id is null or (y.n, y.user_id) < (p_after_num, p_after_id))
         and (v_query = '' or y.user_id in (select p.id from public.profiles p where lower(p.username) like v_like))
         and not exists (select 1 from public.profiles p where p.id = y.user_id and not p.share_usage)
       order by y.n desc, y.user_id desc limit v_limit
    ) x;
  end if;

  if v_ids is null then
    return;
  end if;

  return query
  with page as (select i.id, i.ord from unnest(v_ids) with ordinality as i(id, ord)),
  acts as (
    select a.user_id,
           sum(a.uses) filter (where a.kind = 'extract_chat') as chats,
           sum(a.uses) filter (where a.kind in ('context_import', 'transfer')) as sent_count,
           sum(a.tokens_sent) as sent
      from public.activity_daily_user a
     where v_window = '30d' and a.user_id = any (v_ids) and a.day >= v_since
     group by a.user_id
  ), spend as (
    select u.user_id, sum(u.input_tokens + u.output_tokens) as tokens, sum(u.cost_micros) as cost
      from public.usage_daily u
     where v_window = '30d' and u.user_id = any (v_ids) and u.day >= v_since
     group by u.user_id
  )
  select p.id, p.username, p.display_name, p.created_at, p.last_seen_at, p.share_usage,
         case when not p.share_usage then 0 when v_window = 'all' then coalesce(t.chats_saved, 0) else coalesce(a.chats, 0) end::bigint,
         case when not p.share_usage then 0 when v_window = 'all' then coalesce(t.memory_sent, 0) else coalesce(a.sent_count, 0) end::bigint,
         case when not p.share_usage then 0 when v_window = 'all' then coalesce(t.tokens_sent, 0) else coalesce(a.sent, 0) end::bigint,
         case when v_window = 'all' then coalesce(t.input_tokens + t.output_tokens, 0) else coalesce(s.tokens, 0) end::bigint,
         case when v_window = 'all' then coalesce(t.cost_micros, 0) else coalesce(s.cost, 0) end::bigint
    from page g
    join public.profiles p on p.id = g.id
    left join public.user_totals t on t.user_id = p.id
    left join acts a on a.user_id = p.id
    left join spend s on s.user_id = p.id
   order by g.ord;
end;
$$;

-- Each bucket's objects and bytes, one row a bucket. The Statistics page
-- polls it each minute for the memory bucket's size; admin_storage_usage,
-- with a row for every account's folder, stays for the Database and Cost
-- pages, which list the folders.
create or replace function public.admin_storage_totals()
returns table (bucket_id text, objects bigint, bytes bigint)
language sql
stable
security invoker
set search_path = ''
as $$
  select b.id::text, count(o.id)::bigint, coalesce(sum((o.metadata ->> 'size')::bigint), 0)::bigint
    from storage.buckets b
    left join storage.objects o on o.bucket_id = b.id
   group by b.id
   order by 1;
$$;

-- Peak times, as 20261126100000_activity made them: the range's hours by day
-- of week (0 is Sunday) and hour in time zone p_tz, with how many hours of
-- the range fall in each cell. The same answer, read faster: each rollup is
-- added up by UTC hour first and joined on the hour, so a year moves about
-- nine thousand hours into the zone, not every kind and AI row of every hour.
create or replace function public.admin_activity_peak(p_from date, p_to date, p_tz text)
returns table (dow smallint, hour smallint, hours bigint, chats_saved bigint, memory_sent bigint, tokens_sent bigint,
               uses bigint, active_accounts bigint, ai_requests bigint, ai_tokens bigint)
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_tz   text := public.activity_zone(p_tz);
  v_from timestamptz;
  v_to   timestamptz;
begin
  select r.range_from::timestamp at time zone v_tz, (r.range_to + 1)::timestamp at time zone v_tz
    into v_from, v_to from public.activity_range(p_from, p_to) r;
  return query
  with cells as (
    select extract(dow from z.t)::smallint as dow, extract(hour from z.t)::smallint as hour, count(*)::bigint as hours
      from generate_series(v_from, v_to - interval '1 hour', interval '1 hour') g, lateral (select g at time zone v_tz as t) z
     group by 1, 2
  ), hours as (
    -- Every whole UTC hour of the range, as the rollups key them. In a zone
    -- half an hour off UTC the range starts mid hour, so the first is after it.
    select g as at from generate_series(date_trunc('hour', v_from), v_to - interval '1 hour', interval '1 hour') g where g >= v_from
  ), acts as (
    select a.hour as at,
           sum(a.uses) filter (where a.kind = 'extract_chat') as chats,
           sum(a.uses) filter (where a.kind in ('context_import', 'transfer')) as sent_count,
           sum(a.tokens_sent) as sent, sum(a.uses) as uses
      from public.activity_hourly a where a.hour >= v_from and a.hour < v_to group by a.hour
  ), ai as (
    select h.hour as at, sum(h.requests) as requests, sum(h.input_tokens + h.output_tokens) as tokens
      from public.ai_hourly h where h.hour >= v_from and h.hour < v_to group by h.hour
  ), zoned as (
    select extract(dow from z.t)::smallint as dow, extract(hour from z.t)::smallint as hour,
           sum(a.chats) as chats, sum(a.sent_count) as sent_count, sum(a.sent) as sent, sum(a.uses) as uses,
           sum(v.accounts) as accounts, sum(i.requests) as requests, sum(i.tokens) as tokens
      from hours x
      left join acts a on a.at = x.at
      left join public.active_counts v on v.grain = 'hour' and v.at = x.at
      left join ai i on i.at = x.at,
      lateral (select x.at at time zone v_tz as t) z
     group by 1, 2
  )
  select c.dow, c.hour, c.hours, coalesce(s.chats, 0)::bigint, coalesce(s.sent_count, 0)::bigint, coalesce(s.sent, 0)::bigint,
         coalesce(s.uses, 0)::bigint, coalesce(s.accounts, 0)::bigint, coalesce(s.requests, 0)::bigint, coalesce(s.tokens, 0)::bigint
    from cells c
    left join zoned s on s.dow = c.dow and s.hour = c.hour
   order by c.dow, c.hour;
end;
$$;

-- Grants ------------------------------------------------------------------------

revoke all on function public.admin_levels() from public, anon, authenticated;
revoke all on function public.admin_people(text, text, text, integer, bigint, timestamptz, uuid) from public, anon, authenticated;
revoke all on function public.admin_storage_totals() from public, anon, authenticated;
revoke all on function public.admin_activity_peak(date, date, text) from public, anon, authenticated;
grant execute on function public.admin_levels() to service_role;
grant execute on function public.admin_storage_totals() to service_role;
grant execute on function public.admin_activity_peak(date, date, text) to service_role;
grant execute on function public.admin_people(text, text, text, integer, bigint, timestamptz, uuid) to service_role;

-- So the Data API sees the new functions at once.
notify pgrst, 'reload schema';
