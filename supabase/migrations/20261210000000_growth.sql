-- Coere: invites, referrals, installs, Coere Premium, and the Growth and
-- Retention readers.
--
-- Runs after 20261204000000_audit_fixes.sql (file 14 of the set). Paste into
-- the Supabase SQL editor and run. Safe to run again: create if not exists,
-- create or replace, drop before create, seeds that keep the operator's
-- values, and one first run block that a second run skips. It changes no
-- existing row: it adds tables, functions, triggers and the Premium plan,
-- and it replaces one existing function, spend_cap_refusal, by one line.
-- So never run the combined file of migrations 1 to 13 again after this
-- one: it puts spend_cap_refusal back to the site wide ceiling, and an
-- invite's raised ceiling stops working. If that happened, run this file
-- again (docs/launch.md).
-- The site works before this runs: every caller treats a missing function
-- (PGRST202) as "not yet" and carries on as before.
--
-- What it adds (docs/accounts.md 10 and 17):
--
--   1. The plan `premium` ("Premium", shown as Coere Premium): Plus's
--      limits with a $100 month, so an invite's raised ceiling is what binds.
--   2. Personal invite links (growth_invites), the free plans they give
--      (growth_plan_grants) and who used them (growth_invite_redemptions).
--      The code is stored plainly, in a server only table, so an admin can
--      copy a link again.
--   3. Referrals: each account's code (growth_referral_codes), one row per
--      referred account (growth_referrals) and the credit ledger in micro
--      dollars (growth_credit_ledger). A referral pays $5 of credit once the
--      referred account has a verified email, a connected extension and a
--      finished first memory build within 30 days of sign up. At most 20
--      rewards per referrer per UTC month.
--   4. Installs (growth_installs): the extension's random install id, its
--      version and language, the account it made or connected, and when it
--      was removed and why.
--   5. How each account came (growth_signups), and growth_events: every
--      open, redeem, failure and growth step.
--   6. Active days (growth_active_days, at least one counted app event that
--      UTC day, kept by a trigger on activity_daily_user). DAU, WAU and MAU
--      are read from them when asked (growth_active_levels), so a person
--      who deletes their usage statistics drops out of them at once.
--   7. Timings and sizes from the extension (activity_measure_daily), with
--      the per account daily cap's counter (activity_measure_user_day).
--   8. The per account ceiling: account_ceiling_micros() raises the site's
--      monthly ceiling for an account with a live grant that sets one, and
--      spend_cap_refusal() reads it.
--   9. The readers behind /admin/growth, /admin/retention and /account.
--  10. growth_upkeep(): lapses ended grants, expires old pending referrals
--      and trims old rows, at most once an hour.
--
-- Every table has Row Level Security on and no policy: only the server's
-- secret key reads or writes them. Every function runs for service_role
-- only, and the trigger functions for nobody.


-- 1. Coere Premium --------------------------------------------------------------

-- do nothing, so an operator's later edit of Premium's limits survives a rerun.
insert into public.plans (id, name, monthly_limit_micros, daily_limit_micros, first_build_limit_micros, storage_limit_bytes, requests_per_minute)
values ('premium', 'Premium', 100000000, null, 10000000, 104857600, 120)
on conflict (id) do nothing;


-- 2. Tables ------------------------------------------------------------------------

-- One personal invite link. The code is 16 random bytes in base62.
create table if not exists public.growth_invites (
  id              bigint      generated always as identity primary key,
  code            text        not null unique,
  name            text        not null,
  note            text,
  company         text,
  plan_id         text        not null default 'premium' references public.plans (id),
  grant_months    integer,
  grant_until     date,
  ceiling_micros  bigint,
  expires_at      timestamptz not null default now() + interval '30 days',
  max_uses        integer     not null default 1,
  uses            integer     not null default 0,
  opens           integer     not null default 0,
  first_opened_at timestamptz,
  last_opened_at  timestamptz,
  admin_note      text,
  lang            text        not null default 'en',
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  revoked_at      timestamptz,

  constraint growth_invites_code_shape check (code ~ '^[0-9A-Za-z]{22}$'),
  constraint growth_invites_name_sane check (char_length(btrim(name)) between 1 and 60),
  constraint growth_invites_note_sane check (note is null or char_length(note) <= 600),
  constraint growth_invites_company_sane check (company is null or char_length(company) <= 80),
  constraint growth_invites_months_sane check (grant_months is null or grant_months between 1 and 36),
  constraint growth_invites_one_length check (grant_months is null or grant_until is null),
  constraint growth_invites_ceiling_sane check (ceiling_micros is null or ceiling_micros between 10000001 and 100000000),
  constraint growth_invites_max_sane check (max_uses between 1 and 100),
  constraint growth_invites_uses_sane check (uses between 0 and max_uses),
  constraint growth_invites_opens_sane check (opens >= 0),
  constraint growth_invites_admin_note_sane check (admin_note is null or char_length(admin_note) <= 600),
  constraint growth_invites_lang_known check (lang in ('en', 'es', 'fr', 'nl', 'ja'))
);

create index if not exists growth_invites_created_idx on public.growth_invites (created_at desc);

-- A plan given for free, by an invite or an admin. One live grant per account.
create table if not exists public.growth_plan_grants (
  id               bigint      generated always as identity primary key,
  user_id          uuid        not null references public.profiles (id) on delete cascade,
  plan_id          text        not null references public.plans (id),
  previous_plan_id text        references public.plans (id),
  source           text        not null,
  invite_id        bigint      references public.growth_invites (id) on delete set null,
  ceiling_micros   bigint,
  starts_at        timestamptz not null default now(),
  ends_at          timestamptz,
  ended_at         timestamptz,
  end_reason       text,
  created_at       timestamptz not null default now(),

  constraint growth_plan_grants_source_known check (source in ('invite', 'admin')),
  constraint growth_plan_grants_ceiling_sane check (ceiling_micros is null or ceiling_micros between 0 and 1000000000),
  constraint growth_plan_grants_reason_known check (end_reason is null or end_reason in ('lapsed', 'replaced', 'revoked'))
);

create unique index if not exists growth_plan_grants_live_idx on public.growth_plan_grants (user_id) where ended_at is null;
create index if not exists growth_plan_grants_ends_idx on public.growth_plan_grants (ends_at) where ended_at is null and ends_at is not null;

-- Who used an invite.
create table if not exists public.growth_invite_redemptions (
  id         bigint      generated always as identity primary key,
  invite_id  bigint      not null references public.growth_invites (id) on delete cascade,
  user_id    uuid        references public.profiles (id) on delete set null,
  grant_id   bigint      references public.growth_plan_grants (id) on delete set null,
  via        text        not null,
  created_at timestamptz not null default now(),

  constraint growth_invite_redemptions_via_known check (via in ('sign_up', 'admin')),
  constraint growth_invite_redemptions_once unique (invite_id, user_id)
);

create index if not exists growth_invite_redemptions_invite_idx on public.growth_invite_redemptions (invite_id, created_at);

-- Each account's referral code: 8 characters of lowercase Crockford base32.
create table if not exists public.growth_referral_codes (
  user_id    uuid        primary key references public.profiles (id) on delete cascade,
  code       text        not null unique,
  created_at timestamptz not null default now(),

  constraint growth_referral_codes_shape check (code ~ '^[0-9a-hjkmnp-tv-z]{8}$')
);

-- One row per referred account.
create table if not exists public.growth_referrals (
  id                 bigint      generated always as identity primary key,
  referrer_user_id   uuid        references public.profiles (id) on delete set null,
  referred_user_id   uuid        unique references public.profiles (id) on delete set null,
  code               text        not null,
  status             text        not null,
  block_reason       text,
  status_before_void text,
  created_at         timestamptz not null default now(),
  qualified_at       timestamptz,
  rewarded_at        timestamptz,
  expired_at         timestamptz,
  voided_at          timestamptz,
  void_note          text,
  updated_at         timestamptz not null default now(),

  constraint growth_referrals_status_known check (status in ('pending', 'blocked', 'qualified', 'rewarded', 'expired', 'voided')),
  constraint growth_referrals_block_known check (block_reason is null or block_reason in ('self_account', 'same_device', 'same_install', 'same_network', 'referrer_inactive')),
  constraint growth_referrals_before_known check (status_before_void is null or status_before_void in ('pending', 'blocked', 'qualified', 'rewarded', 'expired')),
  constraint growth_referrals_note_sane check (void_note is null or char_length(void_note) <= 200)
);

create index if not exists growth_referrals_referrer_idx on public.growth_referrals (referrer_user_id, created_at desc);
create index if not exists growth_referrals_status_idx on public.growth_referrals (status, created_at);
create index if not exists growth_referrals_created_idx on public.growth_referrals (created_at desc);

-- Account credit in micro dollars. The balance is the sum. Nothing spends it yet.
create table if not exists public.growth_credit_ledger (
  id            bigint      generated always as identity primary key,
  user_id       uuid        not null references public.profiles (id) on delete cascade,
  amount_micros bigint      not null,
  reason        text        not null,
  referral_id   bigint      references public.growth_referrals (id) on delete set null,
  note          text,
  created_at    timestamptz not null default now(),

  constraint growth_credit_ledger_amount_sane check (amount_micros <> 0 and abs(amount_micros) <= 1000000000),
  constraint growth_credit_ledger_reason_known check (reason in ('referral_reward', 'referral_void', 'referral_restore', 'admin_adjust')),
  constraint growth_credit_ledger_note_sane check (note is null or char_length(note) <= 200)
);

create index if not exists growth_credit_ledger_user_idx on public.growth_credit_ledger (user_id, created_at desc);
create index if not exists growth_credit_ledger_reason_idx on public.growth_credit_ledger (reason, created_at);

-- One row per install id the site has heard of.
create table if not exists public.growth_installs (
  install_id       uuid        primary key,
  created_at       timestamptz not null default now(),
  first_seen       text        not null,
  version          text,
  lang             text,
  pinged_at        timestamptz,
  user_id          uuid        references public.profiles (id) on delete set null,
  linked_at        timestamptz,
  uninstalled_at   timestamptz,
  uninstall_reason text,
  uninstall_note   text,
  reason_at        timestamptz,

  constraint growth_installs_first_known check (first_seen in ('install', 'update', 'hello', 'sign_up', 'goodbye')),
  constraint growth_installs_version_shape check (version is null or version ~ '^[0-9]{1,5}(\.[0-9]{1,5}){0,3}$'),
  constraint growth_installs_lang_shape check (lang is null or lang ~ '^[a-z]{2,3}(-[a-z0-9]{1,8}){0,2}$'),
  constraint growth_installs_reason_known check (uninstall_reason is null or uninstall_reason in ('did_not_use', 'not_working', 'privacy', 'slow', 'switched', 'other')),
  constraint growth_installs_note_sane check (uninstall_note is null or char_length(uninstall_note) <= 300)
);

create index if not exists growth_installs_created_idx on public.growth_installs (created_at);
create index if not exists growth_installs_uninstalled_idx on public.growth_installs (uninstalled_at) where uninstalled_at is not null;
create index if not exists growth_installs_user_idx on public.growth_installs (user_id) where user_id is not null;

-- How each account came. The row stays, naming nobody, when the account goes.
create table if not exists public.growth_signups (
  id           bigint      generated always as identity primary key,
  user_id      uuid        unique references public.profiles (id) on delete set null,
  created_at   timestamptz not null default now(),
  source       text        not null default 'organic',
  invite_id    bigint      references public.growth_invites (id) on delete set null,
  referral_id  bigint      references public.growth_referrals (id) on delete set null,
  install_id   uuid,
  utm_source   text,
  utm_medium   text,
  utm_campaign text,
  outcome      jsonb,

  constraint growth_signups_source_known check (source in ('invite', 'referral', 'organic')),
  constraint growth_signups_utm_source_shape check (utm_source is null or utm_source ~ '^[a-z0-9._-]{1,40}$'),
  constraint growth_signups_utm_medium_shape check (utm_medium is null or utm_medium ~ '^[a-z0-9._-]{1,40}$'),
  constraint growth_signups_utm_campaign_shape check (utm_campaign is null or utm_campaign ~ '^[a-z0-9._-]{1,40}$')
);

-- growth_on_sign_up's first answer, so a retry changes nothing.
alter table public.growth_signups add column if not exists outcome jsonb;

create index if not exists growth_signups_created_idx on public.growth_signups (created_at);

-- Every open, redeem, failure and growth step.
create table if not exists public.growth_events (
  id          bigint      generated always as identity primary key,
  kind        text        not null,
  created_at  timestamptz not null default now(),
  user_id     uuid        references public.profiles (id) on delete set null,
  invite_id   bigint      references public.growth_invites (id) on delete set null,
  referral_id bigint      references public.growth_referrals (id) on delete set null,
  install_id  uuid,
  reason      text,

  constraint growth_events_kind_known check (kind in (
    'invite_opened', 'invite_started', 'invite_redeemed', 'invite_failed',
    'referral_opened', 'referral_copied', 'referral_signup', 'referral_blocked', 'referral_unknown',
    'referral_qualified', 'referral_rewarded', 'referral_capped', 'referral_expired',
    'referral_voided', 'referral_restored',
    'install', 'install_update', 'install_hello', 'uninstall', 'uninstall_reason',
    'signup_gate_shown', 'signup_started', 'signup_made', 'grant_lapsed', 'grant_ended')),
  constraint growth_events_reason_shape check (reason is null or reason ~ '^[a-z_]{1,40}$')
);

create index if not exists growth_events_kind_idx on public.growth_events (kind, created_at desc);
create index if not exists growth_events_created_idx on public.growth_events (created_at desc);
create index if not exists growth_events_user_idx on public.growth_events (user_id, kind) where user_id is not null;

-- One row per account per active UTC day: at least one counted app event.
create table if not exists public.growth_active_days (
  user_id uuid not null references public.profiles (id) on delete cascade,
  day     date not null,
  primary key (user_id, day)
);

create index if not exists growth_active_days_day_idx on public.growth_active_days (day);

