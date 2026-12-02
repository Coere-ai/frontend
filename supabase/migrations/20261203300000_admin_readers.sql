-- Coere: the Spending page's split of AI cost by kind of call.
--
-- Runs after 20261202000000_admin_peak_last_hour.sql. It sorts after the
-- security round's 20261203000000, 20261203100000 and 20261203200000 files
-- and needs none of them: it reads only usage_events, which
-- 20261103000000_coere.sql builds. Paste into the Supabase SQL editor and
-- run. Safe to run again: every statement is create or replace, revoke or
-- grant, so a second run changes nothing. `npm run db:check` runs every
-- migration twice and checks this reader (scripts/db/checks-admin-readers.mjs).
--
-- The site keeps working before this runs: the Spending page then says the
-- split by kind and the batch share need this migration, and shows every
-- other figure as before.

-- /admin/spending by kind of call: requests, input and output tokens and
-- cost per usage_events kind (message, batch_result, count_tokens, jev),
-- from the UTC day p_from on (every day when null). Each metered call is
-- one row, so requests is the row count, the same way record_usage counts
-- them into usage_model_daily. It reads usage_events by its created_at
-- index. A null p_from reads the whole table, so the page never sends one:
-- for all time it asks for the last 90 days (kindStart in
-- src/lib/admin/cost.ts).
create or replace function public.admin_usage_by_kind(p_from date)
returns table (kind text, requests bigint, input_tokens bigint, output_tokens bigint, cost_micros bigint)
language sql
stable
security invoker
set search_path = ''
as $$
  select e.kind, count(*)::bigint, coalesce(sum(e.input_tokens), 0)::bigint, coalesce(sum(e.output_tokens), 0)::bigint,
         coalesce(sum(e.cost_micros), 0)::bigint
    from public.usage_events e
   where p_from is null or e.created_at >= (p_from::timestamp at time zone 'UTC')
   group by e.kind
   order by 5 desc, 2 desc, 1;
$$;

-- The server's key alone, as every admin reader.

revoke all on function public.admin_usage_by_kind(date) from public, anon, authenticated;
grant execute on function public.admin_usage_by_kind(date) to service_role;

notify pgrst, 'reload schema';
