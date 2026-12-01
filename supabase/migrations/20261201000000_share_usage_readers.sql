-- Coere: the admin per person readers honour the usage statistics choice.
--
-- Runs after 20261126300000_admin_people.sql. Paste into the Supabase SQL
-- editor and run. Safe to run again: every statement is create or replace,
-- revoke or grant, so a second run changes nothing. `npm run db:check` runs
-- every migration twice and tests this (scripts/db/checks-share-usage.mjs).
--
-- A person who turned usage statistics off has objected to their feature
-- counts being used (docs/accounts.md 9). admin_people already read them as
-- 0, but the readers below it still answered them: admin_user_activity gave
-- the running totals and ranked the person in its chats and tokens sorts,
-- and admin_user_days, admin_user_breakdown and admin_user_peak answered the
-- days, kinds and hours kept from before the choice. The site skipped those
-- calls, so only the database function itself was wrong; now it is right
-- whoever calls it.
--
--   * admin_user_activity(): feature counts read 0 while a person does not
--     share, and the chats and tokens sorts leave them out, so neither a row,
--     a rank nor a page cursor carries them. Spend and requests stay: they
--     are billing.
--   * admin_user_days(): the feature counts read 0 every day; the AI use
--     stays.
--   * admin_user_breakdown() and admin_user_peak(): no rows.
--
-- The counts kept from before stay stored until the person deletes them,
-- as before. Same names, arguments and columns, so the site needs no change
-- and keeps working before this runs.

-- The per person table, a page at a time, sorted by p_sort: 'chats' (chats
-- saved), 'tokens' (tokens sent into chats), 'spend' (AI cost) or
-- 'last_active'. The next page starts after the last row's sort value and
-- id: p_after_num for the three numbers, p_after_at for last active (null
-- once the page is past everyone ever seen). Never the email: accounts hold
-- a placeholder address, and the username and display name name the person.
-- A person with usage statistics off has objected to their feature counts
-- being used: here they read 0, and the chats and tokens sorts leave the
-- person out, so neither a row, a rank nor a page cursor carries them.
-- Spend is billing and is always shown.
create or replace function public.admin_user_activity(
  p_sort text, p_limit integer, p_after_num bigint, p_after_at timestamptz, p_after_id uuid
) returns table (user_id uuid, username text, display_name text, created_at timestamptz, last_seen_at timestamptz,
                 share_usage boolean, chats_saved bigint, memory_sent bigint, tokens_sent bigint, tokens_saved bigint,
                 requests bigint, ai_tokens bigint, cost_micros bigint)
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 200);
begin
  if p_sort = 'last_active' then
    return query
    with page as (
      (select p.id, p.last_seen_at from public.profiles p
        where p.last_seen_at is not null
          and (p_after_id is null or (p_after_at is not null and (p.last_seen_at, p.id) < (p_after_at, p_after_id)))
        order by p.last_seen_at desc, p.id desc limit v_limit)
      union all
      (select p.id, p.last_seen_at from public.profiles p
        where p.last_seen_at is null and (p_after_at is null and (p_after_id is null or p.id < p_after_id) or p_after_at is not null)
        order by p.id desc limit v_limit)
    ), top as (
      select pg.id, pg.last_seen_at from page pg order by pg.last_seen_at desc nulls last, pg.id desc limit v_limit
    )
    select p.id, p.username, p.display_name, p.created_at, p.last_seen_at, p.share_usage,
           case when p.share_usage then coalesce(ut.chats_saved, 0) else 0 end::bigint,
           case when p.share_usage then coalesce(ut.memory_sent, 0) else 0 end::bigint,
           case when p.share_usage then coalesce(ut.tokens_sent, 0) else 0 end::bigint,
           case when p.share_usage then coalesce(ut.tokens_saved, 0) else 0 end::bigint,
           coalesce(ut.requests, 0), coalesce(ut.input_tokens + ut.output_tokens, 0), coalesce(ut.cost_micros, 0)
      from top t join public.profiles p on p.id = t.id left join public.user_totals ut on ut.user_id = p.id
     order by p.last_seen_at desc nulls last, p.id desc;
  elsif p_sort in ('chats', 'tokens', 'spend') then
    return query
    with top as (
      select ut.user_id from public.user_totals ut
       where p_sort = 'chats' and (p_after_id is null or (ut.chats_saved, ut.user_id) < (p_after_num, p_after_id))
         and not exists (select 1 from public.profiles np where np.id = ut.user_id and not np.share_usage)
       order by ut.chats_saved desc, ut.user_id desc limit v_limit
    ), top_tokens as (
      select ut.user_id from public.user_totals ut
       where p_sort = 'tokens' and (p_after_id is null or (ut.tokens_sent, ut.user_id) < (p_after_num, p_after_id))
         and not exists (select 1 from public.profiles np where np.id = ut.user_id and not np.share_usage)
       order by ut.tokens_sent desc, ut.user_id desc limit v_limit
    ), top_spend as (
      select ut.user_id from public.user_totals ut
       where p_sort = 'spend' and (p_after_id is null or (ut.cost_micros, ut.user_id) < (p_after_num, p_after_id))
       order by ut.cost_micros desc, ut.user_id desc limit v_limit
    ), ids as (select * from top union all select * from top_tokens union all select * from top_spend)
    select p.id, p.username, p.display_name, p.created_at, p.last_seen_at, p.share_usage,
           case when p.share_usage then ut.chats_saved else 0 end::bigint,
           case when p.share_usage then ut.memory_sent else 0 end::bigint,
           case when p.share_usage then ut.tokens_sent else 0 end::bigint,
           case when p.share_usage then ut.tokens_saved else 0 end::bigint,
           ut.requests, ut.input_tokens + ut.output_tokens, ut.cost_micros
      from ids i join public.user_totals ut on ut.user_id = i.user_id join public.profiles p on p.id = i.user_id
     order by case p_sort when 'chats' then ut.chats_saved when 'tokens' then ut.tokens_sent else ut.cost_micros end desc, p.id desc;
  else
    raise exception 'unknown sort' using errcode = '22023';
  end if;