-- Timings and sizes from the extension, per UTC day, kind and AI. No user column.
create table if not exists public.activity_measure_daily (
  day             date   not null,
  kind            text   not null,
  ai              text   not null default '',
  runs            bigint not null default 0,
  ms              bigint not null default 0,
  chats           bigint not null default 0,
  chars           bigint not null default 0,
  failures        bigint not null default 0,
  memories        bigint not null default 0,
  first_builds    bigint not null default 0,
  source_tokens   bigint not null default 0,
  injected_tokens bigint not null default 0,
  tokens_moved    bigint not null default 0,
  hist            bigint[] not null default array_fill(0::bigint, array[12]),
  primary key (day, kind, ai),

  constraint activity_measure_daily_kind_known check (kind in ('chat_save', 'extract_all', 'memory_build', 'context_import', 'transfer')),
  constraint activity_measure_daily_hist_shape check (array_length(hist, 1) = 12)
);

-- The per account daily cap's counter. Rows go after 3 days.
create table if not exists public.activity_measure_user_day (
  user_id uuid   not null references public.profiles (id) on delete cascade,
  day     date   not null,
  kind    text   not null,
  runs    bigint not null default 0,
  primary key (user_id, day, kind)
);

-- One row: when the upkeep last ran. Its presence also marks the first run done.
create table if not exists public.growth_upkeep_state (
  id     boolean     primary key default true,
  ran_at timestamptz not null default '-infinity',

  constraint growth_upkeep_state_one check (id)
);

alter table public.growth_invites            enable row level security;
alter table public.growth_plan_grants        enable row level security;
alter table public.growth_invite_redemptions enable row level security;
alter table public.growth_referral_codes     enable row level security;
alter table public.growth_referrals          enable row level security;
alter table public.growth_credit_ledger      enable row level security;
alter table public.growth_installs           enable row level security;
alter table public.growth_signups            enable row level security;
alter table public.growth_events             enable row level security;
alter table public.growth_active_days        enable row level security;
alter table public.activity_measure_daily    enable row level security;
alter table public.activity_measure_user_day enable row level security;
alter table public.growth_upkeep_state       enable row level security;

revoke all on public.growth_invites, public.growth_plan_grants, public.growth_invite_redemptions,
  public.growth_referral_codes, public.growth_referrals, public.growth_credit_ledger, public.growth_installs,
  public.growth_signups, public.growth_events, public.growth_active_days,
  public.activity_measure_daily, public.activity_measure_user_day, public.growth_upkeep_state
from anon, authenticated;

grant select, insert, update, delete on public.growth_invites, public.growth_plan_grants, public.growth_invite_redemptions,
  public.growth_referral_codes, public.growth_referrals, public.growth_credit_ledger, public.growth_installs,
  public.growth_signups, public.growth_events, public.growth_active_days,
  public.activity_measure_daily, public.activity_measure_user_day, public.growth_upkeep_state
to service_role;


-- 3. The per account ceiling ----------------------------------------------------

-- The ceiling for one account: the site's ceiling, raised (never lowered) by
-- its live plan grant's ceiling, and never above $1,000. The grant's end is
-- read here directly, so a raised ceiling ends on time even before the
-- upkeep lapses the grant.
create or replace function public.account_ceiling_micros(p_user uuid)
returns bigint
language sql
stable
security invoker
set search_path = ''
as $$
  select least(greatest(public.spend_ceiling_micros(),
    coalesce((select max(g.ceiling_micros) from public.growth_plan_grants g
               where g.user_id = p_user and g.ended_at is null and g.starts_at <= now()
                 and (g.ends_at is null or g.ends_at > now()) and g.ceiling_micros is not null), 0)),
    1000000000)::bigint;
$$;

-- The same for many accounts at once, for the admin pages.
create or replace function public.account_ceilings(p_users uuid[])
returns table (user_id uuid, ceiling_micros bigint)
language sql
stable
security invoker
set search_path = ''
as $$
  select u.id, least(greatest(public.spend_ceiling_micros(), coalesce(g.ceiling, 0)), 1000000000)::bigint
    from unnest(coalesce(p_users, '{}'::uuid[])) as u(id)
    left join lateral (
      select max(x.ceiling_micros) as ceiling from public.growth_plan_grants x
       where x.user_id = u.id and x.ended_at is null and x.starts_at <= now()
         and (x.ends_at is null or x.ends_at > now()) and x.ceiling_micros is not null
    ) g on true;
$$;

-- As in 20261203200000_spend_cap, with one change: the ceiling is the
-- account's own (account_ceiling_micros) in place of the site's. Both
-- callers, the seven argument reserve_spend and the spend_holds trigger,
-- call it by name and are not touched.
create or replace function public.spend_cap_refusal(p_user uuid, p_amount bigint)
returns text
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_amount  bigint := greatest(coalesce(p_amount, 0), 0);
  v_ceiling bigint := public.account_ceiling_micros(p_user);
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


-- 4. Growth events ------------------------------------------------------------------

-- The one writer of growth_events, so every function writes the same shape.
create or replace function public.growth_event(
  p_kind text, p_user uuid, p_invite bigint, p_referral bigint, p_install uuid, p_reason text
) returns void
language sql
security invoker
set search_path = ''
as $$
  insert into public.growth_events (kind, user_id, invite_id, referral_id, install_id, reason)
  values (p_kind, p_user, p_invite, p_referral, p_install, p_reason);
$$;


-- 5. Installs -------------------------------------------------------------------------

-- The extension's one anonymous install ping (reason install or update), or
-- the sign up page passing on the install id the extension named in its
-- coere.hello answer (reason hello). True when the install is new. The
-- caller has checked the id's time, the version and the language already.
create or replace function public.growth_install_ping(p_install uuid, p_version text, p_lang text, p_reason text)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
begin
  insert into public.growth_installs (install_id, first_seen, version, lang, pinged_at)
  values (p_install, p_reason, p_version, lower(p_lang), case when p_reason = 'hello' then null else now() end)
  on conflict (install_id) do nothing;
  if found then
    perform public.growth_event(case p_reason when 'update' then 'install_update' when 'hello' then 'install_hello' else 'install' end,
      null, null, null, p_install, null);
    return true;
  end if;
  -- The extension's own ping, landing after the sign up page passed the id
  -- on, makes it the install (or update) it is.
  update public.growth_installs t set first_seen = p_reason
   where t.install_id = p_install and t.first_seen = 'hello' and p_reason <> 'hello';
  if found then
    perform public.growth_event(case p_reason when 'update' then 'install_update' else 'install' end, null, null, null, p_install, null);
  end if;
  update public.growth_installs t
     set pinged_at = case when p_reason = 'hello' then t.pinged_at else coalesce(t.pinged_at, now()) end,
         version = coalesce(t.version, p_version),
         lang = coalesce(t.lang, lower(p_lang))
   where t.install_id = p_install;
  return false;
end;
$$;

-- What the site knows of an install id: known, uninstalled or unknown.
create or replace function public.growth_install_state(p_install uuid)
returns text
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce((select case when i.uninstalled_at is null then 'known' else 'uninstalled' end
                     from public.growth_installs i where i.install_id = p_install), 'unknown');
$$;

-- Links an install to the account made or connected from it. Never moves an
-- install from one account to another. True when this call linked it.
create or replace function public.growth_install_link(p_install uuid, p_user uuid)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if p_install is null or p_user is null then
    return false;
  end if;
  insert into public.growth_installs (install_id, first_seen) values (p_install, 'sign_up')
  on conflict (install_id) do nothing;
  update public.growth_installs t set user_id = p_user, linked_at = now()
   where t.install_id = p_install and t.user_id is null;
  return found;
end;
$$;

-- The goodbye page: marks the install removed, once. Answers recorded,
-- already, or added (the site had not heard of the id before).
create or replace function public.growth_install_uninstalled(p_install uuid)
returns text
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_user uuid;
begin
  insert into public.growth_installs (install_id, first_seen, uninstalled_at) values (p_install, 'goodbye', now())
  on conflict (install_id) do nothing;
  if found then
    perform public.growth_event('uninstall', null, null, null, p_install, null);
    return 'added';
  end if;
  update public.growth_installs t set uninstalled_at = now()
   where t.install_id = p_install and t.uninstalled_at is null
  returning t.user_id into v_user;
  if not found then
    return 'already';
  end if;
  perform public.growth_event('uninstall', v_user, null, null, p_install, null);
  return 'recorded';
end;
$$;

-- The goodbye page's reason. Taken within 7 days of the removal; a person
-- may change it within an hour of their first answer. False otherwise.
create or replace function public.growth_install_reason(p_install uuid, p_reason text, p_note text)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_user uuid;
  v_note text := nullif(left(btrim(coalesce(p_note, '')), 300), '');
begin
  if p_reason is null or p_reason not in ('did_not_use', 'not_working', 'privacy', 'slow', 'switched', 'other') then
    return false;
  end if;
  update public.growth_installs t
     set uninstall_reason = p_reason, uninstall_note = v_note, reason_at = coalesce(t.reason_at, now())
   where t.install_id = p_install
     and t.uninstalled_at > now() - interval '7 days'
     and (t.reason_at is null or t.reason_at > now() - interval '1 hour')
  returning t.user_id into v_user;
  if not found then
    return false;
  end if;
  perform public.growth_event('uninstall_reason', v_user, null, null, p_install, p_reason);
  return true;
end;
$$;


-- 6. Invites ---------------------------------------------------------------------------

-- Where an invite stands: revoked, used_up, expired or live.
create or replace function public.growth_invite_state(p_revoked timestamptz, p_uses integer, p_max integer, p_expires timestamptz)
returns text
language sql
stable
security invoker
set search_path = ''
as $$
  select case when p_revoked is not null then 'revoked'
              when p_uses >= p_max then 'used_up'
              when p_expires <= now() then 'expired'
              else 'live' end;
$$;

-- Counts an open of the welcome page (p_started false) or a press of Get
-- started (true), and writes the event. unknown writes nothing.
create or replace function public.growth_invite_open(p_code text, p_started boolean)
returns text
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_inv   public.growth_invites;
  v_state text;
begin
  update public.growth_invites i
     set opens = i.opens + case when coalesce(p_started, false) then 0 else 1 end,
         first_opened_at = coalesce(i.first_opened_at, now()),
         last_opened_at = now()
   where i.code = p_code
  returning i.* into v_inv;
  if not found then
    return 'unknown';
  end if;
  v_state := public.growth_invite_state(v_inv.revoked_at, v_inv.uses, v_inv.max_uses, v_inv.expires_at);
  perform public.growth_event(case when coalesce(p_started, false) then 'invite_started' else 'invite_opened' end,
    null, v_inv.id, null, null, case when v_state = 'live' then null else v_state end);
  return v_state;
end;
$$;

-- The welcome page's read. No row for an unknown code.
create or replace function public.growth_invite_status(p_code text)
returns table (id bigint, name text, note text, company text, plan_id text, grant_months integer, grant_until date,
               lang text, expires_at timestamptz, status text)
language sql
stable
security invoker
set search_path = ''
as $$
  select i.id, i.name, i.note, i.company, i.plan_id, i.grant_months, i.grant_until, i.lang, i.expires_at,
         public.growth_invite_state(i.revoked_at, i.uses, i.max_uses, i.expires_at)
    from public.growth_invites i where i.code = p_code;
$$;

-- Ends grants of one account whose end has passed, as the upkeep would, so a
-- new grant is never held back by one the upkeep has not reached yet.
create or replace function public.growth_lapse_user(p_user uuid)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_n integer := 0;
  r   record;
begin
  for r in
    update public.growth_plan_grants g set ended_at = now(), end_reason = 'lapsed'
     where g.user_id = p_user and g.ended_at is null and g.ends_at is not null and g.ends_at <= now()
    returning g.user_id, g.plan_id, g.previous_plan_id
  loop
    update public.profiles p set plan_id = coalesce(r.previous_plan_id, 'free'), updated_at = now()
     where p.id = r.user_id and p.plan_id = r.plan_id;
    perform public.growth_event('grant_lapsed', r.user_id, null, null, null, null);
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;

-- The one place an invite's use is counted and its plan given, all in the
-- caller's transaction. Two sign ups at once on a one use invite: the
-- update's `uses < max_uses` lets one through. Answers redeemed, or the
-- failure: unknown, revoked, expired, used_up or has_grant.
create or replace function public.growth_redeem_invite(p_invite bigint, p_user uuid, p_via text)
returns text
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_inv   public.growth_invites;
  v_state text;
  v_prev  text;
  v_grant bigint;
begin
  update public.growth_invites i set uses = i.uses + 1, updated_at = now()
   where i.id = p_invite and i.revoked_at is null and i.expires_at > now() and i.uses < i.max_uses
  returning i.* into v_inv;
  if not found then
    select public.growth_invite_state(i.revoked_at, i.uses, i.max_uses, i.expires_at) into v_state
      from public.growth_invites i where i.id = p_invite;
    v_state := coalesce(v_state, 'unknown');
    perform public.growth_event('invite_failed', p_user,
      case when v_state = 'unknown' then null else p_invite end, null, null, v_state);
    return v_state;
  end if;

  select p.plan_id into v_prev from public.profiles p where p.id = p_user for update;
  perform public.growth_lapse_user(p_user);
  if exists (select 1 from public.growth_plan_grants g where g.user_id = p_user and g.ended_at is null) then
    update public.growth_invites i set uses = i.uses - 1, updated_at = now() where i.id = p_invite;
    perform public.growth_event('invite_failed', p_user, p_invite, null, null, 'has_grant');
    return 'has_grant';
  end if;
  select p.plan_id into v_prev from public.profiles p where p.id = p_user;

  insert into public.growth_plan_grants (user_id, plan_id, previous_plan_id, source, invite_id, ceiling_micros, ends_at)
  values (p_user, v_inv.plan_id, v_prev, 'invite', v_inv.id, v_inv.ceiling_micros,
          case when v_inv.grant_months is not null then now() + make_interval(months => v_inv.grant_months)
               when v_inv.grant_until is not null then (v_inv.grant_until + 1)::timestamp at time zone 'utc' end)
  returning id into v_grant;
  update public.profiles p set plan_id = v_inv.plan_id, updated_at = now() where p.id = p_user;
  insert into public.growth_invite_redemptions (invite_id, user_id, grant_id, via)
  values (v_inv.id, p_user, v_grant, p_via)
  on conflict (invite_id, user_id) do update set grant_id = excluded.grant_id, via = excluded.via, created_at = now();
  perform public.growth_event('invite_redeemed', p_user, v_inv.id, null, null, null);
  return 'redeemed';
end;
$$;

-- Ends the account's live grant (replaced by an admin's plan change, or
-- revoked). Does not touch plan_id: the admin's change does that itself.
create or replace function public.growth_end_grant(p_user uuid, p_reason text)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
begin
  update public.growth_plan_grants g set ended_at = now(), end_reason = p_reason
   where g.user_id = p_user and g.ended_at is null;
  if not found then
    return false;
  end if;
  perform public.growth_event('grant_ended', p_user, null, null, null, p_reason);
  return true;
