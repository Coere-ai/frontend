-- Coere: accounts per browser (docs/accounts.md 3.2, docs/security.md 10).
--
-- Before this file a browser that made one account could never make
-- another, even after that account was deleted, and a Security page lift
-- let it make one more but left the mark in place. Now:
--
--   D1. site_settings sign_up.device_accounts {"max": 3}: how many live
--       accounts one browser may have made. Read by device_sign_up_limit().
--   D2. device_sign_up_accounts: which account each browser made. A row
--       goes when its account is deleted (on delete cascade from
--       auth.users), and device_sign_ups.accounts follows it: the count of
--       those rows, and the device row goes at 0. Every way of deleting an
--       account (admin page, terminal, assistant, the person) ends in
--       auth.users, so all of them free the place.
--   D3. device_sign_up_taken() and device_sign_up_claim() count against
--       the limit.
--   D4. security_lift() of a device also deletes its device_sign_ups row,
--       so the browser starts again from zero.
--
-- Runs after 20261215000000_google_avatar.sql (file 19), so it is file 20.
-- Paste into the Supabase SQL editor and run. Safe to run again: create if
-- not exists, create or replace, inserts that keep what is there.
-- Existing rows: each device's last account is recorded in D2, a device
-- whose accounts are all gone loses its row, and the counts are made right.
-- Every function runs for service_role only.


-- D1. The limit ---------------------------------------------------------------------

insert into public.site_settings (key, value) values
  ('sign_up.device_accounts', '{"max": 3}')
on conflict (key) do nothing;

-- How many live accounts one browser may have made: the setting, 3 when it
-- is missing or not a whole number, kept within 1 to 1000.
create or replace function public.device_sign_up_limit()
returns integer
language sql
stable
set search_path = ''
as $$
  select least(greatest(coalesce(
    (select case when jsonb_typeof(s.value -> 'max') = 'number' then floor((s.value ->> 'max')::numeric)::integer end
       from public.site_settings s where s.key = 'sign_up.device_accounts'),
    3), 1), 1000);
$$;


-- D2. Which account each browser made -----------------------------------------------

create table if not exists public.device_sign_up_accounts (
  user_id     uuid        primary key references auth.users (id) on delete cascade,
  device_key  text        not null references public.device_sign_ups (device_key) on delete cascade,
  created_at  timestamptz not null default now()
);

create index if not exists device_sign_up_accounts_device_idx on public.device_sign_up_accounts (device_key);

alter table public.device_sign_up_accounts enable row level security;
revoke all on public.device_sign_up_accounts from anon, authenticated;
grant select, insert, update, delete on public.device_sign_up_accounts to service_role;

-- When an account goes, its device counts what is left, and its row goes
-- at 0. Security definer: the cascade from auth.users runs it as the auth
-- service, which cannot write these tables itself.
create or replace function public.device_sign_up_account_gone()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_left integer;
begin
  select count(*)::integer into v_left from public.device_sign_up_accounts a where a.device_key = old.device_key;
  if v_left = 0 then
    delete from public.device_sign_ups d where d.device_key = old.device_key;
  else
    update public.device_sign_ups d set accounts = least(v_left, 1000000)
     where d.device_key = old.device_key and d.accounts <> v_left;
  end if;
  return null;
end;
$$;

revoke all on function public.device_sign_up_account_gone() from public, anon, authenticated;

drop trigger if exists device_sign_up_account_gone on public.device_sign_up_accounts;
create trigger device_sign_up_account_gone
  after delete on public.device_sign_up_accounts
  for each row execute function public.device_sign_up_account_gone();

-- Existing rows: the account each device row names, then rows with none.
insert into public.device_sign_up_accounts (user_id, device_key, created_at)
select d.user_id, d.device_key, d.created_at
  from public.device_sign_ups d
 where d.user_id is not null
on conflict (user_id) do nothing;