end;
$$;

-- One person's days over the range: their feature counts while they share
-- usage statistics (0 while they do not, even the days kept from before),
-- and their metered AI use always, as billing.
create or replace function public.admin_user_days(p_user uuid, p_from date, p_to date)
returns table (day date, chats_saved bigint, memory_sent bigint, tokens_sent bigint, tokens_saved bigint, uses bigint,
               ai_requests bigint, ai_tokens bigint, ai_cost_micros bigint)
language sql
stable
security invoker
set search_path = ''
as $$
  with r as (select * from public.activity_range(p_from, p_to)),
  days as (select g::date as day from r, generate_series(r.range_from, r.range_to, interval '1 day') g),
  acts as (
    select a.day,
           sum(a.uses) filter (where a.kind = 'extract_chat') as chats,
           sum(a.uses) filter (where a.kind in ('context_import', 'transfer')) as sent_count,
           sum(a.tokens_sent) as sent, sum(a.tokens_saved) as saved, sum(a.uses) as uses
      from public.activity_daily_user a, r
     where a.user_id = p_user and a.day between r.range_from and r.range_to
       and exists (select 1 from public.profiles p where p.id = p_user and p.share_usage)
     group by a.day
  )
  select d.day, coalesce(a.chats, 0)::bigint, coalesce(a.sent_count, 0)::bigint, coalesce(a.sent, 0)::bigint,
         coalesce(a.saved, 0)::bigint, coalesce(a.uses, 0)::bigint, coalesce(u.requests, 0)::bigint,
         coalesce(u.input_tokens + u.output_tokens, 0)::bigint, coalesce(u.cost_micros, 0)::bigint
    from days d
    left join acts a on a.day = d.day
    left join public.usage_daily u on u.user_id = p_user and u.day = d.day
   order by d.day;
$$;

-- One person's feature counts by kind and AI over the range; no rows while
-- they do not share usage statistics.
create or replace function public.admin_user_breakdown(p_user uuid, p_from date, p_to date)
returns table (direction text, kind text, ai text, uses bigint, tokens_sent bigint, tokens_saved bigint)
language sql
stable
security invoker
set search_path = ''
as $$
  select case when a.kind = 'extract_chat' then 'in' when a.kind in ('context_import', 'transfer') then 'out' else '' end,
         a.kind, a.ai, sum(a.uses)::bigint, sum(a.tokens_sent)::bigint, sum(a.tokens_saved)::bigint
    from public.activity_daily_user a, public.activity_range(p_from, p_to) r
   where a.user_id = p_user and a.day between r.range_from and r.range_to
     and exists (select 1 from public.profiles p where p.id = p_user and p.share_usage)
   group by 1, 2, 3
   order by 4 desc, 2, 3;
$$;

-- One person's peak times. Kept as UTC hours per month, so the range is
-- widened to whole months, and the grid is shifted by p_tz's offset now,
-- rounded to whole hours: approximate across a change of clocks, and in
-- zones half an hour off UTC. No cells while they do not share usage
-- statistics.
create or replace function public.admin_user_peak(p_user uuid, p_from date, p_to date, p_tz text)
returns table (dow smallint, hour smallint, uses bigint, chats_saved bigint, memory_sent bigint, tokens_sent bigint)
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_tz    text := public.activity_zone(p_tz);
  v_shift integer;
begin
  v_shift := round(extract(epoch from ((now() at time zone v_tz) - (now() at time zone 'UTC'))) / 3600)::integer;
  return query
  with cells as (
    select (((h.dow * 24 + h.hour + v_shift) % 168 + 168) % 168) as cell,
           h.uses, h.chats_saved, h.memory_sent, h.tokens_sent
      from public.activity_user_hours h, public.activity_range(p_from, p_to) r
     where h.user_id = p_user and h.month between date_trunc('month', r.range_from)::date and r.range_to
       and exists (select 1 from public.profiles p where p.id = p_user and p.share_usage)
  )
  select (c.cell / 24)::smallint, (c.cell % 24)::smallint, sum(c.uses)::bigint, sum(c.chats_saved)::bigint,
         sum(c.memory_sent)::bigint, sum(c.tokens_sent)::bigint
    from cells c group by c.cell order by c.cell;
end;
$$;

-- Grants, as 20261126100000_activity set them: the server's key alone.

revoke all on function public.admin_user_activity(text, integer, bigint, timestamptz, uuid) from public, anon, authenticated;
revoke all on function public.admin_user_days(uuid, date, date) from public, anon, authenticated;
revoke all on function public.admin_user_breakdown(uuid, date, date) from public, anon, authenticated;
revoke all on function public.admin_user_peak(uuid, date, date, text) from public, anon, authenticated;
grant execute on function public.admin_user_activity(text, integer, bigint, timestamptz, uuid) to service_role;
grant execute on function public.admin_user_days(uuid, date, date) to service_role;
grant execute on function public.admin_user_breakdown(uuid, date, date) to service_role;
grant execute on function public.admin_user_peak(uuid, date, date, text) to service_role;

notify pgrst, 'reload schema';
