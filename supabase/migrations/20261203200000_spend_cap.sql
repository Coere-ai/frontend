-- Coere: a hard ceiling on what one account may spend in a month.
--
-- Runs after 20261203000000_security_core.sql (and after
-- 20261203100000_email_auth.sql where that has landed; neither touches what
-- the other changes). Paste into the Supabase SQL editor and run. Safe to run
-- again: create or replace, drop before create, and a seed that keeps the
-- operator's value. The site works before this runs: it reads the ceiling
-- only through reserve_spend, and the Limits page shows the seeded $10
-- until the row is there.
--
-- What it adds (docs/accounts.md 8.10):
--
--   1. site_settings 'spend.monthly_ceiling', {"micros": 10000000}: $10 a
--      month for every account, whatever its plan. The admin Limits page
--      changes it. spend_ceiling_micros() reads it, and reads $10 when the
--      row is missing or broken, so a mistake never lifts the ceiling. It
--      never reads above $1,000.
--   2. spend_cap_refusal(): the hard rule. A hold is refused when this UTC
--      month's whole spend (the first build's too), plus every hold of the
--      account (an expired one at its charge), plus every batch not yet
--      metered, plus this call's whole worst case would pass the ceiling.
--      Once the first build is done, the plan's monthly limit (the
--      account's own when the operator set one) is held the same way. The
--      call is refused as `ceiling` or `monthly` when it cannot fit even
--      with nothing else in flight, and as `pending` when only the holds in
--      flight keep it from fitting. No overrun is allowed on either.
--   3. The seven argument reserve_spend asks spend_cap_refusal() before it
--      holds anything. Its other rules are unchanged.
--   4. A trigger on spend_holds that runs the same rule before any hold is
--      written, so the four argument reserve_spend, and anything that
--      writes a hold straight into the table, cannot pass the ceiling
--      either. It raises `spend_cap`, which the site reads as a refusal.
--
-- Older sites read the new `ceiling` refusal as a spent month, which is
-- what it means to the extension.


-- 1. The ceiling ----------------------------------------------------------------

insert into public.site_settings (key, value) values
  ('spend.monthly_ceiling', '{"micros": 10000000}')
on conflict (key) do nothing;

-- The ceiling in micro dollars: the stored value, $10 when it is missing or
-- not a whole number of at least 0, and never above $1,000.
create or replace function public.spend_ceiling_micros()
returns bigint
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce(
    (select least(trunc((ss.value ->> 'micros')::numeric), 1000000000)::bigint
       from public.site_settings ss
      where ss.key = 'spend.monthly_ceiling'
        and jsonb_typeof(ss.value -> 'micros') = 'number'
        and (ss.value ->> 'micros')::numeric >= 0),
    10000000::bigint);
$$;


-- 2. The hard rule --------------------------------------------------------------

-- Null when a hold of p_amount fits, else the refusal: 'ceiling', 'monthly'
-- or 'pending'. The caller holds the profile row's lock, so two holds of
-- one account never both fit on the same headroom.
create or replace function public.spend_cap_refusal(p_user uuid, p_amount bigint)
returns text
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_amount  bigint := greatest(coalesce(p_amount, 0), 0);
  v_ceiling bigint := public.spend_ceiling_micros();
  v_month   bigint;
  v_live    bigint;
  v_expired bigint;
  v_batches bigint;
  s         record;
begin
  v_month := coalesce((select um.cost_micros from public.usage_monthly um
                        where um.user_id = p_user
                          and um.month = date_trunc('month', now() at time zone 'utc')::date), 0);
  -- A live hold may still go; an expired one is charged when reserve_spend next runs, so it is spend already.
  select coalesce(sum(h.amount_micros) filter (where h.expires_at > now()), 0),
         coalesce(sum(coalesce(h.charge_micros, h.amount_micros)) filter (where h.expires_at <= now()), 0)
    into v_live, v_expired
    from public.spend_holds h where h.user_id = p_user;
  v_batches := (select coalesce(sum(b.reserved_micros), 0) from public.ai_batches b
                 where b.user_id = p_user and b.metered_at is null);

  if v_month + v_expired + v_batches + v_amount > v_ceiling then
    return 'ceiling';
  end if;

  select * into s from public.spend_state(p_user);
  if found and s.first_build_done and s.month_cost_micros + v_expired + v_batches + v_amount > s.monthly_limit_micros then
    return 'monthly';
  end if;

  if v_month + v_expired + v_batches + v_live + v_amount > v_ceiling then
    return 'pending';
  end if;
  if found and s.first_build_done and s.month_cost_micros + v_expired + v_batches + v_live + v_amount > s.monthly_limit_micros then
    return 'pending';
  end if;
  return null;
end;
$$;

revoke all on function public.spend_ceiling_micros() from public, anon, authenticated;
revoke all on function public.spend_cap_refusal(uuid, bigint) from public, anon, authenticated;
grant execute on function public.spend_ceiling_micros() to service_role;
grant execute on function public.spend_cap_refusal(uuid, bigint) to service_role;


-- 3. The seven argument reserve_spend ---------------------------------------------
--
-- As in 20261125000000_proxy_settle, with spend_cap_refusal() asked once the
-- account's own spent limits and the site's first build budget have passed,
-- and before the softer pending, live holds and overrun rules.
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
    if v_budget is not null
       and coalesce((select f.cost_micros from public.first_build_daily f where f.day = (now() at time zone 'utc')::date), 0)
           + (select coalesce(sum(b.reserved_micros), 0) from public.ai_batches b
                join public.profiles p on p.id = b.user_id
               where b.metered_at is null and p.first_build_at is null)
           + v_expected > v_budget then
      return query select null::uuid, 'site_budget'::text;
      return;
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


-- 4. The backstop on every hold -----------------------------------------------------

-- Runs spend_cap_refusal() before any hold is written, under the profile
-- row's lock. reserve_spend has asked already and never trips it; the four
-- argument reserve_spend, which only an older site calls, and any other
-- writer do. A refusal raises `spend_cap: <reason>` and writes nothing.
create or replace function public.spend_cap_guard()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_cap text;
begin
  perform 1 from public.profiles p where p.id = new.user_id for update of p;
  v_cap := public.spend_cap_refusal(new.user_id, new.amount_micros);
  if v_cap is not null then
    raise exception 'spend_cap: %', v_cap using errcode = 'P0001';
  end if;
  return new;
end;
$$;

revoke all on function public.spend_cap_guard() from public, anon, authenticated;

drop trigger if exists coere_spend_cap_guard on public.spend_holds;
create trigger coere_spend_cap_guard
  before insert on public.spend_holds
  for each row execute function public.spend_cap_guard();
