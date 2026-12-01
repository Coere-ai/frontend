-- Coere: the faster peak times count the range's last UTC hour again.
--
-- Runs after 20261126300000_admin_people.sql. Paste into the Supabase SQL
-- editor and run. Safe to run again: every statement is create or replace,
-- revoke or grant, so a second run changes nothing. `npm run db:check` runs
-- every migration twice and holds this reader to the first one's answer
-- (scripts/db/checks-admin-people.mjs).
--
-- In a time zone whose offset is not whole hours (Pacific/Chatham, say),
-- the range ends part way through a UTC hour. The faster admin_activity_peak
-- from 20261126300000_admin_people listed UTC hours only up to an hour
-- before the end, so that last part hour's activity was dropped, while the
-- first reader counted it. Now the list runs to every hour that starts
-- before the end. Same name, arguments and columns, so the site needs no
-- change and keeps working before this runs.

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
    -- Every UTC hour that starts in the range, as the rollups key them. In a zone
    -- half an hour off UTC the range starts mid hour, so the first is after it.
    select g as at from generate_series(date_trunc('hour', v_from), v_to, interval '1 hour') g where g >= v_from and g < v_to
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

-- Grants, as 20261126300000_admin_people set them: the server's key alone.

revoke all on function public.admin_activity_peak(date, date, text) from public, anon, authenticated;
grant execute on function public.admin_activity_peak(date, date, text) to service_role;

notify pgrst, 'reload schema';