end;
$$;

-- Ends up to p_limit grants whose end has passed, and puts each account back
-- on its plan from before when its plan is still the grant's. Answers how many.
create or replace function public.growth_lapse_grants(p_limit integer)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_n integer := 0;
  r   record;
begin
  for r in
    update public.growth_plan_grants g set ended_at = now(), end_reason = 'lapsed'
     where g.id in (select x.id from public.growth_plan_grants x
                     where x.ended_at is null and x.ends_at is not null and x.ends_at <= now()
                     order by x.ends_at limit greatest(coalesce(p_limit, 1000), 1))
    returning g.user_id, g.plan_id, g.previous_plan_id
  loop
    update public.profiles p set plan_id = coalesce(r.previous_plan_id, 'free'), updated_at = now()
     where p.id = r.user_id and p.plan_id = r.plan_id;
    perform public.growth_event('grant_lapsed', r.user_id, null, null, null, null);
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;


-- 7. Referrals ---------------------------------------------------------------------------

-- The account's referral code. With none yet, stores p_candidate and answers
-- it; null when the candidate is taken by another account (the site makes a
-- new one and asks again).
create or replace function public.growth_referral_code(p_user uuid, p_candidate text)
returns text
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_code text;
begin
  select c.code into v_code from public.growth_referral_codes c where c.user_id = p_user;
  if found then
    return v_code;
  end if;
  begin
    insert into public.growth_referral_codes (user_id, code) values (p_user, p_candidate)
    on conflict (user_id) do nothing;
  exception when unique_violation then
    return null;
  end;
  select c.code into v_code from public.growth_referral_codes c where c.user_id = p_user;
  return v_code;
end;
$$;

-- What a code typed on the sign up page is: invite_live, invite_ended,
-- referral or unknown.
create or replace function public.growth_code_kind(p_code text)
returns text
language sql
stable
security invoker
set search_path = ''
as $$
  select case
    when p_code ~ '^[0-9A-Za-z]{22}$' then coalesce(
      (select case when public.growth_invite_state(i.revoked_at, i.uses, i.max_uses, i.expires_at) = 'live'
                   then 'invite_live' else 'invite_ended' end
         from public.growth_invites i where i.code = p_code), 'unknown')
    when p_code ~ '^[0-9a-hjkmnp-tv-z]{8}$' and exists (select 1 from public.growth_referral_codes c where c.code = p_code) then 'referral'
    else 'unknown' end;
$$;

-- An open of a referral link. True when the code names an account, which it
-- never returns.
create or replace function public.growth_referral_open(p_code text)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_user uuid;
begin
  select c.user_id into v_user from public.growth_referral_codes c where c.code = p_code;
  if not found then
    return false;
  end if;
  perform public.growth_event('referral_opened', v_user, null, null, null, null);
  return true;
end;
$$;

create or replace function public.growth_note_referral_copy(p_user uuid)
returns void
language sql
security invoker
set search_path = ''
as $$
  select public.growth_event('referral_copied', p_user, null, null, null, null);
$$;

-- Everything growth does once an account is made, in one transaction:
-- where it came from, its install, its invite and its referral. Called
-- right after the account is made (src/lib/growth/redeem.ts), which tries
-- twice. Safe to run twice for one account: the first answer is kept in
-- growth_signups.outcome, and a later call gets it back and writes nothing,
-- so a retry after a first call that committed cannot turn an invite or a
-- referral sign up back into organic or write a second signup_made.
create or replace function public.growth_on_sign_up(
  p_user uuid, p_install uuid, p_invite text, p_referral text, p_device_key text, p_ip text, p_utm jsonb
) returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_shape    text := '^[a-z0-9._-]{1,40}$';
  v_source   text := 'organic';
  v_invite   text;
  v_inv_id   bigint;
  v_referral text;
  v_ref_id   bigint;
  v_referrer uuid;
  v_status   text;
  v_block    text;
  v_ip       inet;
  v_mask     integer;
  v_net      inet;
  v_created  timestamptz;
  v_done     jsonb;
  v_out      jsonb;
begin
  select p.created_at into v_created from public.profiles p where p.id = p_user;
  if not found then
    raise exception 'no such account' using errcode = 'P0002';
  end if;

  -- 0. Once per account. Two calls at once wait for each other.
  perform pg_advisory_xact_lock(hashtextextended('growth_signup:' || p_user::text, 0));
  select s.outcome into v_done from public.growth_signups s where s.user_id = p_user;
  if v_done is not null then
    return v_done;
  end if;

  -- 1. The sign up row, with its install and campaign.
  insert into public.growth_signups as s (user_id, created_at, source, install_id, utm_source, utm_medium, utm_campaign)
  values (p_user, v_created, 'organic', p_install,
          case when p_utm ->> 'source' ~ v_shape then p_utm ->> 'source' end,
          case when p_utm ->> 'medium' ~ v_shape then p_utm ->> 'medium' end,
          case when p_utm ->> 'campaign' ~ v_shape then p_utm ->> 'campaign' end)
  on conflict (user_id) do update
    set install_id = coalesce(excluded.install_id, s.install_id),
        utm_source = coalesce(excluded.utm_source, s.utm_source),
        utm_medium = coalesce(excluded.utm_medium, s.utm_medium),
        utm_campaign = coalesce(excluded.utm_campaign, s.utm_campaign);

  -- 2. The install.
  if p_install is not null then
    perform public.growth_install_link(p_install, p_user);
  end if;

  -- 3. The invite.
  if p_invite is not null then
    select i.id into v_inv_id from public.growth_invites i where i.code = p_invite;
    if not found then
      perform public.growth_event('invite_failed', p_user, null, null, null, 'unknown');
      v_invite := 'unknown';
    else
      v_invite := public.growth_redeem_invite(v_inv_id, p_user, 'sign_up');
    end if;
  end if;

  -- 4. The referral, or the first reason it does not count.
  if p_referral is not null then
    select c.user_id into v_referrer from public.growth_referral_codes c where c.code = p_referral;
    if not found then
      perform public.growth_event('referral_unknown', p_user, null, null, null, null);
      v_referral := 'unknown';
    else
      if v_referrer = p_user then
        v_block := 'self_account';
      elsif p_device_key is not null and (
              exists (select 1 from public.trusted_devices t where t.user_id = v_referrer and t.device_key = p_device_key)
              or exists (select 1 from public.device_sign_ups d where d.device_key = p_device_key and d.user_id = v_referrer)) then
        v_block := 'same_device';
      elsif p_install is not null and exists (select 1 from public.growth_installs gi where gi.install_id = p_install and gi.user_id = v_referrer) then
        v_block := 'same_install';
      else
        if p_ip is not null then
          begin
            v_ip := btrim(p_ip)::inet;
          exception when others then
            v_ip := null;
          end;
          if v_ip is not null and masklen(v_ip) not in (32, 128) then
            v_ip := null;
          end if;
        end if;
        if v_ip is not null then
          v_mask := case when family(v_ip) = 4 then 24 else 48 end;
          v_net := network(set_masklen(v_ip, v_mask));
          if exists (select 1 from public.security_events s
                      where s.user_id = v_referrer and s.ip is not null and s.created_at > now() - interval '30 days'
                        and case when family(s.ip) = family(v_ip) then network(set_masklen(s.ip, v_mask)) = v_net else false end) then
            v_block := 'same_network';
          end if;
        end if;
        if v_block is null and exists (select 1 from public.profiles p where p.id = v_referrer and p.status = 'suspended') then
          v_block := 'referrer_inactive';
        end if;
      end if;
      v_status := case when v_block is null then 'pending' else 'blocked' end;
      insert into public.growth_referrals (referrer_user_id, referred_user_id, code, status, block_reason, created_at)
      values (v_referrer, p_user, p_referral, v_status, v_block, v_created)
      on conflict (referred_user_id) do nothing
      returning id into v_ref_id;
      if v_ref_id is null then
        v_referral := null;
      else
        perform public.growth_event(case when v_block is null then 'referral_signup' else 'referral_blocked' end,
          p_user, null, v_ref_id, null, v_block);
        v_referral := v_status;
      end if;
    end if;
  end if;

  -- 5. Where it came from. The invite's plan wins when both apply.
  if v_invite = 'redeemed' then
    v_source := 'invite';
  elsif v_referral = 'pending' then
    v_source := 'referral';
  end if;
  v_out := jsonb_build_object('source', v_source, 'invite', v_invite, 'referral', v_referral);
  update public.growth_signups s
     set source = v_source,
         invite_id = case when v_invite = 'redeemed' then v_inv_id else s.invite_id end,
         referral_id = coalesce(v_ref_id, s.referral_id),
         outcome = v_out
   where s.user_id = p_user;
  perform public.growth_event('signup_made', p_user, case when v_invite = 'redeemed' then v_inv_id end, v_ref_id, p_install, v_source);

  return v_out;
end;
$$;

-- Pays a pending referral once the referred account qualifies: a verified
-- email (set, and not on the placeholder domain), a connected extension (a
-- devices row, revoked or not) and a finished first build, the last of them
-- within 30 days of sign up. Answers none, waiting, expired, qualified (no
-- referrer left), capped (20 rewards this UTC month already) or rewarded.
create or replace function public.growth_try_qualify(p_user uuid)
returns text
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_ref     public.growth_referrals;
  v_email   text;
  v_created timestamptz;
  v_build   timestamptz;
  v_device  timestamptz;
  v_month   timestamptz := date_trunc('month', now() at time zone 'utc') at time zone 'utc';
  v_paid    integer;
begin
  select r.* into v_ref from public.growth_referrals r
   where r.referred_user_id = p_user and r.status = 'pending' for update;
  if not found then
    return 'none';
  end if;
  select p.email, p.created_at, p.first_build_at into v_email, v_created, v_build from public.profiles p where p.id = p_user;
  select min(d.created_at) into v_device from public.devices d where d.user_id = p_user;
  if v_email is null or v_email like '%@users.coere.ai' or v_device is null or v_build is null then
    return 'waiting';
  end if;

  if greatest(v_device, v_build) > v_created + interval '30 days' then
    update public.growth_referrals r set status = 'expired', expired_at = now(), updated_at = now() where r.id = v_ref.id;
    perform public.growth_event('referral_expired', v_ref.referrer_user_id, null, v_ref.id, null, null);
    return 'expired';
  end if;

  if v_ref.referrer_user_id is null then
    update public.growth_referrals r set status = 'qualified', qualified_at = now(), updated_at = now() where r.id = v_ref.id;
    perform public.growth_event('referral_qualified', null, null, v_ref.id, null, null);
    return 'qualified';
  end if;

  -- One reward at a time per referrer, so two at once cannot both pass the 20.
  perform pg_advisory_xact_lock(hashtextextended('growth_ref:' || v_ref.referrer_user_id::text, 0));
  select count(*) into v_paid from public.growth_credit_ledger l
   where l.user_id = v_ref.referrer_user_id and l.reason = 'referral_reward' and l.created_at >= v_month;
  if v_paid >= 20 then
    update public.growth_referrals r set status = 'qualified', qualified_at = now(), updated_at = now() where r.id = v_ref.id;
    perform public.growth_event('referral_qualified', v_ref.referrer_user_id, null, v_ref.id, null, null);
    perform public.growth_event('referral_capped', v_ref.referrer_user_id, null, v_ref.id, null, null);
    return 'capped';
  end if;

  insert into public.growth_credit_ledger (user_id, amount_micros, reason, referral_id)
  values (v_ref.referrer_user_id, 5000000, 'referral_reward', v_ref.id);
  update public.growth_referrals r set status = 'rewarded', qualified_at = now(), rewarded_at = now(), updated_at = now() where r.id = v_ref.id;
  perform public.growth_event('referral_qualified', v_ref.referrer_user_id, null, v_ref.id, null, null);
  perform public.growth_event('referral_rewarded', v_ref.referrer_user_id, null, v_ref.id, null, null);
  return 'rewarded';
end;
$$;

-- The two moments a referral can qualify: the first build finishing, and a
-- device being connected. A failure here never fails the write that fired
-- it (an events batch, a token trade), so it writes nothing and raises
-- nothing. They run as their owner, so whichever role writes the row, the
-- referral tables are reachable.
create or replace function public.growth_qualify_on_build()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  begin
    perform public.growth_try_qualify(new.id);
  exception when others then
    null;
  end;
  return null;
end;
$$;

create or replace function public.growth_qualify_on_device()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  begin
    perform public.growth_try_qualify(new.user_id);
  exception when others then
    null;
  end;
  return null;
end;
$$;

-- Voids a referral from any status. A paid one is taken back from the ledger.
-- Answers voided, already or not_found.
create or replace function public.growth_admin_void_referral(p_id bigint, p_note text)
returns text
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_ref public.growth_referrals;
begin
  select r.* into v_ref from public.growth_referrals r where r.id = p_id for update;
  if not found then
    return 'not_found';
  end if;
  if v_ref.status = 'voided' then
    return 'already';
  end if;
  update public.growth_referrals r
     set status_before_void = v_ref.status, status = 'voided', voided_at = now(),
         void_note = nullif(left(btrim(coalesce(p_note, '')), 200), ''), updated_at = now()
   where r.id = p_id;
  if v_ref.status = 'rewarded' and v_ref.referrer_user_id is not null then
    insert into public.growth_credit_ledger (user_id, amount_micros, reason, referral_id)
    values (v_ref.referrer_user_id, -5000000, 'referral_void', v_ref.id);
  end if;
  perform public.growth_event('referral_voided', v_ref.referrer_user_id, null, v_ref.id, null, null);
  return 'voided';
end;
$$;

-- Restores a voided referral to where it stood (a paid one is paid again,
-- outside the monthly 20), or lets a blocked one through as pending and
-- qualifies it when it can. Answers the new status, not_found or
-- not_restorable.
create or replace function public.growth_admin_restore_referral(p_id bigint)
returns text
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_ref    public.growth_referrals;
  v_status text;
