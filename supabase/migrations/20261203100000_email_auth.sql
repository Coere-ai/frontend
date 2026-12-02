-- Coere: email codes, one account per device, trusted devices and the email
-- log (docs/accounts.md 3, docs/security.md 10).
--
-- Runs after 20261203000000_security_core.sql.
--
-- What it adds:
--   1. An index on profiles.email, so sign in by email is one lookup.
--   2. auth_codes: the 6 digit codes sent by email for sign up, sign in on a
--      new device, password reset and adding an email to an older account.
--      Only a keyed hash of each code is stored, never the code.
--   3. device_sign_ups: which devices already made an account.
--   4. trusted_devices: the devices an account signed in on with a right
--      code, trusted while used in the last 30 days.
--   5. email_log: every email Coere sends, with its delivery status, for the
--      admin Email page.
--   6. The security kinds these steps log.
--   7. email_auth_upkeep, which keeps the promises on how long each is kept.
--
-- Safe to run again: create if not exists, create or replace, drop before
-- add, and upserts for the kinds. Everything here is server only: Row Level
-- Security on with no policy, and only service_role may run the functions.
-- The site works before this runs: sign up and sign in then say email is
-- not set up, and nothing else changes (src/lib/auth/password-check.ts, device.ts).


-- 1. Sign in by email ---------------------------------------------------------------

create index if not exists profiles_email_idx on public.profiles (email);


-- 2. Email codes ---------------------------------------------------------------------

-- One row per code sent. id is made on the server before the insert, since
-- the code's hash is keyed over it (src/lib/auth/code.ts): the same code in
-- two rows has two hashes. email_key is a keyed hash of the address, the
-- same key the shared limiter uses, so neither the address nor the code is
-- in this table. A code lasts at most an hour (the site uses 10 minutes),
-- allows 5 tries, and is used once.
create table if not exists public.auth_codes (
  id          uuid        primary key,
  purpose     text        not null,
  email_key   text        not null,
  user_id     uuid        references auth.users (id) on delete cascade,
  code_hash   text        not null,
  tries       integer     not null default 0,
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null,
  used_at     timestamptz,

  constraint auth_codes_purpose_known check (purpose in ('sign_up', 'sign_in', 'reset', 'add_email')),
  constraint auth_codes_email_key_hashed check (email_key ~ '^[0-9a-f]{16,128}$'),
  constraint auth_codes_hash_hashed check (code_hash ~ '^[0-9a-f]{64}$'),
  constraint auth_codes_tries_sane check (tries between 0 and 100),
  constraint auth_codes_short_lived check (expires_at <= created_at + interval '1 hour')
);

create index if not exists auth_codes_email_idx on public.auth_codes (purpose, email_key, created_at desc);
create index if not exists auth_codes_created_idx on public.auth_codes (created_at);

alter table public.auth_codes enable row level security;
revoke all on public.auth_codes from anon, authenticated;
grant select, insert, update, delete on public.auth_codes to service_role;

-- Stores a new code. Refuses with {ok: false, wait} while a code for the same
-- purpose and address is less than 60 seconds old, so a new code can be sent
-- once a minute at most. The advisory lock keeps two sends at once from both
-- passing the minute check. It does not end the older codes: that waits for
-- auth_code_supersede, after the new code's email went out, so a send that
-- fails leaves the code already in the inbox working.
create or replace function public.auth_code_start(
  p_id uuid, p_purpose text, p_email_key text, p_user uuid, p_code_hash text, p_minutes integer
) returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_last timestamptz;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('auth_code:' || coalesce(p_purpose, '') || ':' || coalesce(p_email_key, '')));
  select max(c.created_at) into v_last from public.auth_codes c
   where c.purpose = p_purpose and c.email_key = p_email_key;
  if v_last is not null and v_last > now() - interval '60 seconds' then
    return jsonb_build_object('ok', false,
      'wait', greatest(ceil(extract(epoch from (v_last + interval '60 seconds' - now())))::integer, 1));
  end if;
  insert into public.auth_codes (id, purpose, email_key, user_id, code_hash, expires_at)
  values (p_id, p_purpose, p_email_key, p_user, p_code_hash,
          now() + make_interval(mins => least(greatest(coalesce(p_minutes, 10), 1), 60)));
  if random() < 0.02 then
    perform public.email_auth_upkeep();
  end if;
  return jsonb_build_object('ok', true, 'wait', 0);
