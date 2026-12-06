-- Coere: what each account pays (docs/admin.md 16).
--
-- There is no billing yet. This file adds the places billing will write,
-- so the admin pages can show what each account paid next to what it
-- cost, and read $0 until the first payment:
--
--   B1. plans.price_micros: a plan's list price a month, 0 for every seed.
--   B2. subscriptions: one row per account on a paid plan, with its plan,
--       status, price and dates. Gone with the account.
--   B3. payments: every charge and refund, in micro dollars. A refund is a
--       negative amount. Kept when the account goes (user_id set null), as
--       the books need it, with nothing in it that names the person.
--   B4. admin_payments(ids) and admin_revenue(): what each account paid,
--       and the totals over every account, for the operator's pages.
--
-- Runs after 20261217000000_google_sign_up_hook.sql (file 21), so it is file 22.
-- Paste into the Supabase SQL editor and run. Safe to run again: create if
-- not exists, add column if not exists, create or replace. Nothing that is
-- there changes. Both tables are server only: no policy, so no signed in
-- person reads or writes them, and every function runs for service_role
-- only.


-- B1. A plan's price --------------------------------------------------------------------

alter table public.plans add column if not exists price_micros bigint not null default 0;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'plans_price_sane' and conrelid = 'public.plans'::regclass) then
    alter table public.plans add constraint plans_price_sane check (price_micros between 0 and 100000000000);
  end if;
end;
$$;


-- B2. Subscriptions ---------------------------------------------------------------------

create table if not exists public.subscriptions (
  user_id       uuid        primary key references public.profiles (id) on delete cascade,
  plan_id       text        not null references public.plans (id),
  status        text        not null default 'active',
  -- What the account pays each interval, in micro dollars.
  price_micros  bigint      not null default 0,
  currency      text        not null default 'usd',
  billing_interval text     not null default 'month',
  -- Where it came from: 'manual' for one the operator set, or a payment
  -- provider's name once billing exists, with its own id in external_id.
  source        text        not null default 'manual',
  external_id   text,
  started_at    timestamptz not null default now(),
  renews_at     timestamptz,
  canceled_at   timestamptz,
  updated_at    timestamptz not null default now(),

  constraint subscriptions_status_known check (status in ('trialing', 'active', 'past_due', 'canceled')),
  constraint subscriptions_interval_known check (billing_interval in ('month', 'year')),
  constraint subscriptions_price_sane check (price_micros between 0 and 100000000000),
  constraint subscriptions_currency_sane check (currency ~ '^[a-z]{3}$'),
  constraint subscriptions_source_sane check (char_length(source) between 1 and 40),
  constraint subscriptions_external_sane check (external_id is null or char_length(external_id) <= 200)
);

create unique index if not exists subscriptions_external_idx on public.subscriptions (source, external_id) where external_id is not null;
create index if not exists subscriptions_plan_idx on public.subscriptions (plan_id);

alter table public.subscriptions enable row level security;
revoke all on public.subscriptions from anon, authenticated;
grant select, insert, update, delete on public.subscriptions to service_role;


-- B3. Payments --------------------------------------------------------------------------

create table if not exists public.payments (
  id            uuid        primary key default gen_random_uuid(),
  user_id       uuid        references public.profiles (id) on delete set null,
  -- Micro dollars: 1 USD is 1,000,000. A refund is negative.
  amount_micros bigint      not null,
  currency      text        not null default 'usd',
  kind          text        not null default 'charge',
  source        text        not null default 'manual',
  external_id   text,
  plan_id       text        references public.plans (id) on delete set null,
  created_at    timestamptz not null default now(),

  constraint payments_kind_known check (kind in ('charge', 'refund')),
  constraint payments_amount_sane check (
    amount_micros between -100000000000 and 100000000000
    and ((kind = 'charge' and amount_micros >= 0) or (kind = 'refund' and amount_micros <= 0))
  ),
  constraint payments_currency_sane check (currency ~ '^[a-z]{3}$'),
  constraint payments_source_sane check (char_length(source) between 1 and 40),
  constraint payments_external_sane check (external_id is null or char_length(external_id) <= 200)
);

create unique index if not exists payments_external_idx on public.payments (source, external_id) where external_id is not null;
create index if not exists payments_user_idx on public.payments (user_id, created_at desc);
create index if not exists payments_created_idx on public.payments (created_at);

alter table public.payments enable row level security;
revoke all on public.payments from anon, authenticated;
grant select, insert, update, delete on public.payments to service_role;


-- B4. The operator's reads --------------------------------------------------------------

-- What each of the given accounts paid: the sum of its payments, refunds
-- taken off, how many charges, and when the last one was. Accounts with
-- none are left out.
create or replace function public.admin_payments(p_ids uuid[])
returns table (user_id uuid, paid_micros bigint, charges bigint, last_paid_at timestamptz)
language sql
stable
security invoker
set search_path = ''
as $$
  select p.user_id,
         coalesce(sum(p.amount_micros), 0)::bigint,
         count(*) filter (where p.kind = 'charge')::bigint,
         max(p.created_at) filter (where p.kind = 'charge')
    from public.payments p
   where p.user_id = any (p_ids)
   group by p.user_id;
$$;

-- The totals over every account: paid all time and this UTC month, how many
-- accounts ever paid, the live subscriptions, and what they bring in a
-- month (a yearly price counts a twelfth).
create or replace function public.admin_revenue()
returns table (lifetime_micros bigint, month_micros bigint, paying bigint, subscriptions bigint, mrr_micros bigint)
language sql
stable
security invoker
set search_path = ''
as $$
  select (select coalesce(sum(p.amount_micros), 0) from public.payments p)::bigint,
         (select coalesce(sum(p.amount_micros), 0) from public.payments p
           where p.created_at >= date_trunc('month', now() at time zone 'utc') at time zone 'utc')::bigint,
         (select count(distinct p.user_id) from public.payments p where p.kind = 'charge' and p.user_id is not null)::bigint,
         (select count(*) from public.subscriptions s where s.status in ('trialing', 'active', 'past_due'))::bigint,
         (select coalesce(sum(case when s.billing_interval = 'year' then s.price_micros / 12 else s.price_micros end), 0)
            from public.subscriptions s where s.status in ('active', 'past_due'))::bigint;
$$;

revoke all on function public.admin_payments(uuid[]) from public, anon, authenticated;
revoke all on function public.admin_revenue() from public, anon, authenticated;
grant execute on function public.admin_payments(uuid[]) to service_role;
grant execute on function public.admin_revenue() to service_role;

-- So the Data API sees the new tables and functions at once.
notify pgrst, 'reload schema';