begin
  select r.* into v_ref from public.growth_referrals r where r.id = p_id for update;
  if not found then
    return 'not_found';
  end if;
  if v_ref.status = 'voided' then
    v_status := coalesce(v_ref.status_before_void, 'pending');
    update public.growth_referrals r
       set status = v_status, status_before_void = null, voided_at = null, void_note = null, updated_at = now()
     where r.id = p_id;
    if v_status = 'rewarded' and v_ref.referrer_user_id is not null then
      insert into public.growth_credit_ledger (user_id, amount_micros, reason, referral_id)
      values (v_ref.referrer_user_id, 5000000, 'referral_restore', v_ref.id);
    end if;
  elsif v_ref.status = 'blocked' then
    update public.growth_referrals r set status = 'pending', block_reason = null, updated_at = now() where r.id = p_id;
    v_status := 'pending';
  else
    return 'not_restorable';
  end if;
  perform public.growth_event('referral_restored', v_ref.referrer_user_id, null, v_ref.id, null, null);
  if v_status = 'pending' and v_ref.referred_user_id is not null then
    perform public.growth_try_qualify(v_ref.referred_user_id);
    select r.status into v_status from public.growth_referrals r where r.id = p_id;
  end if;
  return v_status;
end;
$$;

-- An admin gives an invite to an existing account (Give to an account).
create or replace function public.growth_admin_give_invite(p_invite bigint, p_user uuid)
returns text
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_out text;
begin
  v_out := public.growth_redeem_invite(p_invite, p_user, 'admin');
  if v_out = 'redeemed' then
    update public.growth_signups s set invite_id = p_invite where s.user_id = p_user and s.invite_id is null;
  end if;
  return v_out;
end;
$$;

-- A new account's sign up row, as organic until growth_on_sign_up says more.
create or replace function public.growth_signup_row()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.growth_signups (user_id, created_at, source) values (new.id, new.created_at, 'organic')
  on conflict (user_id) do nothing;
  return null;
end;
$$;


-- 8. Active days and measures ---------------------------------------------------------

-- Each new active day of an account into growth_active_days. Nothing else
-- is kept: DAU, WAU and MAU are read from these rows (growth_active_levels),
-- so two batches at once, a late day, or a person who deleted their usage
-- statistics and came back can never count anyone twice.
create or replace function public.growth_note_active_day()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if coalesce(new.uses, 0) > 0 then
    insert into public.growth_active_days (user_id, day) values (new.user_id, new.day)
    on conflict do nothing;
  end if;
  return null;
end;
$$;

-- Stores one batch of timings and sizes from the extension (POST
-- /api/v1/events `measures`, checked by the route). Nothing while the
-- account has usage statistics off. An entry that would take the account
-- past p_day_runs runs of its kind today is dropped whole. Answers how many
-- entries were stored.
create or replace function public.record_app_measures(p_user uuid, p_measures jsonb, p_day_runs integer)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_share boolean;
  v_today date := (now() at time zone 'utc')::date;
  v_used  bigint;
  v_hist  bigint[];
  v_day   date;
  v_ai    text;
  v_n     integer := 0;
  e       record;
