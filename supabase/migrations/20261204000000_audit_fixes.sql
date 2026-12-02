-- Coere: the security audit's database fixes.
--
-- Runs after 20261203300000_admin_readers.sql (it replaces the seven
-- argument reserve_spend of 20261203200000_spend_cap.sql and reads the
-- `hits` column of 20261203000000_security_core.sql). Paste into the
-- Supabase SQL editor and run. Safe to run again: create or replace only.
-- The site works before this runs: reserve_spend keeps its arguments and
-- answers, and the Security page reads the security log row by row until
-- admin_security_counts is there.
--
-- What it changes (docs/accounts.md 8.10, docs/security.md 5 and 11):
--
--   1. The site's first build budget (budget.first_build_daily) in the
--      seven argument reserve_spend:
--      a. It counts the holds in flight of every account still in its
--         first build, at their expected cost, an expired one too until it
--         is charged. Before, it counted only recorded spend, so calls made
--         at once by many new accounts all passed it together.
--      b. The check takes one transaction lock, after the account's own
--         row lock, so two reservations never both fit on the same room.
--      c. A batch not yet metered counts only for the 24 hours Anthropic can
--         run it, and each account's batches count at most its own first
--         build allowance. Before, every unmetered batch counted whole and
--         forever, so a few free accounts could hold the budget full for
--         every new account with batches they never read.
--      Every other rule of reserve_spend is unchanged.
--   2. admin_security_counts(p_since): the security log added up by kind
--      and UTC day, for the Security page, which read up to 200,000 rows
--      and stopped there without saying so.

-- 1. The seven argument reserve_spend ------------------------------------------------
--
-- As in 20261203200000_spend_cap, with the site budget block of 1 above.
create or replace function public.reserve_spend(
  p_user uuid, p_amount bigint, p_ttl_seconds integer, p_batch boolean,
  p_expected bigint, p_overrun bigint, p_max_live integer
) returns table (hold_id uuid, refused text)
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_amount    bigint  := greatest(coalesce(p_amount, 0), 0);
  v_expected  bigint;
  v_overrun   bigint  := greatest(coalesce(p_overrun, 0), 0);
  v_max_live  integer := greatest(coalesce(p_max_live, 1), 1);
  v_batches   bigint;
  v_held      bigint;
  v_held_exp  bigint;
  v_live      integer;
  v_spent     text;
  v_pending   boolean := false;
  v_over      text;
  v_budget    bigint;
  v_site      bigint;
  v_id        uuid;
  v_cap       text;
  s           record;
  l           record;
  r           record;