end;
$$;

-- After a new code's email went out: ends every older unused code for the
-- same purpose and address, so only the newest works. Answers how many it
-- ended.
create or replace function public.auth_code_supersede(p_id uuid)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_row public.auth_codes%rowtype;
  v_count integer;
begin
  select * into v_row from public.auth_codes c where c.id = p_id;
  if not found then
    return 0;
  end if;
  update public.auth_codes c set used_at = now()
   where c.purpose = v_row.purpose and c.email_key = v_row.email_key and c.id <> v_row.id
     and c.used_at is null and c.created_at <= v_row.created_at;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- Counts one try at a code and hands back its hash for the server to compare
-- in constant time (the comparison is in src/lib/auth/code.ts, not here, so
-- it never depends on how Postgres compares text). The try is counted before
-- the answer, in one statement, so two tries at once both count. Answers
-- {state: 'ok', code_hash, user_id} for a live code of this purpose, and
-- otherwise state 'missing', 'used', 'expired' or 'spent' (5 tries made).
create or replace function public.auth_code_take(p_id uuid, p_purpose text)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_row public.auth_codes%rowtype;
begin
  update public.auth_codes c set tries = c.tries + 1
   where c.id = p_id and c.purpose = p_purpose and c.used_at is null and c.expires_at > now() and c.tries < 5
  returning * into v_row;
  if found then
    return jsonb_build_object('state', 'ok', 'code_hash', v_row.code_hash, 'user_id', v_row.user_id);
  end if;
  select * into v_row from public.auth_codes c where c.id = p_id and c.purpose = p_purpose;
  if not found then
    return jsonb_build_object('state', 'missing');
  elsif v_row.used_at is not null then
    return jsonb_build_object('state', 'used');
  elsif v_row.expires_at <= now() then
    return jsonb_build_object('state', 'expired');
  end if;
  return jsonb_build_object('state', 'spent');
end;
$$;

-- Marks a code used after the server found it right. True only for the
-- first caller, so one code makes one account or one sign in.
create or replace function public.auth_code_use(p_id uuid)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
begin
  update public.auth_codes c set used_at = now()
   where c.id = p_id and c.used_at is null and c.expires_at > now();
  return found;
end;
$$;


-- 3. One account per device ---------------------------------------------------------

-- device_key is the shared limiter's keyed hash of the device cookie's id
-- (limitKey("device:<id>")), the same key an operator's lift names, so
-- security_lifted() answers for it. A deleted account keeps its device
-- marked: deleting and making again is still one account per device.
create table if not exists public.device_sign_ups (
  device_key  text        primary key,
  user_id     uuid        references auth.users (id) on delete set null,
  created_at  timestamptz not null default now(),
  accounts    integer     not null default 1,

  constraint device_sign_ups_key_hashed check (device_key ~ '^[0-9a-f]{16,128}$'),
  constraint device_sign_ups_accounts_sane check (accounts between 1 and 1000000)
);

alter table public.device_sign_ups enable row level security;
revoke all on public.device_sign_ups from anon, authenticated;
grant select, insert, update, delete on public.device_sign_ups to service_role;

-- True when this device already made an account.
create or replace function public.device_sign_up_taken(p_device_key text)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (select 1 from public.device_sign_ups d where d.device_key = p_device_key);
$$;

-- Marks the device as having made this account. A device that already made
-- one is refused (false), unless p_lifted: an operator's lift lets it make
-- another, and the count goes up. Two sign ups at once from one device: the
-- primary key lets one through.
create or replace function public.device_sign_up_claim(p_device_key text, p_user uuid, p_lifted boolean)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
begin
  insert into public.device_sign_ups (device_key, user_id) values (p_device_key, p_user)
  on conflict (device_key) do nothing;
  if found then
    return true;
  end if;
  if coalesce(p_lifted, false) then
    update public.device_sign_ups d set user_id = p_user, accounts = least(d.accounts + 1, 1000000)
     where d.device_key = p_device_key;
    return true;
  end if;
  return false;
end;
$$;