begin
  if p_measures is null or jsonb_typeof(p_measures) <> 'array' or jsonb_array_length(p_measures) = 0 then
    return 0;
  end if;
  select p.share_usage into v_share from public.profiles p where p.id = p_user;
  if not found or not coalesce(v_share, true) then
    return 0;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('measures:' || p_user::text, 0));

  for e in
    select x.kind, x.hour, x.ai, x.runs, x.hist,
           greatest(coalesce(x.ms, 0), 0) as ms, greatest(coalesce(x.chats, 0), 0) as chats,
           greatest(coalesce(x.chars, 0), 0) as chars, greatest(coalesce(x.failures, 0), 0) as failures,
           greatest(coalesce(x.memories, 0), 0) as memories, greatest(coalesce(x."firstBuilds", 0), 0) as first_builds,
           greatest(coalesce(x."sourceTokens", 0), 0) as source_tokens, greatest(coalesce(x."injectedTokens", 0), 0) as injected_tokens,
           greatest(coalesce(x."tokensMoved", 0), 0) as tokens_moved
      from jsonb_to_recordset(p_measures) as x(kind text, hour text, ai text, runs bigint, ms bigint, chats bigint, chars bigint,
             failures bigint, memories bigint, "firstBuilds" bigint, "sourceTokens" bigint, "injectedTokens" bigint,
             "tokensMoved" bigint, hist jsonb)
  loop
    continue when e.kind is null or e.kind not in ('chat_save', 'extract_all', 'memory_build', 'context_import', 'transfer');
    continue when e.runs is null or e.runs < 1;
    v_used := coalesce((select u.runs from public.activity_measure_user_day u
                         where u.user_id = p_user and u.day = v_today and u.kind = e.kind), 0);
    continue when v_used + e.runs > coalesce(p_day_runs, 0);
    insert into public.activity_measure_user_day as t (user_id, day, kind, runs) values (p_user, v_today, e.kind, e.runs)
    on conflict (user_id, day, kind) do update set runs = t.runs + excluded.runs;

    v_hist := array_fill(0::bigint, array[12]);
    if jsonb_typeof(e.hist) = 'array' and jsonb_array_length(e.hist) = 12
       and not exists (select 1 from jsonb_array_elements(e.hist) h(v) where jsonb_typeof(h.v) <> 'number') then
      v_hist := array(select greatest(trunc((h.v #>> '{}')::numeric), 0)::bigint
                        from jsonb_array_elements(e.hist) with ordinality as h(v, i) order by h.i);
    end if;
    v_day := (public.activity_hour(e.hour) at time zone 'utc')::date;
    v_ai := case when e.kind = 'memory_build' then '' else public.activity_ai(e.ai) end;

    insert into public.activity_measure_daily as t
      (day, kind, ai, runs, ms, chats, chars, failures, memories, first_builds, source_tokens, injected_tokens, tokens_moved, hist)
    values (v_day, e.kind, v_ai, e.runs, e.ms, e.chats, e.chars, e.failures, e.memories, e.first_builds,
            e.source_tokens, e.injected_tokens, e.tokens_moved, v_hist)
    on conflict (day, kind, ai) do update
      set runs = t.runs + excluded.runs, ms = t.ms + excluded.ms, chats = t.chats + excluded.chats,
          chars = t.chars + excluded.chars, failures = t.failures + excluded.failures,
          memories = t.memories + excluded.memories, first_builds = t.first_builds + excluded.first_builds,
          source_tokens = t.source_tokens + excluded.source_tokens, injected_tokens = t.injected_tokens + excluded.injected_tokens,
          tokens_moved = t.tokens_moved + excluded.tokens_moved,
          hist = array(select x.a + x.b from unnest(t.hist, excluded.hist) with ordinality as x(a, b, i) order by x.i);
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;


-- 9. Formulas -------------------------------------------------------------------------

-- Time saved for a number of original context tokens: 0.75 words a token,
-- read at 238 words a minute, in whole seconds (docs/accounts.md 15).
create or replace function public.growth_time_saved_seconds(p_tokens numeric)
returns numeric
language sql
immutable
set search_path = ''
as $$
  select round(coalesce(p_tokens, 0) * 45 / 238);
$$;

-- The original context tokens of one UTC day and AI of context imports
-- (docs/accounts.md 15.1): the source tokens the extension measured, when
-- its measures cover every import counted that day for that AI (runs at
-- least the uses); else tokens saved plus tokens sent, the larger of the
-- source and the block per import, which every version sends. The
-- TypeScript twin is originalTokens in src/lib/growth/savings.ts.
create or replace function public.growth_original_tokens(p_uses bigint, p_saved bigint, p_sent bigint, p_runs bigint, p_source bigint)
returns bigint
language sql
immutable
set search_path = ''
as $$
  select (case when coalesce(p_runs, 0) > 0 and coalesce(p_runs, 0) >= coalesce(p_uses, 0) then greatest(coalesce(p_source, 0), 0)
               else greatest(coalesce(p_saved, 0), 0) + greatest(coalesce(p_sent, 0), 0) end)::bigint;
$$;

-- A quantile of a 12 bucket timing histogram, in ms. Bucket i holds
-- [edge i, edge i + 1), the last [120000, infinity). The value is
-- interpolated inside the bucket where the running count reaches p_q of the
-- total; the last bucket answers 120000. Null for an empty histogram. The
-- TypeScript twin is quantileMs in src/lib/growth/savings.ts.
create or replace function public.growth_hist_quantile(p_hist bigint[], p_q numeric)
returns numeric
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_edges  numeric[] := array[0, 100, 250, 500, 1000, 2000, 4000, 8000, 15000, 30000, 60000, 120000];
  v_total  numeric := 0;
  v_target numeric;
  v_before numeric := 0;
  v_count  numeric;
  i        integer;
begin
  if p_hist is null or coalesce(array_length(p_hist, 1), 0) <> 12 then
    return null;
  end if;
  for i in 1..12 loop
    v_total := v_total + greatest(coalesce(p_hist[i], 0), 0);
  end loop;
  if v_total = 0 then
    return null;
  end if;
  v_target := least(greatest(coalesce(p_q, 0.5), 0), 1) * v_total;
  for i in 1..12 loop
    v_count := greatest(coalesce(p_hist[i], 0), 0);
    if v_count > 0 and v_before + v_count >= v_target then
      if i = 12 then
        return 120000;
      end if;
      return v_edges[i] + (v_target - v_before) / v_count * (v_edges[i + 1] - v_edges[i]);
    end if;
    v_before := v_before + v_count;
  end loop;
  return 120000;
end;
$$;


-- 10. Readers -------------------------------------------------------------------------
--
-- For /admin/growth, /admin/retention and /account, through the server's
-- key only. A range is UTC days [p_from, p_to]: p_to defaults to today,
-- p_from to the first account's day, and a range longer than 1,100 days
-- keeps its last 1,100. docs/accounts.md 17 defines every figure. Every
-- install and removal count and rate leaves out the ids the site first
-- heard of on the goodbye page (first_seen 'goodbye'): the page records any
-- id it is given, so those rows are kept but never counted.

-- The range every growth reader uses.
create or replace function public.growth_range(p_from date, p_to date)
returns table (range_from date, range_to date)
language sql
stable
rows 1
set search_path = ''
as $$
  with t as (select coalesce(p_to, (now() at time zone 'utc')::date) as d)
  select greatest(least(coalesce(p_from,
                                 (select min((p.created_at at time zone 'utc')::date) from public.profiles p),
                                 t.d), t.d), t.d - 1099),
         t.d
    from t;
$$;

-- Accounts at the end of UTC day p_day: confirmed sign ups up to it, less
-- accounts deleted up to it.
create or replace function public.growth_users_total(p_day date)
returns bigint
language sql
stable
set search_path = ''
as $$
  select (coalesce((select sum(d.new_users) from public.daily_totals d where d.day <= p_day), 0)
        - (select count(*) from public.security_events s
            where s.kind = 'account_deleted' and s.created_at < (p_day + 1)::timestamp at time zone 'utc'))::bigint;
$$;

-- A share as a number, or null when there is nothing to divide by.
create or replace function public.growth_share(p_part numeric, p_whole numeric)
returns numeric
language sql
immutable
set search_path = ''
as $$
  select case when coalesce(p_whole, 0) = 0 then null else round(coalesce(p_part, 0) / p_whole, 6) end;
$$;

-- DAU, WAU and MAU for each UTC day in [p_from, p_to], read from the active
-- days held now: day d counts an account in DAU when it was active on d, in
-- WAU when it was active in [d - 6, d], and in MAU in [d - 29, d]. One pass
-- over the active days of [p_from - 29, p_to]: an account's days whose
-- windows touch make one run, which counts from its first day to n - 1 days
-- after its last. A deleted account, or one that deleted its usage
-- statistics, has no active days left, so it drops out of the past too.
create or replace function public.growth_active_levels(p_from date, p_to date)
returns table (day date, dau bigint, wau bigint, mau bigint)
language sql
stable
set search_path = ''
as $$
  with a as (
    select x.user_id, x.day,
           lag(x.day) over (partition by x.user_id order by x.day) as prev,
           lead(x.day) over (partition by x.user_id order by x.day) as next
      from public.growth_active_days x
     where x.day between p_from - 29 and p_to
  ), w(n) as (values (1), (7), (30)),
  pts as (
    select w.n, g::date as d, 0 as delta from w, generate_series(p_from::timestamp, p_to::timestamp, interval '1 day') g
    union all
    select w.n, a.day, 1 from a, w where a.prev is null or a.day - a.prev > w.n
    union all
    select w.n, a.day + w.n, -1 from a, w where (a.next is null or a.next - a.day > w.n) and a.day + w.n <= p_to
  ), lv as (
    select pts.n, pts.d, sum(pts.delta) over (partition by pts.n order by pts.d) as level from pts
  )
  select lv.d, coalesce(max(lv.level) filter (where lv.n = 1), 0)::bigint,
         coalesce(max(lv.level) filter (where lv.n = 7), 0)::bigint,
         coalesce(max(lv.level) filter (where lv.n = 30), 0)::bigint
    from lv
   where lv.d between p_from and p_to
   group by lv.d
   order by lv.d;
$$;

-- The original context tokens of the context imports per UTC day in
-- [p_from, p_to], each day and AI by growth_original_tokens.
create or replace function public.growth_original_by_day(p_from date, p_to date)
returns table (day date, tokens bigint)
language sql
stable
set search_path = ''
as $$
  select coalesce(a.day, m.day), sum(public.growth_original_tokens(a.uses, a.tokens_saved, a.tokens_sent, m.runs, m.source_tokens))::bigint
    from (select x.day, x.ai, x.uses, x.tokens_saved, x.tokens_sent from public.activity_daily x
           where x.kind = 'context_import' and x.day between p_from and p_to) a
    full join (select y.day, y.ai, y.runs, y.source_tokens from public.activity_measure_daily y
                where y.kind = 'context_import' and y.day between p_from and p_to) m
      on m.day = a.day and m.ai = a.ai
   group by 1;
$$;

-- The Growth page's tiles over the range.
create or replace function public.admin_growth_summary(p_from date, p_to date)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  f        date;
  t        date;
  v_today  date := (now() at time zone 'utc')::date;
  v_m0     date;
  v_m1     date;
  v_m2     date;
  v_days   integer;
  v_a      date;
  v_b      date;
  v_months integer;
  v_cs     bigint;
  v_ce     bigint;
  v_out    jsonb;
  v_active date;
  v_lfm    date;
begin
  select r.range_from, r.range_to into f, t from public.growth_range(p_from, p_to) r;
  v_m0 := date_trunc('month', t)::date;
  v_m1 := (v_m0 - interval '1 month')::date;
  v_m2 := (v_m0 - interval '2 months')::date;
  v_days := t - v_m0;
  -- Full months inside the range: the first starts on or after f, the last ends on or before t.
  v_a := case when f = date_trunc('month', f)::date then f else (date_trunc('month', f) + interval '1 month')::date end;
  v_b := (date_trunc('month', t + 1) - interval '1 day')::date;
  v_months := case when v_b >= v_a then ((extract(year from v_b) - extract(year from v_a)) * 12 + extract(month from v_b) - extract(month from v_a))::integer else -1 end;
  if v_months >= 1 then
    v_cs := public.growth_users_total((v_a + interval '1 month' - interval '1 day')::date);
    v_ce := public.growth_users_total(v_b);
  end if;
  v_active := least(t, v_today);
  v_lfm := v_m1;

  with nu as (
    select coalesce(sum(d.new_users) filter (where d.day between f and t), 0)::bigint as range_new,
           coalesce(sum(d.new_users) filter (where d.day between t - 6 and t), 0)::bigint as week_new,
           coalesce(sum(d.new_users) filter (where d.day between t - 13 and t - 7), 0)::bigint as prev_week_new,
           coalesce(sum(d.new_users) filter (where d.day >= v_m1 and d.day < v_m0), 0)::bigint as m1_new,
           coalesce(sum(d.new_users) filter (where d.day >= v_m2 and d.day < v_m1), 0)::bigint as m2_new,
           coalesce(sum(d.new_users) filter (where d.day between v_m0 and t), 0)::bigint as m0_new,
           coalesce(sum(d.new_users) filter (where d.day between v_m1 and least(v_m1 + v_days, v_m0 - 1)), 0)::bigint as m1_same,
           coalesce(sum(d.cost_micros) filter (where d.day between f and t), 0)::bigint as range_cost,
           coalesce(sum(d.cost_micros) filter (where d.day >= v_lfm and d.day < v_m0), 0)::bigint as lfm_cost
      from public.daily_totals d where d.day >= least(f, v_m2, t - 13) and d.day <= t
  ), ut as (
    select public.growth_users_total(t) as now_total, public.growth_users_total(t - 7) as week_ago,
           public.growth_users_total(f - 1) as at_start
  ), act as (
    select count(*)::bigint as eligible,
           count(*) filter (where p.first_build_at is not null and p.first_build_at <= s.created_at + interval '7 days')::bigint as activated
      from public.growth_signups s join public.profiles p on p.id = s.user_id
     where (s.created_at at time zone 'utc')::date between f and t and s.created_at <= now() - interval '7 days'
  ), inv as (
    select count(*)::bigint as created, count(*) filter (where i.opens > 0)::bigint as opened,
           count(*) filter (where i.uses > 0)::bigint as redeemed
      from public.growth_invites i where (i.created_at at time zone 'utc')::date between f and t
  ), ev as (
    select count(distinct e.user_id) filter (where e.kind = 'referral_copied')::bigint as shared,
           count(*) filter (where e.kind = 'referral_opened')::bigint as opens
      from public.growth_events e
     where e.kind in ('referral_copied', 'referral_opened')
       and e.created_at >= f::timestamp at time zone 'utc' and e.created_at < (t + 1)::timestamp at time zone 'utc'
  ), refs as (
    select count(*) filter (where (r.created_at at time zone 'utc')::date between f and t
                              and r.status <> 'blocked' and coalesce(r.status_before_void, '') <> 'blocked')::bigint as signups,
           count(*) filter (where (r.created_at at time zone 'utc')::date between f and t
                              and (r.status = 'blocked' or r.status_before_void = 'blocked'))::bigint as blocked,
           count(*) filter (where (r.qualified_at at time zone 'utc')::date between f and t)::bigint as qualified
      from public.growth_referrals r
  ), led as (
    select count(*) filter (where l.reason = 'referral_reward')::bigint as rewards, coalesce(sum(l.amount_micros), 0)::bigint as paid
      from public.growth_credit_ledger l
     where l.created_at >= f::timestamp at time zone 'utc' and l.created_at < (t + 1)::timestamp at time zone 'utc'
  ), dwm as (
    select coalesce(max(l.dau), 0)::bigint as dau, coalesce(max(l.wau), 0)::bigint as wau, coalesce(max(l.mau), 0)::bigint as mau
      from public.growth_active_levels(v_active, v_active) l
  ), seen as (
    select coalesce((select c.accounts from public.active_counts c where c.grain = 'day' and c.at = t::timestamp at time zone 'utc'), 0)::bigint as day,
           coalesce((select c.accounts from public.active_counts c where c.grain = 'week' and c.at = date_trunc('week', t::timestamp) at time zone 'utc'), 0)::bigint as week,
           coalesce((select c.accounts from public.active_counts c where c.grain = 'month' and c.at = v_m0::timestamp at time zone 'utc'), 0)::bigint as month,
           coalesce((select c.accounts from public.active_counts c where c.grain = 'month' and c.at = v_lfm::timestamp at time zone 'utc'), 0)::bigint as lfm
  ), use as (
    select coalesce(sum(a.uses) filter (where a.kind = 'extract_chat'), 0)::bigint as chats,
           coalesce(sum(a.uses) filter (where a.kind = 'memory_built'), 0)::bigint as builds,
           coalesce(sum(a.uses) filter (where a.kind = 'context_import'), 0)::bigint as imports,
           coalesce(sum(a.uses) filter (where a.kind = 'transfer'), 0)::bigint as transfers,
           coalesce(sum(a.tokens_saved), 0)::bigint as saved,
           (select coalesce(sum(o.tokens), 0) from public.growth_original_by_day(f, t) o)::bigint as original
      from public.activity_daily a where a.day between f and t
  ), ai as (
    select coalesce(sum(m.input_tokens + m.output_tokens + m.cache_write_tokens + m.cache_read_tokens), 0)::bigint as tokens
      from public.usage_model_daily m where m.day between f and t
  ), fb as (
    select count(*)::bigint as accounts, avg(p.first_build_mark_micros) as avg_micros
      from public.profiles p
     where p.first_build_at >= f::timestamp at time zone 'utc' and p.first_build_at < (t + 1)::timestamp at time zone 'utc'
  )
  select jsonb_build_object(
    'from', f, 'to', t,
    'usersTotal', ut.now_total, 'usersAtStart', ut.at_start, 'newUsers', nu.range_new,
    'week', jsonb_build_object('newUsers', nu.week_new, 'previous', nu.prev_week_new,
                               'growth', public.growth_share(nu.week_new - nu.prev_week_new, nu.prev_week_new),
                               'usersTotal', ut.now_total, 'usersWeekAgo', ut.week_ago,
                               'baseGrowth', public.growth_share(ut.now_total - ut.week_ago, ut.week_ago)),
    'lastMonth', jsonb_build_object('month', v_m1, 'newUsers', nu.m1_new, 'previous', nu.m2_new,
                                    'growth', public.growth_share(nu.m1_new - nu.m2_new, nu.m2_new)),
    'thisMonth', jsonb_build_object('month', v_m0, 'days', v_days + 1, 'newUsers', nu.m0_new, 'sameDaysLastMonth', nu.m1_same,
                                    'growth', public.growth_share(nu.m0_new - nu.m1_same, nu.m1_same)),
    'compound', jsonb_build_object('firstMonth', case when v_months >= 1 then v_a end,
                                   'lastMonth', case when v_months >= 1 then date_trunc('month', v_b)::date end,
                                   'months', greatest(v_months, 0), 'start', v_cs, 'end', v_ce,
                                   'rate', case when v_months >= 1 and coalesce(v_cs, 0) > 0 and coalesce(v_ce, 0) >= 0
                                                then round((power(v_ce::numeric / v_cs, 1.0 / v_months) - 1)::numeric, 6) end),
    'activation', jsonb_build_object('eligible', act.eligible, 'activated', act.activated, 'rate', public.growth_share(act.activated, act.eligible)),
    'invites', jsonb_build_object('created', inv.created, 'opened', inv.opened, 'redeemed', inv.redeemed,
                                  'openRate', public.growth_share(inv.opened, inv.created), 'redeemRate', public.growth_share(inv.redeemed, inv.opened)),
    'referrals', jsonb_build_object('linksShared', ev.shared, 'linkOpens', ev.opens, 'signups', refs.signups, 'blocked', refs.blocked,
                                    'qualified', refs.qualified, 'rewards', led.rewards, 'creditPaidMicros', led.paid,
                                    'viral', public.growth_share(refs.signups, ut.at_start)),
    'active', jsonb_build_object('day', v_active, 'dau', dwm.dau, 'wau', dwm.wau, 'mau', dwm.mau, 'dauMau', public.growth_share(dwm.dau, dwm.mau)),
    'seen', jsonb_build_object('day', seen.day, 'week', seen.week, 'month', seen.month),
    'usage', jsonb_build_object('chatsSaved', use.chats, 'memoriesBuilt', use.builds, 'contextImports', use.imports, 'transfers', use.transfers),
    'tokens', jsonb_build_object('ai', ai.tokens, 'aiCostMicros', nu.range_cost, 'saved', use.saved, 'original', use.original,
                                 'timeSavedSeconds', public.growth_time_saved_seconds(use.original)),
    'costPerSeen', jsonb_build_object('month', v_lfm, 'costMicros', nu.lfm_cost, 'seen', seen.lfm,
                                      'perSeenMicros', case when seen.lfm > 0 then round(nu.lfm_cost::numeric / seen.lfm, 2) end),
    'firstBuildCost', jsonb_build_object('accounts', fb.accounts, 'avgMicros', round(fb.avg_micros, 2))
  ) into v_out
  from nu, ut, act, inv, ev, refs, led, dwm, seen, use, ai, fb;
  return v_out;
end;
$$;

-- The Growth page's lines and bars, one row per bucket of p_grain (day,
-- week from Monday, or month) that meets the range. Flows add up the
-- bucket's days inside the range; levels (users_total, dau, wau, mau,
-- seen) are the bucket's last day inside the range.
create or replace function public.admin_growth_series(p_from date, p_to date, p_grain text)
returns table (bucket date, new_users bigint, deleted bigint, users_total bigint, signups_invite bigint, signups_referral bigint,
               signups_organic bigint, installs bigint, uninstalls bigint, dau bigint, wau bigint, mau bigint, seen bigint,
               chats_saved bigint, memories_built bigint, context_imports bigint, transfers bigint, ai_tokens bigint,
               ai_cost_micros bigint, tokens_saved bigint, original_tokens bigint, time_saved_seconds bigint, credit_micros bigint)
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  f       date;
  t       date;
  v_grain text := coalesce(nullif(p_grain, ''), 'day');
  v_step  interval;
  v_today date := (now() at time zone 'utc')::date;
  v_base  bigint;
begin
  if v_grain not in ('day', 'week', 'month') then
    raise exception 'unknown grain' using errcode = '22023';
  end if;
  select r.range_from, r.range_to into f, t from public.growth_range(p_from, p_to) r;
  v_step := case v_grain when 'day' then interval '1 day' when 'week' then interval '7 days' else interval '1 month' end;
  v_base := public.growth_users_total(f - 1);

  return query
  with b as (
    select g::date as b_start, least((g + v_step)::date - 1, t) as b_end
      from generate_series(date_trunc(v_grain, f::timestamp), t::timestamp, v_step) g
  ), days as (
    select g::date as day from generate_series(f::timestamp, t::timestamp, interval '1 day') g
  ), dt as (
    select d.day, d.new_users, d.cost_micros from public.daily_totals d where d.day between f and t
  ), del as (
    select (s.created_at at time zone 'utc')::date as day, count(*)::bigint as n
      from public.security_events s
     where s.kind = 'account_deleted' and s.created_at >= f::timestamp at time zone 'utc' and s.created_at < (t + 1)::timestamp at time zone 'utc'
     group by 1
  ), running as (
    select x.day, (v_base + sum(coalesce(dt.new_users, 0) - coalesce(del.n, 0)) over (order by x.day))::bigint as total
      from days x left join dt on dt.day = x.day left join del on del.day = x.day
  ), su as (
    select (s.created_at at time zone 'utc')::date as day, s.source, count(*)::bigint as n
      from public.growth_signups s
     where s.created_at >= f::timestamp at time zone 'utc' and s.created_at < (t + 1)::timestamp at time zone 'utc'
     group by 1, 2
  ), ins as (
    select (i.created_at at time zone 'utc')::date as day, count(*)::bigint as n
      from public.growth_installs i
     where i.first_seen = 'install' and i.created_at >= f::timestamp at time zone 'utc' and i.created_at < (t + 1)::timestamp at time zone 'utc'
     group by 1
  ), uni as (
    select (i.uninstalled_at at time zone 'utc')::date as day, count(*)::bigint as n
      from public.growth_installs i
     where i.first_seen <> 'goodbye'
       and i.uninstalled_at >= f::timestamp at time zone 'utc' and i.uninstalled_at < (t + 1)::timestamp at time zone 'utc'
     group by 1
  ), ad as (
    select a.day, sum(a.uses) filter (where a.kind = 'extract_chat') as chats,
           sum(a.uses) filter (where a.kind = 'memory_built') as builds,
           sum(a.uses) filter (where a.kind = 'context_import') as imports,
           sum(a.uses) filter (where a.kind = 'transfer') as transfers,
           sum(a.tokens_saved) as saved
      from public.activity_daily a where a.day between f and t group by a.day
  ), og as (
    select o.day, o.tokens as original from public.growth_original_by_day(f, t) o
  ), md as (
    select m.day, sum(m.input_tokens + m.output_tokens + m.cache_write_tokens + m.cache_read_tokens) as tokens
      from public.usage_model_daily m where m.day between f and t group by m.day
  ), led as (
    select (l.created_at at time zone 'utc')::date as day, sum(l.amount_micros) as amount
      from public.growth_credit_ledger l
     where l.created_at >= f::timestamp at time zone 'utc' and l.created_at < (t + 1)::timestamp at time zone 'utc'
     group by 1
  ), flows as (
    select b.b_start,
           coalesce(sum(dt.new_users), 0)::bigint as new_users,
           coalesce(sum(del.n), 0)::bigint as deleted,
           coalesce(sum(su_i.n), 0)::bigint as s_invite,
           coalesce(sum(su_r.n), 0)::bigint as s_referral,
           coalesce(sum(su_o.n), 0)::bigint as s_organic,
           coalesce(sum(ins.n), 0)::bigint as installs,
           coalesce(sum(uni.n), 0)::bigint as uninstalls,
           coalesce(sum(ad.chats), 0)::bigint as chats,
           coalesce(sum(ad.builds), 0)::bigint as builds,
           coalesce(sum(ad.imports), 0)::bigint as imports,
           coalesce(sum(ad.transfers), 0)::bigint as transfers,
           coalesce(sum(md.tokens), 0)::bigint as ai_tokens,
           coalesce(sum(dt.cost_micros), 0)::bigint as cost,
           coalesce(sum(ad.saved), 0)::bigint as saved,
           coalesce(sum(og.original), 0)::bigint as original,
           coalesce(sum(led.amount), 0)::bigint as credit
      from b
      join days x on x.day between greatest(b.b_start, f) and b.b_end
      left join dt on dt.day = x.day
      left join del on del.day = x.day
      left join su su_i on su_i.day = x.day and su_i.source = 'invite'
      left join su su_r on su_r.day = x.day and su_r.source = 'referral'
      left join su su_o on su_o.day = x.day and su_o.source = 'organic'
      left join ins on ins.day = x.day
      left join uni on uni.day = x.day
      left join ad on ad.day = x.day
      left join og on og.day = x.day
      left join md on md.day = x.day
      left join led on led.day = x.day
     group by b.b_start
  )
  select b.b_start, fl.new_users, fl.deleted, coalesce(rn.total, v_base)::bigint, fl.s_invite, fl.s_referral, fl.s_organic,
         fl.installs, fl.uninstalls,
         coalesce(gad.dau, 0)::bigint, coalesce(gad.wau, 0)::bigint, coalesce(gad.mau, 0)::bigint,
         coalesce(ac.accounts, 0)::bigint,
         fl.chats, fl.builds, fl.imports, fl.transfers, fl.ai_tokens, fl.cost, fl.saved, fl.original,
         public.growth_time_saved_seconds(fl.original)::bigint, fl.credit
    from b
    join flows fl on fl.b_start = b.b_start
    left join running rn on rn.day = b.b_end
    left join public.growth_active_levels(f, least(t, v_today)) gad on gad.day = least(b.b_end, v_today)
    left join public.active_counts ac on ac.grain = v_grain
         and ac.at = (case when v_grain = 'day' then b.b_end else b.b_start end)::timestamp at time zone 'utc'
   order by b.b_start;
end;
$$;

-- Sign ups in the range by how they came, and by utm source within each.
create or replace function public.admin_growth_sources(p_from date, p_to date)
returns table (source text, utm_source text, signups bigint)
language sql
stable
security invoker
set search_path = ''
as $$
  select s.source, s.utm_source, count(*)::bigint
    from public.growth_signups s, public.growth_range(p_from, p_to) r
   where s.created_at >= r.range_from::timestamp at time zone 'utc' and s.created_at < (r.range_to + 1)::timestamp at time zone 'utc'
   group by 1, 2
   order by 3 desc, 1, 2 nulls last;
$$;

-- The funnel over the range. Steps 1 and 2 are counts of their own (site
-- visitors and installs reported are not the same people); steps 5 to 7
-- are of the accounts made in step 4.
create or replace function public.admin_growth_funnel(p_from date, p_to date)
returns table (step integer, name text, value bigint)
language sql
stable
security invoker
set search_path = ''
as $$
  with r as (select g.range_from as f, g.range_to as t,
                    g.range_from::timestamp at time zone 'utc' as f_at,
                    (g.range_to + 1)::timestamp at time zone 'utc' as t_at
               from public.growth_range(p_from, p_to) g),
  made as (
    select s.user_id, s.created_at from public.growth_signups s, r
     where s.created_at >= r.f_at and s.created_at < r.t_at
  )
  select 1, 'site_visitors', (select count(distinct v.visitor_id) from public.site_visits v, r
                               where not v.is_bot and v.created_at >= r.f_at and v.created_at < r.t_at)::bigint
  union all
  select 2, 'installs', (select count(*) from public.growth_installs i, r
                          where i.first_seen = 'install' and i.created_at >= r.f_at and i.created_at < r.t_at)::bigint
  union all
  select 3, 'signups_started', (select count(*) from public.growth_events e, r
                                 where e.kind = 'signup_started' and e.created_at >= r.f_at and e.created_at < r.t_at)::bigint
  union all
  select 4, 'accounts_made', (select count(*) from made)::bigint
  union all
  select 5, 'extension_connected', (select count(*) from made m
                                     where exists (select 1 from public.devices d where d.user_id = m.user_id
                                                     and d.created_at <= m.created_at + interval '30 days'))::bigint
  union all
  select 6, 'first_memory', (select count(*) from made m join public.profiles p on p.id = m.user_id
                              where p.first_build_at is not null and p.first_build_at <= m.created_at + interval '30 days')::bigint
  union all
  select 7, 'active_day_7', (select count(*) from made m
                              where exists (select 1 from public.growth_active_days a where a.user_id = m.user_id
                                              and a.day between (m.created_at at time zone 'utc')::date + 7
                                                            and (m.created_at at time zone 'utc')::date + 13))::bigint
  order by 1;
$$;

-- Timings and sizes over the range: one row per kind and AI, and one per
-- kind with ai 'all'. units is what an average is per: runs for a chat save,
-- a context import and a transfer; chats for Extract all and a memory build.
create or replace function public.admin_growth_timings(p_from date, p_to date)
returns table (kind text, ai text, runs bigint, units bigint, ms bigint, avg_ms numeric, p50_ms numeric, p90_ms numeric, hist bigint[],
               chats bigint, chars bigint, failures bigint, memories bigint, first_builds bigint,
               source_tokens bigint, injected_tokens bigint, tokens_moved bigint)
language sql
stable
security invoker
set search_path = ''
as $$
  with m as (
    select a.* from public.activity_measure_daily a, public.growth_range(p_from, p_to) r
     where a.day between r.range_from and r.range_to
  ), per_ai as (
    select m.kind, m.ai, sum(m.runs) as runs, sum(m.ms) as ms, sum(m.chats) as chats, sum(m.chars) as chars,
           sum(m.failures) as failures, sum(m.memories) as memories, sum(m.first_builds) as first_builds,
           sum(m.source_tokens) as source_tokens, sum(m.injected_tokens) as injected_tokens, sum(m.tokens_moved) as tokens_moved
      from m group by m.kind, m.ai
    union all
    select m.kind, 'all', sum(m.runs), sum(m.ms), sum(m.chats), sum(m.chars), sum(m.failures), sum(m.memories),
           sum(m.first_builds), sum(m.source_tokens), sum(m.injected_tokens), sum(m.tokens_moved)
      from m group by m.kind
  ), h_ai as (
    select m.kind, m.ai, x.i, sum(x.v)::bigint as v
      from m, lateral unnest(m.hist) with ordinality as x(v, i) group by m.kind, m.ai, x.i
    union all
    select m.kind, 'all', x.i, sum(x.v)::bigint
      from m, lateral unnest(m.hist) with ordinality as x(v, i) group by m.kind, x.i
  ), h as (
    select h_ai.kind, h_ai.ai, array_agg(h_ai.v order by h_ai.i) as hist from h_ai group by h_ai.kind, h_ai.ai
  )
  select p.kind, p.ai, p.runs::bigint,
         (case when p.kind in ('extract_all', 'memory_build') then p.chats else p.runs end)::bigint,
         p.ms::bigint,
         case when p.kind in ('extract_all', 'memory_build') then case when p.chats > 0 then round(p.ms::numeric / p.chats, 2) end
              else case when p.runs > 0 then round(p.ms::numeric / p.runs, 2) end end,
         round(public.growth_hist_quantile(h.hist, 0.5), 2), round(public.growth_hist_quantile(h.hist, 0.9), 2),
         coalesce(h.hist, array_fill(0::bigint, array[12])),
         p.chats::bigint, p.chars::bigint, p.failures::bigint, p.memories::bigint, p.first_builds::bigint,
         p.source_tokens::bigint, p.injected_tokens::bigint, p.tokens_moved::bigint
    from per_ai p left join h on h.kind = p.kind and h.ai = p.ai
   order by p.kind, (p.ai = 'all') desc, p.runs desc, p.ai;
$$;

-- The admin referral list, newest first, a page at a time by id.
create or replace function public.admin_growth_referrals(p_status text, p_before bigint, p_limit integer)
returns table (id bigint, created_at timestamptz, status text, block_reason text, referrer_id uuid, referrer_username text,
               referred_id uuid, referred_username text, qualified_at timestamptz, rewarded_at timestamptz,
               voided_at timestamptz, void_note text)
language sql
stable
security invoker
set search_path = ''
as $$
  select r.id, r.created_at, r.status, r.block_reason, r.referrer_user_id, a.username, r.referred_user_id, b.username,
         r.qualified_at, r.rewarded_at, r.voided_at, r.void_note
    from public.growth_referrals r
    left join public.profiles a on a.id = r.referrer_user_id
    left join public.profiles b on b.id = r.referred_user_id
   where (p_status is null or r.status = p_status) and (p_before is null or r.id < p_before)
   order by r.id desc
   limit least(greatest(coalesce(p_limit, 50), 1), 200);
$$;

-- Every invite, newest first, with its status and who used it.
create or replace function public.admin_growth_invites()
returns table (id bigint, code text, name text, company text, lang text, plan_id text, grant_months integer, grant_until date,
               ceiling_micros bigint, expires_at timestamptz, max_uses integer, uses integer, opens integer,
               first_opened_at timestamptz, last_opened_at timestamptz, admin_note text, note text, created_at timestamptz,
               revoked_at timestamptz, status text, redemptions jsonb)
language sql
stable
security invoker
set search_path = ''
as $$
  select i.id, i.code, i.name, i.company, i.lang, i.plan_id, i.grant_months, i.grant_until, i.ceiling_micros, i.expires_at,
         i.max_uses, i.uses, i.opens, i.first_opened_at, i.last_opened_at, i.admin_note, i.note, i.created_at, i.revoked_at,
         case when i.revoked_at is not null then 'revoked'
              when i.uses >= i.max_uses then case when i.max_uses = 1 then 'redeemed' else 'used_up' end
              when i.expires_at <= now() then 'expired'
              when i.uses > 0 then 'redeemed'
              when i.opens > 0 then 'opened'
              else 'created' end,
         coalesce((select jsonb_agg(jsonb_build_object('userId', x.user_id, 'username', p.username, 'at', x.created_at, 'via', x.via)
                                    order by x.created_at desc)
                     from public.growth_invite_redemptions x left join public.profiles p on p.id = x.user_id
                    where x.invite_id = i.id), '[]'::jsonb)
    from public.growth_invites i
   order by i.created_at desc, i.id desc;
$$;


-- Each account's active days with the one before and after, for the leave
-- and come back rules: an account goes inactive on day a + 30 when it has an
-- active day a and none in (a, a + 30]; it comes back on an active day whose
-- previous active day is more than 30 days before it.
create or replace function public.growth_active_runs()
returns table (user_id uuid, day date, prev date, next date)
language sql
stable
set search_path = ''
as $$
  select a.user_id, a.day,
         lag(a.day) over (partition by a.user_id order by a.day),
         lead(a.day) over (partition by a.user_id order by a.day)
    from public.growth_active_days a;
$$;

-- The Retention page's tiles over the range. Account retention counts live
-- accounts that share usage statistics, the only ones with active days.
create or replace function public.admin_retention_summary(p_from date, p_to date)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  f       date;
  t       date;
  f_at    timestamptz;
  t_at    timestamptz;
  v_today date := (now() at time zone 'utc')::date;
  v_out   jsonb;
begin
  select r.range_from, r.range_to into f, t from public.growth_range(p_from, p_to) r;
  f_at := f::timestamp at time zone 'utc';
  t_at := (t + 1)::timestamp at time zone 'utc';

  with cohort as (
    select p.id, (p.created_at at time zone 'utc')::date as d0 from public.profiles p
     where p.status = 'active' and p.share_usage and p.created_at >= f_at and p.created_at < t_at
  ), dn as (
    select n.n,
           count(*) filter (where c.d0 + n.n < v_today)::bigint as eligible,
           count(*) filter (where c.d0 + n.n < v_today and exists (
             select 1 from public.growth_active_days a where a.user_id = c.id and a.day = c.d0 + n.n))::bigint as kept,
           count(*) filter (where c.d0 + n.n < v_today and exists (
             select 1 from public.growth_active_days a where a.user_id = c.id and a.day >= c.d0 + n.n))::bigint as kept_after
      from (values (1), (7), (30)) as n(n) left join cohort c on true
     group by n.n
  ), dj as (
    select coalesce(jsonb_object_agg('d' || dn.n, jsonb_build_object(
             'eligible', dn.eligible, 'kept', dn.kept, 'keptAfter', dn.kept_after,
             'rate', public.growth_share(dn.kept, dn.eligible), 'rateAfter', public.growth_share(dn.kept_after, dn.eligible))), '{}'::jsonb) as j
      from dn
  ), inst as (
    select i.* from public.growth_installs i
     where i.first_seen = 'install' and i.created_at >= f_at and i.created_at < t_at
  ), ik as (
    select n.n,
           count(*) filter (where i.created_at <= now() - make_interval(days => n.n))::bigint as eligible,
           count(*) filter (where i.created_at <= now() - make_interval(days => n.n)
                              and (i.uninstalled_at is null or i.uninstalled_at > i.created_at + make_interval(days => n.n)))::bigint as kept
      from (values (1), (7), (30)) as n(n) left join inst i on true
     group by n.n
  ), ij as (
    select coalesce(jsonb_object_agg('kept' || ik.n, jsonb_build_object('eligible', ik.eligible, 'kept', ik.kept,
             'rate', public.growth_share(ik.kept, ik.eligible))), '{}'::jsonb) as j
      from ik
  ), im as (
    select count(*)::bigint as made, count(*) filter (where i.user_id is not null)::bigint as with_account from inst i
  ), un as (
    select count(*) filter (where i.uninstalled_at >= f_at and i.uninstalled_at < t_at)::bigint as uninstalls,
           count(*) filter (where i.uninstalled_at >= f_at and i.uninstalled_at < t_at and i.uninstall_reason is not null)::bigint as with_reason,
           count(*) filter (where i.created_at < f_at and (i.uninstalled_at is null or i.uninstalled_at >= f_at))::bigint as alive
      from public.growth_installs i where i.first_seen <> 'goodbye'
  ), runs as (
    select * from public.growth_active_runs()
  ), mv as (
    select count(distinct r.user_id) filter (where (r.next is null or r.next > r.day + 30)
                                              and r.day + 30 between f and least(t, v_today - 1))::bigint as churned,
           count(distinct r.user_id) filter (where r.prev is not null and r.day - r.prev > 30 and r.day between f and t)::bigint as resurrected
      from runs r
  ), jd as (
    select (select count(*) from public.growth_signups s where s.created_at >= f_at and s.created_at < t_at)::bigint as joins,
           (select count(*) from public.security_events s where s.kind = 'account_deleted' and s.created_at >= f_at and s.created_at < t_at)::bigint as deleted
  ), fm as (
    select count(*)::bigint as accounts, count(p.first_build_at)::bigint as with_build,
           percentile_cont(0.5) within group (order by extract(epoch from (p.first_build_at - p.created_at)) / 3600)
             filter (where p.first_build_at is not null) as median_hours
      from public.profiles p where p.created_at >= f_at and p.created_at < t_at
  ), bk as (
    select count(*)::bigint as live, count(*) filter (where p.memory_sync)::bigint as sync_on,
           count(*) filter (where exists (select 1 from public.memory_files m where m.user_id = p.id))::bigint as with_file
      from public.profiles p where p.status = 'active'
  ), lt as (
    select count(*) filter (where l.last_day < v_today - 30)::bigint as gone,
           avg(l.last_day - (l.created_at at time zone 'utc')::date) filter (where l.last_day < v_today - 30) as mean_days
      from (select p.id, p.created_at, max(a.day) as last_day
              from public.profiles p join public.growth_active_days a on a.user_id = p.id group by p.id, p.created_at) l
  ), age as (
    select count(*)::bigint as live, avg(extract(epoch from (now() - p.created_at)) / 86400) as mean_age
      from public.profiles p where p.status = 'active'
  )
  select jsonb_build_object(
    'from', f, 'to', t,
    'accounts', dj.j,
    'installs', ij.j || jsonb_build_object('made', im.made, 'withAccount', im.with_account,
                                           'withAccountRate', public.growth_share(im.with_account, im.made)),
    'uninstalls', jsonb_build_object('count', un.uninstalls, 'withReason', un.with_reason, 'aliveAtStart', un.alive,
                                     'rate', public.growth_share(un.uninstalls, un.alive)),
    'joins', jd.joins, 'deleted', jd.deleted, 'churned', mv.churned, 'resurrected', mv.resurrected,
    'quickRatio', public.growth_share(jd.joins + mv.resurrected, mv.churned + jd.deleted),
    'firstMemory', jsonb_build_object('accounts', fm.accounts, 'withBuild', fm.with_build,
                                      'share', public.growth_share(fm.with_build, fm.accounts),
                                      'medianHours', round(fm.median_hours::numeric, 2)),
    'backup', jsonb_build_object('live', bk.live, 'syncOn', bk.sync_on, 'syncShare', public.growth_share(bk.sync_on, bk.live),
                                 'withFile', bk.with_file, 'fileShare', public.growth_share(bk.with_file, bk.live)),
    'lifetime', jsonb_build_object('goneInactive', lt.gone, 'meanDays', round(lt.mean_days, 2),
                                   'live', age.live, 'meanAgeDays', round(age.mean_age::numeric, 2))
  ) into v_out
  from dj, ij, im, un, mv, jd, fm, bk, lt, age;
  return v_out;
end;
$$;

-- Weekly sign up cohorts: live accounts that share usage statistics, by the
-- Monday of their sign up week, and how many have an active day in week N
-- (days 7N to 7N + 6 after the Monday). Weeks that have not started are
-- left out. Cohorts are the weeks whose Monday falls in the range, at most
-- the last 104; p_weeks is at most 26.
create or replace function public.admin_retention_cohorts(p_from date, p_to date, p_weeks integer)
returns table (cohort date, size bigint, week_n integer, active bigint)
language sql
stable
security invoker
set search_path = ''
as $$
  with r as (select * from public.growth_range(p_from, p_to)),
  today as (select (now() at time zone 'utc')::date as d),
  weeks as (
    select g::date as w from r, generate_series(date_trunc('week', r.range_from::timestamp)::date, r.range_to, interval '7 days') g
     where g::date >= r.range_from
     order by 1 desc limit 104
  ), members as (
    select date_trunc('week', p.created_at at time zone 'utc')::date as w, p.id
      from public.profiles p, r
     where p.status = 'active' and p.share_usage
       and p.created_at >= (select min(w) from weeks)::timestamp at time zone 'utc'
       and p.created_at < (r.range_to + 1)::timestamp at time zone 'utc'
  ), sizes as (
    select wk.w, count(m.id)::bigint as size from weeks wk left join members m on m.w = wk.w group by wk.w
  ), cells as (
    select s.w, s.size, n.n from sizes s, today,
           generate_series(0, least(greatest(coalesce(p_weeks, 12), 1), 26) - 1) as n(n)
     where s.w + 7 * n.n <= today.d
  )
  select c.w, c.size, c.n,
         (select count(distinct a.user_id) from members m join public.growth_active_days a on a.user_id = m.id
           where m.w = c.w and a.day between c.w + 7 * c.n and c.w + 7 * c.n + 6)::bigint
    from cells c
   order by c.w, c.n;
$$;

-- Joins against leaves per week (from Monday), each week held to the range.
-- Leaves are kept apart: deleted (account_deleted), uninstalled (the
-- account's last live linked install was removed that week) and went
-- inactive (no active day in the 30 days after its last). Net change counts
-- accounts (joins less deleted) and active people (joins and resurrected
-- less went inactive). retained_users are accounts made at least 28 days
-- before the week and active in it, and uses_per_retained their feature
-- uses in the week each. installs, uninstalls and installs_alive (made
-- before the week and not removed before it) give the uninstall rate; ids
-- first heard of on the goodbye page are left out of all three. One pass:
-- each source is read once over the range and grouped by its week.
create or replace function public.admin_retention_weekly(p_from date, p_to date)
returns table (week date, joins bigint, deleted bigint, uninstalled bigint, went_inactive bigint, resurrected bigint,
               net_accounts bigint, net_active bigint, retained_users bigint, uses_per_retained numeric,
               installs bigint, uninstalls bigint, installs_alive bigint)
language sql
stable
security invoker
set search_path = ''
as $$
  with r as (
    select g.range_from as f, g.range_to as t,
           g.range_from::timestamp at time zone 'utc' as f_at, (g.range_to + 1)::timestamp at time zone 'utc' as t_at,
           (now() at time zone 'utc')::date as today
      from public.growth_range(p_from, p_to) g
  ), weeks as (
    select g::date as w from r, generate_series(date_trunc('week', r.f::timestamp)::date, r.t, interval '7 days') g
  ), jn as (
    select date_trunc('week', s.created_at at time zone 'utc')::date as w, count(*)::bigint as n
      from public.growth_signups s, r where s.created_at >= r.f_at and s.created_at < r.t_at group by 1
  ), del as (
    select date_trunc('week', s.created_at at time zone 'utc')::date as w, count(*)::bigint as n
      from public.security_events s, r
     where s.kind = 'account_deleted' and s.created_at >= r.f_at and s.created_at < r.t_at group by 1
  ), lft as (
    select date_trunc('week', (i.uninstalled_at at time zone 'utc')::date::timestamp)::date as w, count(distinct i.user_id)::bigint as n
      from public.growth_installs i, r
     where i.user_id is not null and i.first_seen <> 'goodbye' and i.uninstalled_at >= r.f_at and i.uninstalled_at < r.t_at
       and not exists (select 1 from public.growth_installs j
                        where j.user_id = i.user_id and j.install_id <> i.install_id and j.created_at <= i.uninstalled_at
                          and (j.uninstalled_at is null or j.uninstalled_at > i.uninstalled_at))
     group by 1
  ), runs as (
    select x.* from public.growth_active_runs() x
  ), gone as (
    select date_trunc('week', (x.day + 30)::timestamp)::date as w, count(distinct x.user_id)::bigint as n
      from runs x, r
     where (x.next is null or x.next > x.day + 30) and x.day + 30 between r.f and least(r.t, r.today - 1)
     group by 1
  ), back as (
    select date_trunc('week', x.day::timestamp)::date as w, count(distinct x.user_id)::bigint as n
      from runs x, r
     where x.prev is not null and x.day - x.prev > 30 and x.day between r.f and r.t
     group by 1
  ), kept as (
    select date_trunc('week', a.day::timestamp)::date as w, a.user_id
      from public.growth_active_days a join public.profiles p on p.id = a.user_id, r
     where a.day between r.f and r.t
       and (p.created_at at time zone 'utc')::date <= date_trunc('week', a.day::timestamp)::date - 28
     group by 1, 2
  ), kept_n as (
    select k.w, count(*)::bigint as n from kept k group by k.w
  ), kept_uses as (
    select k.w, sum(u.uses)::bigint as n
      from public.activity_daily_user u, r, kept k
     where u.day between r.f and r.t and k.user_id = u.user_id and k.w = date_trunc('week', u.day::timestamp)::date
     group by k.w
  ), ins as (
    select date_trunc('week', i.created_at at time zone 'utc')::date as w, count(*)::bigint as n
      from public.growth_installs i, r
     where i.first_seen = 'install' and i.created_at >= r.f_at and i.created_at < r.t_at group by 1
  ), uni as (
    select date_trunc('week', i.uninstalled_at at time zone 'utc')::date as w, count(*)::bigint as n
      from public.growth_installs i, r
     where i.first_seen <> 'goodbye' and i.uninstalled_at >= r.f_at and i.uninstalled_at < r.t_at group by 1
  ), alive_start as (
    select count(*)::bigint as n from public.growth_installs i, r
     where i.first_seen <> 'goodbye' and i.created_at < r.f_at and (i.uninstalled_at is null or i.uninstalled_at >= r.f_at)
  ), flow as (
    -- An install counts from when it was made until it was removed (never before it was made).
    select e.w, sum(e.d)::bigint as n from (
      select date_trunc('week', i.created_at at time zone 'utc')::date as w, 1 as d
        from public.growth_installs i, r
       where i.first_seen <> 'goodbye' and i.created_at >= r.f_at and i.created_at < r.t_at
      union all
      select date_trunc('week', greatest(i.uninstalled_at, i.created_at) at time zone 'utc')::date, -1
        from public.growth_installs i, r
       where i.first_seen <> 'goodbye' and i.uninstalled_at is not null and greatest(i.uninstalled_at, i.created_at) >= r.f_at
         and greatest(i.uninstalled_at, i.created_at) < r.t_at and i.created_at < r.t_at
    ) e group by e.w
  ), per_week as (
    select wk.w, coalesce(jn.n, 0) as joins, coalesce(del.n, 0) as deleted, coalesce(lft.n, 0) as uninstalled,
           coalesce(gone.n, 0) as went_inactive, coalesce(back.n, 0) as resurrected,
           coalesce(kept_n.n, 0) as retained, coalesce(kept_uses.n, 0) as retained_uses,
           coalesce(ins.n, 0) as installs, coalesce(uni.n, 0) as uninstalls,
           (select a.n from alive_start a)
             + coalesce(sum(coalesce(flow.n, 0)) over (order by wk.w rows between unbounded preceding and 1 preceding), 0)::bigint as alive
      from weeks wk
      left join jn on jn.w = wk.w
      left join del on del.w = wk.w
      left join lft on lft.w = wk.w
      left join gone on gone.w = wk.w
      left join back on back.w = wk.w
      left join kept_n on kept_n.w = wk.w
      left join kept_uses on kept_uses.w = wk.w
      left join ins on ins.w = wk.w
      left join uni on uni.w = wk.w
      left join flow on flow.w = wk.w
  )
  select p.w, p.joins, p.deleted, p.uninstalled, p.went_inactive, p.resurrected,
         p.joins - p.deleted, p.joins + p.resurrected - p.went_inactive,
         p.retained, case when p.retained > 0 then round(p.retained_uses::numeric / p.retained, 2) end,
         p.installs, p.uninstalls, p.alive::bigint
    from per_week p
   order by p.w;
$$;

-- Removals in the range by the reason given, and how many left a note.
-- Like every install and removal count, it leaves out ids the site first
-- heard of on the goodbye page (first_seen 'goodbye'): anyone can open that
-- page with any id, so those rows are kept but never counted.
create or replace function public.admin_retention_reasons(p_from date, p_to date)
returns table (reason text, uninstalls bigint, with_note bigint)
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce(i.uninstall_reason, 'none'), count(*)::bigint, count(i.uninstall_note)::bigint
    from public.growth_installs i, public.growth_range(p_from, p_to) r
   where i.first_seen <> 'goodbye'
     and i.uninstalled_at >= r.range_from::timestamp at time zone 'utc' and i.uninstalled_at < (r.range_to + 1)::timestamp at time zone 'utc'
   group by 1
   order by 2 desc, 1;
$$;

-- The newest removal notes, for the admin to read. No install id, no account.
create or replace function public.admin_retention_notes(p_limit integer)
returns table (at timestamptz, reason text, note text)
language sql
stable
security invoker
set search_path = ''
as $$
  select i.reason_at, i.uninstall_reason, i.uninstall_note
    from public.growth_installs i
   where i.uninstall_note is not null
   order by i.reason_at desc nulls last
   limit least(greatest(coalesce(p_limit, 20), 1), 100);
$$;

-- What /account shows: the referral code and its figures, the credit, and the
-- live grant. earnedMicros is what referrals earned: rewards credited, less
-- the ones voided, with restores added back. creditMicros is the balance,
-- the whole ledger, admin adjustments included. A grant whose end passed reads as ended before the upkeep
-- lapses it.
create or replace function public.growth_account_view(p_user uuid)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select jsonb_build_object(
    'code', (select c.code from public.growth_referral_codes c where c.user_id = p_user),
    'invited', (select count(*) from public.growth_events e where e.user_id = p_user and e.kind = 'referral_opened'),
    'joined', (select count(*) from public.growth_referrals r where r.referrer_user_id = p_user
                and r.status in ('pending', 'qualified', 'rewarded', 'expired')),
    'qualified', (select count(*) from public.growth_referrals r where r.referrer_user_id = p_user and r.status in ('qualified', 'rewarded')),
    'creditMicros', (select coalesce(sum(l.amount_micros), 0) from public.growth_credit_ledger l where l.user_id = p_user),
    'earnedMicros', (select coalesce(sum(l.amount_micros), 0) from public.growth_credit_ledger l
                      where l.user_id = p_user and l.reason in ('referral_reward', 'referral_void', 'referral_restore')),
    'rewardsThisMonth', (select count(*) from public.growth_credit_ledger l
                          where l.user_id = p_user and l.reason = 'referral_reward'
                            and l.created_at >= date_trunc('month', now() at time zone 'utc') at time zone 'utc'),
    'planId', (select p.plan_id from public.profiles p where p.id = p_user),
    'planName', (select pl.name from public.profiles p join public.plans pl on pl.id = p.plan_id where p.id = p_user),
    'grant', (select jsonb_build_object('planId', g.plan_id, 'endsAt', g.ends_at, 'forever', g.ends_at is null, 'source', g.source)
                from public.growth_plan_grants g
               where g.user_id = p_user and g.ended_at is null and g.starts_at <= now() and (g.ends_at is null or g.ends_at > now())
               order by g.id desc limit 1)
  );
$$;


-- 11. Upkeep ----------------------------------------------------------------------------

-- One bounded turn: grants whose end passed lapse; pending referrals of
-- accounts over 30 days old expire (or pay, when they qualified in time and
-- a trigger missed it); growth events go after 25 months; removal notes
-- after 12; the measure day counters after 3 days; active days after 25
-- months; an install's record 25 months after it was removed. Answers the
-- counts.
create or replace function public.growth_upkeep_run()
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_lapsed  integer;
  v_expired integer := 0;
  v_events  integer;
  v_notes   integer;
  v_counts  integer;
  v_days    integer;
  v_installs integer;
  v_answer  text;
  r         record;
begin
  v_lapsed := public.growth_lapse_grants(1000);

  for r in
    select g.id, g.referred_user_id, g.referrer_user_id from public.growth_referrals g
      left join public.profiles p on p.id = g.referred_user_id
     where g.status = 'pending' and (p.id is null or p.created_at < now() - interval '30 days')
     order by g.id limit 1000
  loop
    v_answer := case when r.referred_user_id is null then 'waiting' else public.growth_try_qualify(r.referred_user_id) end;
    if v_answer in ('waiting', 'none') then
      update public.growth_referrals x set status = 'expired', expired_at = now(), updated_at = now()
       where x.id = r.id and x.status = 'pending';
      if found then
        perform public.growth_event('referral_expired', r.referrer_user_id, null, r.id, null, null);
        v_expired := v_expired + 1;
      end if;
    elsif v_answer = 'expired' then
      v_expired := v_expired + 1;
    end if;
  end loop;

  delete from public.growth_events e where e.ctid = any(array(
    select x.ctid from public.growth_events x where x.created_at < now() - interval '25 months' limit 5000));
  get diagnostics v_events = row_count;
  update public.growth_installs i set uninstall_note = null where i.ctid = any(array(
    select x.ctid from public.growth_installs x where x.uninstall_note is not null and x.reason_at < now() - interval '12 months' limit 5000));
  get diagnostics v_notes = row_count;
  delete from public.activity_measure_user_day u where u.day < (now() at time zone 'utc')::date - 3;
  get diagnostics v_counts = row_count;
  delete from public.growth_active_days a where a.ctid = any(array(
    select x.ctid from public.growth_active_days x where x.day < ((now() - interval '25 months') at time zone 'utc')::date limit 5000));
  get diagnostics v_days = row_count;
  delete from public.growth_installs i where i.ctid = any(array(
    select x.ctid from public.growth_installs x where x.uninstalled_at < now() - interval '25 months' limit 5000));
  get diagnostics v_installs = row_count;

  return jsonb_build_object('due', true, 'lapsed', v_lapsed, 'expired', v_expired, 'events', v_events,
                            'notes', v_notes, 'measureCounters', v_counts, 'activeDays', v_days, 'installs', v_installs);
end;
$$;

-- Runs the upkeep at most once an hour, whoever asks (the proxy, once an
-- hour per server instance). Two callers at once cannot both run it.
create or replace function public.growth_upkeep()
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
begin
  update public.growth_upkeep_state u set ran_at = now()
   where u.id and u.ran_at < now() - interval '1 hour';
  if not found then
    return jsonb_build_object('due', false);
  end if;
  return public.growth_upkeep_run();
end;
$$;

do $$
begin
  if exists (select 1 from pg_catalog.pg_extension where extname = 'pg_cron') then
    execute $cron$select cron.schedule('coere-growth-upkeep', '23 * * * *', 'select public.growth_upkeep_run()')$cron$;
  end if;
exception when others then
  raise notice 'growth upkeep not scheduled: %', sqlerrm;
end;
$$;


-- 12. Triggers --------------------------------------------------------------------------

drop trigger if exists growth_signup_row on public.profiles;
create trigger growth_signup_row after insert on public.profiles
  for each row execute function public.growth_signup_row();

drop trigger if exists growth_qualify_build on public.profiles;
create trigger growth_qualify_build after update of first_build_at on public.profiles
  for each row when (old.first_build_at is null and new.first_build_at is not null)
  execute function public.growth_qualify_on_build();

drop trigger if exists growth_qualify_device on public.devices;
create trigger growth_qualify_device after insert on public.devices
  for each row execute function public.growth_qualify_on_device();

-- The first run: the active day trigger, and the active days from before
-- it, under locks so an events batch that lands meanwhile is written by the
-- trigger or here. Every account made before this gets an
-- organic sign up row. A second run finds the upkeep row and skips it all.
do $$
begin
  if exists (select 1 from public.growth_upkeep_state) then
    return;
  end if;
  lock table public.activity_daily_user, public.profiles in share row exclusive mode;

  drop trigger if exists growth_active_day on public.activity_daily_user;
  create trigger growth_active_day after insert on public.activity_daily_user
    for each row execute function public.growth_note_active_day();

  insert into public.growth_active_days (user_id, day)
  select distinct u.user_id, u.day from public.activity_daily_user u where u.uses > 0
  on conflict do nothing;

  insert into public.growth_signups (user_id, created_at, source)
  select p.id, p.created_at, 'organic' from public.profiles p
  on conflict (user_id) do nothing;

  insert into public.growth_upkeep_state (id) values (true);
end;
$$;


-- 13. Grants ------------------------------------------------------------------------------

revoke all on function public.account_ceiling_micros(uuid) from public, anon, authenticated;
revoke all on function public.account_ceilings(uuid[]) from public, anon, authenticated;
revoke all on function public.spend_cap_refusal(uuid, bigint) from public, anon, authenticated;
revoke all on function public.growth_event(text, uuid, bigint, bigint, uuid, text) from public, anon, authenticated;
revoke all on function public.growth_install_ping(uuid, text, text, text) from public, anon, authenticated;
revoke all on function public.growth_install_state(uuid) from public, anon, authenticated;
revoke all on function public.growth_install_link(uuid, uuid) from public, anon, authenticated;
revoke all on function public.growth_install_uninstalled(uuid) from public, anon, authenticated;
revoke all on function public.growth_install_reason(uuid, text, text) from public, anon, authenticated;
revoke all on function public.growth_invite_state(timestamptz, integer, integer, timestamptz) from public, anon, authenticated;
revoke all on function public.growth_invite_open(text, boolean) from public, anon, authenticated;
revoke all on function public.growth_invite_status(text) from public, anon, authenticated;
revoke all on function public.growth_lapse_user(uuid) from public, anon, authenticated;
revoke all on function public.growth_redeem_invite(bigint, uuid, text) from public, anon, authenticated;
revoke all on function public.growth_end_grant(uuid, text) from public, anon, authenticated;
revoke all on function public.growth_lapse_grants(integer) from public, anon, authenticated;
revoke all on function public.growth_referral_code(uuid, text) from public, anon, authenticated;
revoke all on function public.growth_code_kind(text) from public, anon, authenticated;
revoke all on function public.growth_referral_open(text) from public, anon, authenticated;
revoke all on function public.growth_note_referral_copy(uuid) from public, anon, authenticated;
revoke all on function public.growth_on_sign_up(uuid, uuid, text, text, text, text, jsonb) from public, anon, authenticated;
revoke all on function public.growth_try_qualify(uuid) from public, anon, authenticated;
revoke all on function public.growth_admin_void_referral(bigint, text) from public, anon, authenticated;
revoke all on function public.growth_admin_restore_referral(bigint) from public, anon, authenticated;
revoke all on function public.growth_admin_give_invite(bigint, uuid) from public, anon, authenticated;
revoke all on function public.record_app_measures(uuid, jsonb, integer) from public, anon, authenticated;
revoke all on function public.growth_time_saved_seconds(numeric) from public, anon, authenticated;
revoke all on function public.growth_original_tokens(bigint, bigint, bigint, bigint, bigint) from public, anon, authenticated;
revoke all on function public.growth_hist_quantile(bigint[], numeric) from public, anon, authenticated;
revoke all on function public.growth_range(date, date) from public, anon, authenticated;
revoke all on function public.growth_users_total(date) from public, anon, authenticated;
revoke all on function public.growth_share(numeric, numeric) from public, anon, authenticated;
revoke all on function public.growth_active_levels(date, date) from public, anon, authenticated;
revoke all on function public.growth_original_by_day(date, date) from public, anon, authenticated;
revoke all on function public.growth_active_runs() from public, anon, authenticated;
revoke all on function public.admin_growth_summary(date, date) from public, anon, authenticated;
revoke all on function public.admin_growth_series(date, date, text) from public, anon, authenticated;
revoke all on function public.admin_growth_sources(date, date) from public, anon, authenticated;
revoke all on function public.admin_growth_funnel(date, date) from public, anon, authenticated;
revoke all on function public.admin_growth_timings(date, date) from public, anon, authenticated;
revoke all on function public.admin_growth_referrals(text, bigint, integer) from public, anon, authenticated;
revoke all on function public.admin_growth_invites() from public, anon, authenticated;
revoke all on function public.admin_retention_summary(date, date) from public, anon, authenticated;
revoke all on function public.admin_retention_cohorts(date, date, integer) from public, anon, authenticated;
revoke all on function public.admin_retention_weekly(date, date) from public, anon, authenticated;
revoke all on function public.admin_retention_reasons(date, date) from public, anon, authenticated;
revoke all on function public.admin_retention_notes(integer) from public, anon, authenticated;
revoke all on function public.growth_account_view(uuid) from public, anon, authenticated;
revoke all on function public.growth_upkeep_run() from public, anon, authenticated;
revoke all on function public.growth_upkeep() from public, anon, authenticated;

-- Trigger functions: for nobody.
revoke all on function public.growth_signup_row() from public, anon, authenticated, service_role;
revoke all on function public.growth_qualify_on_build() from public, anon, authenticated, service_role;
revoke all on function public.growth_qualify_on_device() from public, anon, authenticated, service_role;
revoke all on function public.growth_note_active_day() from public, anon, authenticated, service_role;

grant execute on function public.account_ceiling_micros(uuid) to service_role;
grant execute on function public.account_ceilings(uuid[]) to service_role;
grant execute on function public.spend_cap_refusal(uuid, bigint) to service_role;
grant execute on function public.growth_event(text, uuid, bigint, bigint, uuid, text) to service_role;
grant execute on function public.growth_install_ping(uuid, text, text, text) to service_role;
grant execute on function public.growth_install_state(uuid) to service_role;
grant execute on function public.growth_install_link(uuid, uuid) to service_role;
grant execute on function public.growth_install_uninstalled(uuid) to service_role;
grant execute on function public.growth_install_reason(uuid, text, text) to service_role;
grant execute on function public.growth_invite_state(timestamptz, integer, integer, timestamptz) to service_role;
grant execute on function public.growth_invite_open(text, boolean) to service_role;
grant execute on function public.growth_invite_status(text) to service_role;
grant execute on function public.growth_lapse_user(uuid) to service_role;
grant execute on function public.growth_redeem_invite(bigint, uuid, text) to service_role;
grant execute on function public.growth_end_grant(uuid, text) to service_role;
grant execute on function public.growth_lapse_grants(integer) to service_role;
grant execute on function public.growth_referral_code(uuid, text) to service_role;
grant execute on function public.growth_code_kind(text) to service_role;
grant execute on function public.growth_referral_open(text) to service_role;
grant execute on function public.growth_note_referral_copy(uuid) to service_role;
grant execute on function public.growth_on_sign_up(uuid, uuid, text, text, text, text, jsonb) to service_role;
grant execute on function public.growth_try_qualify(uuid) to service_role;
grant execute on function public.growth_admin_void_referral(bigint, text) to service_role;
grant execute on function public.growth_admin_restore_referral(bigint) to service_role;
grant execute on function public.growth_admin_give_invite(bigint, uuid) to service_role;
grant execute on function public.record_app_measures(uuid, jsonb, integer) to service_role;
grant execute on function public.growth_time_saved_seconds(numeric) to service_role;
grant execute on function public.growth_original_tokens(bigint, bigint, bigint, bigint, bigint) to service_role;
grant execute on function public.growth_hist_quantile(bigint[], numeric) to service_role;
grant execute on function public.growth_range(date, date) to service_role;
grant execute on function public.growth_users_total(date) to service_role;
grant execute on function public.growth_share(numeric, numeric) to service_role;
grant execute on function public.growth_active_levels(date, date) to service_role;
grant execute on function public.growth_original_by_day(date, date) to service_role;
grant execute on function public.growth_active_runs() to service_role;
grant execute on function public.admin_growth_summary(date, date) to service_role;
grant execute on function public.admin_growth_series(date, date, text) to service_role;
grant execute on function public.admin_growth_sources(date, date) to service_role;
grant execute on function public.admin_growth_funnel(date, date) to service_role;
grant execute on function public.admin_growth_timings(date, date) to service_role;
grant execute on function public.admin_growth_referrals(text, bigint, integer) to service_role;
grant execute on function public.admin_growth_invites() to service_role;
grant execute on function public.admin_retention_summary(date, date) to service_role;
grant execute on function public.admin_retention_cohorts(date, date, integer) to service_role;
grant execute on function public.admin_retention_weekly(date, date) to service_role;
grant execute on function public.admin_retention_reasons(date, date) to service_role;
grant execute on function public.admin_retention_notes(integer) to service_role;
grant execute on function public.growth_account_view(uuid) to service_role;
grant execute on function public.growth_upkeep_run() to service_role;
grant execute on function public.growth_upkeep() to service_role;

notify pgrst, 'reload schema';