begin
  v_expected := case when p_batch then v_amount
                     else least(greatest(coalesce(p_expected, v_amount), 0), v_amount) end;

  perform 1 from public.profiles p where p.id = p_user for update of p;
  if not found then
    return query select null::uuid, 'monthly'::text;
    return;
  end if;

  for r in
    update public.ai_batches b set metered_at = now()
     where b.user_id = p_user and b.metered_at is null and b.reserved_micros > 0
       and b.created_at < now() - interval '30 days'
    returning b.id, b.device_id, b.reserved_micros
  loop
    perform public.record_usage(p_user, r.device_id, 'batch_result', null, 0, 0, 0, 0,
      r.reserved_micros, 200, 0, left(r.id, 120));
  end loop;

  -- A hold that ran out without being let go stands for a call whose cost was never recorded:
  -- one the proxy cut, kept, or that died with its function. It is charged, never dropped for free.
  for r in
    delete from public.spend_holds h where h.user_id = p_user and h.expires_at <= now()
    returning coalesce(h.charge_micros, h.amount_micros) as charge
  loop
    if r.charge > 0 then
      perform public.record_usage(p_user, null, 'message', null, 0, 0, 0, 0, r.charge, 504, 0, 'expired_hold');
    end if;
  end loop;

  -- Every live hold's worst case, its expected cost, and how many there are.
  select coalesce(sum(h.amount_micros), 0), coalesce(sum(coalesce(h.expected_micros, h.amount_micros)), 0), count(*)
    into v_held, v_held_exp, v_live
    from public.spend_holds h where h.user_id = p_user;
  -- Batches not yet metered stay against the limits whole, since one may hold for hours.
  v_batches := (select coalesce(sum(b.reserved_micros), 0) from public.ai_batches b
                 where b.user_id = p_user and b.metered_at is null);
  select * into s from public.spend_state(p_user);

  for l in
    select * from (values
      (1, 'lifetime'::text, s.lifetime_cost_micros, s.lifetime_limit_micros),
      (2, 'first_build'::text, s.first_build_cost_micros, case when not s.first_build_done then s.first_build_limit_micros end),
      (3, 'monthly'::text, s.month_cost_micros, case when s.first_build_done then s.monthly_limit_micros end),
      (4, 'daily'::text, s.day_cost_micros, case when s.first_build_done then s.daily_limit_micros end)
    ) as t (ord, name, spent, lim)
    where t.lim is not null
    order by t.ord
  loop
    if p_batch then
      -- A batch: the spent limit once spend and every batch not yet metered fill it, and
      -- pending when only the message holds in flight do.
      if v_spent is null and l.spent + v_held + v_batches + 1 > l.lim then
        if v_held > 0 and l.spent + v_batches + 1 <= l.lim then v_pending := true;
        else v_spent := l.name; end if;
      end if;
    else
      -- Spent: the call's expected cost does not fit even with nothing else in flight.
      if v_spent is null and l.spent + v_batches + v_expected > l.lim then v_spent := l.name; end if;
      -- Pending: the expected cost of the calls in flight fills the rest.
      if l.spent + v_batches + v_held_exp + v_expected > l.lim then v_pending := true; end if;
      -- Over: if every call in flight used its worst case, the limit would be passed by more than the overrun.
      if v_over is null and l.spent + v_batches + v_held + v_amount > l.lim + v_overrun then v_over := l.name; end if;
    end if;
  end loop;

  if v_spent is not null then
    return query select null::uuid, v_spent;
    return;
  end if;

  -- The site's first build budget for today, when one is set and the account is in its first build.
  if not s.first_build_done then
    select case when jsonb_typeof(ss.value -> 'micros') = 'number' then (ss.value ->> 'micros')::numeric::bigint end
      into v_budget
      from public.site_settings ss where ss.key = 'budget.first_build_daily';
    if v_budget is not null then
      -- One reservation at a time weighs the budget, so calls made at once cannot all fit on the same room.
      -- Taken after the account's own row lock, as every caller does, so the order never crosses.
      perform pg_advisory_xact_lock(hashtextextended('coere.first_build_budget', 0));
      v_site :=
        -- What first builds spent today.
        coalesce((select f.cost_micros from public.first_build_daily f where f.day = (now() at time zone 'utc')::date), 0)
        -- Every first build call in flight, at its expected cost. An expired hold still counts until it is charged.
        + (select coalesce(sum(coalesce(h.expected_micros, h.amount_micros)), 0)
             from public.spend_holds h
             join public.profiles p on p.id = h.user_id
            where p.first_build_at is null)
        -- First build batches not yet metered, for the 24 hours Anthropic can run one, each account's
        -- at most its own first build allowance.
        + (select coalesce(sum(least(x.reserved, coalesce(x.allowance, x.reserved))), 0)
             from (select sum(b.reserved_micros) as reserved,
                          max(coalesce(p.first_build_limit_micros, pl.first_build_limit_micros)) as allowance
                     from public.ai_batches b
                     join public.profiles p on p.id = b.user_id
                     left join public.plans pl on pl.id = p.plan_id
                    where b.metered_at is null and p.first_build_at is null
                      and b.created_at > now() - interval '24 hours'
                    group by b.user_id) x);
      if v_site + v_expected > v_budget then
        return query select null::uuid, 'site_budget'::text;
        return;
      end if;
    end if;
  end if;

  -- The hard rule: the month's spend, every hold and this call's worst case under the ceiling and the plan's month.
  v_cap := public.spend_cap_refusal(p_user, v_amount);
  if v_cap is not null then
    return query select null::uuid, v_cap;
    return;
  end if;

  if v_pending then
    return query select null::uuid, 'pending'::text;
    return;
  end if;
  if not p_batch and v_live >= v_max_live then
    return query select null::uuid, 'concurrency'::text;
    return;
  end if;
  -- With nothing else in flight, the call alone passes the limit by more than the overrun: that is its spent limit.
  if v_over is not null then
    return query select null::uuid, case when v_live > 0 then 'concurrency' else v_over end;
    return;
  end if;

  insert into public.spend_holds (user_id, amount_micros, expected_micros, expires_at)
  values (p_user, v_amount, v_expected, now() + make_interval(secs => greatest(coalesce(p_ttl_seconds, 0), 1)))
  returning id into v_id;
  return query select v_id, null::text;
end;
$$;

revoke all on function public.reserve_spend(uuid, bigint, integer, boolean, bigint, bigint, integer) from public, anon, authenticated;
grant execute on function public.reserve_spend(uuid, bigint, integer, boolean, bigint, bigint, integer) to service_role;


-- 2. The security log by kind and day ---------------------------------------------
--
-- How many requests of each kind the security log holds for each UTC day
-- since p_since (each row stands for `hits` requests). The Security page's
-- chart and totals read this instead of the rows themselves.
create or replace function public.admin_security_counts(p_since timestamptz)
returns table (kind text, day date, hits bigint)
language sql
stable
security invoker
set search_path = ''
as $$
  select s.kind, (s.created_at at time zone 'utc')::date, sum(s.hits)::bigint
    from public.security_events s
   where s.created_at >= p_since
   group by 1, 2
   order by 2, 1;
$$;

revoke all on function public.admin_security_counts(timestamptz) from public, anon, authenticated;
grant execute on function public.admin_security_counts(timestamptz) to service_role;

notify pgrst, 'reload schema';