-- 4. Trusted devices ---------------------------------------------------------------

-- A device an account signed in on with a right code. It stays trusted while
-- the account signs in on it at least once every 30 days; past that the
-- next sign in there asks for a code again. A password reset forgets every
-- trusted device of the account.
create table if not exists public.trusted_devices (
  user_id      uuid        not null references auth.users (id) on delete cascade,
  device_key   text        not null,
  trusted_at   timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),

  primary key (user_id, device_key),
  constraint trusted_devices_key_hashed check (device_key ~ '^[0-9a-f]{16,128}$')
);

create index if not exists trusted_devices_seen_idx on public.trusted_devices (last_seen_at);

alter table public.trusted_devices enable row level security;
revoke all on public.trusted_devices from anon, authenticated;
grant select, insert, update, delete on public.trusted_devices to service_role;

create or replace function public.device_trusted(p_user uuid, p_device_key text)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (select 1 from public.trusted_devices t
                  where t.user_id = p_user and t.device_key = p_device_key
                    and t.last_seen_at > now() - interval '30 days');
$$;

-- Trusts the device for this account, or keeps it trusted: after a right
-- code, and after each sign in on a device still trusted.
create or replace function public.device_trust(p_user uuid, p_device_key text)
returns void
language sql
set search_path = ''
as $$
  insert into public.trusted_devices as t (user_id, device_key) values (p_user, p_device_key)
  on conflict (user_id, device_key) do update
    set last_seen_at = now(),
        trusted_at = case when t.last_seen_at <= now() - interval '30 days' then now() else t.trusted_at end;
$$;

-- Forgets every trusted device of the account. Answers how many.
create or replace function public.device_trust_clear(p_user uuid)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_n integer;
begin
  delete from public.trusted_devices t where t.user_id = p_user;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;


-- 5. The email log -------------------------------------------------------------------

-- One row per email sent. The address is kept 90 days for the admin Email
-- page (which address bounced), then the row goes. Never the code or the
-- body. status moves forward only (email_log_status), since Resend's events
-- can arrive out of order.
create table if not exists public.email_log (
  id          bigint      generated always as identity primary key,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  kind        text        not null,
  to_address  text        not null,
  user_id     uuid        references auth.users (id) on delete set null,
  status      text        not null default 'queued',
  provider_id text,
  error       text,

  constraint email_log_kind_known check (kind in ('sign_up_code', 'sign_in_code', 'reset_code', 'add_email_code', 'already_registered', 'admin_check')),
  constraint email_log_status_known check (status in ('queued', 'sent', 'delayed', 'delivered', 'bounced', 'complained', 'failed')),
  constraint email_log_address_sane check (char_length(to_address) between 3 and 254),
  constraint email_log_provider_sane check (provider_id is null or provider_id ~ '^[A-Za-z0-9_-]{1,100}$'),
  constraint email_log_error_sane check (error is null or char_length(error) <= 200)
);

create unique index if not exists email_log_provider_idx on public.email_log (provider_id) where provider_id is not null;
create index if not exists email_log_created_idx on public.email_log (created_at desc);

alter table public.email_log enable row level security;
revoke all on public.email_log from anon, authenticated;
grant select, insert, update, delete on public.email_log to service_role;

-- The order a message's status moves in. A later event never moves it back:
-- a late "delayed" after "delivered" is ignored.
create or replace function public.email_status_rank(p_status text)
returns integer
language sql
immutable
set search_path = ''
as $$
  select case p_status
    when 'queued' then 0 when 'sent' then 1 when 'delayed' then 2 when 'delivered' then 3
    when 'bounced' then 4 when 'complained' then 4 when 'failed' then 4 else -1 end;
$$;

-- Sets a message's status from a Resend event, found by Resend's id. Answers
-- the row's kind and user, or nothing when no row has that id or the status
-- would move back.
create or replace function public.email_log_status(p_provider_id text, p_status text, p_error text)
returns table (kind text, user_id uuid, to_address text)
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if public.email_status_rank(p_status) < 0 then
    return;
  end if;
  return query
  update public.email_log e
     set status = p_status, updated_at = now(), error = coalesce(left(p_error, 200), e.error)
   where e.provider_id = p_provider_id
     and public.email_status_rank(p_status) > public.email_status_rank(e.status)
  returning e.kind, e.user_id, e.to_address;