delete from public.device_sign_ups d
 where not exists (select 1 from public.device_sign_up_accounts a where a.device_key = d.device_key);

update public.device_sign_ups d set accounts = c.n
  from (select a.device_key, count(*)::integer as n from public.device_sign_up_accounts a group by a.device_key) c
 where c.device_key = d.device_key and d.accounts <> c.n;


-- D3. Taken and claim ---------------------------------------------------------------

-- True when this device already has as many live accounts as the limit.
create or replace function public.device_sign_up_taken(p_device_key text)
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce((select d.accounts from public.device_sign_ups d where d.device_key = p_device_key), 0)
         >= public.device_sign_up_limit();
$$;

-- Records that the device made this account. Refused (false) when the
-- device is at the limit, unless p_lifted: an operator's lift lets it make
-- more. Two sign ups at once from one device wait on each other.
create or replace function public.device_sign_up_claim(p_device_key text, p_user uuid, p_lifted boolean)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_n integer;
begin
  perform pg_advisory_xact_lock(hashtext('device_sign_up:' || p_device_key));
  select count(*)::integer into v_n from public.device_sign_up_accounts a where a.device_key = p_device_key;
  if v_n >= public.device_sign_up_limit() and not coalesce(p_lifted, false) then
    return false;
  end if;
  insert into public.device_sign_ups (device_key, user_id, accounts) values (p_device_key, p_user, least(v_n + 1, 1000000))
  on conflict (device_key) do update set user_id = excluded.user_id, accounts = excluded.accounts;
  insert into public.device_sign_up_accounts (user_id, device_key) values (p_user, p_device_key)
  on conflict (user_id) do nothing;
  return true;
end;
$$;


-- D4. A device lift starts it again from zero ---------------------------------------

create or replace function public.security_lift(
  p_kind text, p_key_hash text, p_label text, p_reason text, p_hours integer, p_ip text default null
) returns bigint
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_id   bigint;
  v_ip   inet;
  v_unit cidr;
begin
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
    v_unit := public.security_auto_unit(v_ip);
  end if;
  insert into public.security_lifts (kind, key_hash, label, reason, expires_at, auto_key)
  values (p_kind, p_key_hash, left(coalesce(p_label, ''), 64), left(coalesce(btrim(p_reason), ''), 200),
          now() + make_interval(hours => least(greatest(coalesce(p_hours, 24), 1), 2160)),
          case when v_unit is not null then public.security_auto_key(v_unit) end)
  returning id into v_id;
  perform public.rate_limit_clear(p_key_hash);
  if p_kind = 'device' then
    delete from public.device_sign_ups d where d.device_key = p_key_hash;
  end if;
  if v_ip is not null then
    update public.ip_blocks b set lifted_at = now()
     where b.lifted_at is null and (b.target = v_ip::cidr or b.target = v_unit);
    perform public.security_clear_auto(v_ip);
  end if;
  insert into public.security_events (kind, ip, route, reason)
  values ('limit_lifted', v_ip, '/admin/security',
          left(case when p_kind = 'ip' then 'Address lifted' else 'Device lifted' end
               || case when coalesce(btrim(p_reason), '') <> '' then ': ' || btrim(p_reason) else '' end, 200));
  return v_id;
end;
$$;


-- Who may run them -------------------------------------------------------------------

revoke all on function public.device_sign_up_limit() from public, anon, authenticated;
revoke all on function public.device_sign_up_taken(text) from public, anon, authenticated;
revoke all on function public.device_sign_up_claim(text, uuid, boolean) from public, anon, authenticated;
revoke all on function public.security_lift(text, text, text, text, integer, text) from public, anon, authenticated;
grant execute on function public.device_sign_up_limit() to service_role;
grant execute on function public.device_sign_up_taken(text) to service_role;
grant execute on function public.device_sign_up_claim(text, uuid, boolean) to service_role;
grant execute on function public.security_lift(text, text, text, text, integer, text) to service_role;