end;
$$;

-- The admin Email page's counts: messages per day, kind and status since p_since.
create or replace function public.admin_email_counts(p_since timestamptz)
returns table (day date, kind text, status text, messages integer)
language sql
stable
set search_path = ''
as $$
  select (e.created_at at time zone 'utc')::date, e.kind, e.status, count(*)::integer
    from public.email_log e
   where e.created_at >= greatest(p_since, now() - interval '90 days')
   group by 1, 2, 3
   order by 1, 2, 3;
$$;


-- 6. Security kinds ----------------------------------------------------------------

insert into public.security_event_kinds (kind, suspicious) values
  ('code_failed', true), ('sign_up_refused', true), ('password_reset', false),
  ('email_set', false), ('device_trusted', false), ('email_bounced', false), ('email_failed', false)
on conflict (kind) do update set suspicious = excluded.suspicious;


-- 7. Upkeep --------------------------------------------------------------------------

-- Deletes codes a day after they were made, devices not used in 30 days, and
-- email log rows older than 90 days. Run now and then by auth_code_start,
-- and every hour by pg_cron where it is installed. Answers how many rows went.
create or replace function public.email_auth_upkeep()
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_n integer;
  v_total integer := 0;
begin
  delete from public.auth_codes c where c.created_at < now() - interval '1 day';
  get diagnostics v_n = row_count;
  v_total := v_total + v_n;
  delete from public.trusted_devices t where t.last_seen_at < now() - interval '30 days';
  get diagnostics v_n = row_count;
  v_total := v_total + v_n;
  delete from public.email_log e where e.created_at < now() - interval '90 days';
  get diagnostics v_n = row_count;
  return v_total + v_n;
end;
$$;

do $$
begin
  if exists (select 1 from pg_catalog.pg_extension where extname = 'pg_cron') then
    execute $cron$select cron.schedule('coere-email-auth-upkeep', '23 * * * *', 'select public.email_auth_upkeep()')$cron$;
  end if;
exception when others then
  raise notice 'email upkeep not scheduled: %', sqlerrm;
end;
$$;


-- Who may run what ------------------------------------------------------------------

revoke all on function public.auth_code_start(uuid, text, text, uuid, text, integer) from public, anon, authenticated;
revoke all on function public.auth_code_take(uuid, text) from public, anon, authenticated;
revoke all on function public.auth_code_use(uuid) from public, anon, authenticated;
revoke all on function public.auth_code_supersede(uuid) from public, anon, authenticated;
revoke all on function public.device_sign_up_taken(text) from public, anon, authenticated;
revoke all on function public.device_sign_up_claim(text, uuid, boolean) from public, anon, authenticated;
revoke all on function public.device_trusted(uuid, text) from public, anon, authenticated;
revoke all on function public.device_trust(uuid, text) from public, anon, authenticated;
revoke all on function public.device_trust_clear(uuid) from public, anon, authenticated;
revoke all on function public.email_status_rank(text) from public, anon, authenticated;
revoke all on function public.email_log_status(text, text, text) from public, anon, authenticated;
revoke all on function public.admin_email_counts(timestamptz) from public, anon, authenticated;
revoke all on function public.email_auth_upkeep() from public, anon, authenticated;

grant execute on function public.auth_code_start(uuid, text, text, uuid, text, integer) to service_role;
grant execute on function public.auth_code_take(uuid, text) to service_role;
grant execute on function public.auth_code_use(uuid) to service_role;
grant execute on function public.auth_code_supersede(uuid) to service_role;
grant execute on function public.device_sign_up_taken(text) to service_role;
grant execute on function public.device_sign_up_claim(text, uuid, boolean) to service_role;
grant execute on function public.device_trusted(uuid, text) to service_role;
grant execute on function public.device_trust(uuid, text) to service_role;
grant execute on function public.device_trust_clear(uuid) to service_role;
grant execute on function public.email_status_rank(text) to service_role;
grant execute on function public.email_log_status(text, text, text) to service_role;
grant execute on function public.admin_email_counts(timestamptz) to service_role;
grant execute on function public.email_auth_upkeep() to service_role;
