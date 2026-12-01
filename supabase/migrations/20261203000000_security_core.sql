-- Coere: the security core (docs/security.md).
--
-- Runs after 20261202000000_admin_peak_last_hour.sql.
--
-- What it adds:
--   1. rate_limits and rate_limit_hit: one shared fixed window counter for
--      every limit the site keeps, so a limit holds across server instances.
--   2. security_event_kinds: the list of security kinds as rows, so a later
--      migration adds a kind with one insert, and security_events gains the
--      raw address (kept 30 days), the route, a short reason and a hit count.
--   3. ip_blocks: manual and automatic blocks, read by src/proxy.ts.
--   4. security_lifts: an operator's lift of a device or address from the
--      sign up limits.
--   5. security_note: the one writer of a security event, which also applies
--      the automatic block rules.
--   6. Readers for the Security console.
--
-- Safe to run again: create if not exists, create or replace, drop before
-- add, and upserts for the kinds. Everything here is server only: Row Level
-- Security on with no policy, and only service_role may run the functions.
-- The site works before this runs: every caller falls back to what it did
-- before (src/lib/security/limit.ts, src/lib/security/events.ts).


-- 1. The shared limiter ---------------------------------------------------------

-- One row per bucket and key: how many hits the key has in the window that
-- started at window_start. The key is always a keyed hash made on the server
-- (src/lib/security/limit-core.ts), never an address, email or username.
create table if not exists public.rate_limits (
  bucket       text        not null,
  key          text        not null,
  window_start timestamptz not null default now(),
  hits         integer     not null default 0,

  primary key (bucket, key),
  constraint rate_limits_bucket_sane check (bucket ~ '^[a-z0-9_.:-]{1,64}$'),
  constraint rate_limits_key_hashed check (key ~ '^[0-9a-f]{16,128}$'),
  constraint rate_limits_hits_sane check (hits >= 0)
);

create index if not exists rate_limits_key_idx on public.rate_limits (key);

alter table public.rate_limits enable row level security;
revoke all on public.rate_limits from anon, authenticated;
grant select, insert, update, delete on public.rate_limits to service_role;

-- Counts p_cost hits for the key and answers {allowed, hits, retry_after}.
-- allowed is true while the window's hits, this one included, are at most
-- p_max. A refused hit still counts, so a caller that keeps knocking stays
-- shut out until the window ends. p_cost 0 only reads; a negative p_cost
-- gives hits back (never below 0), for a try that did nothing. The window is
-- 1 second to 7 days. Rows whose window ended more than 8 days ago are
-- cleared now and then. One statement per hit, so two calls at once cannot
-- both take the last place.
create or replace function public.rate_limit_hit(
  p_bucket text, p_key text, p_max integer, p_window_seconds integer, p_cost integer default 1
) returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_window interval := make_interval(secs => least(greatest(coalesce(p_window_seconds, 1), 1), 604800));
  v_cost   integer  := least(greatest(coalesce(p_cost, 1), -1000000), 1000000);
  v_max    integer  := greatest(coalesce(p_max, 0), 0);
  v_hits   integer;
  v_start  timestamptz;
begin
  if v_cost = 0 then
    select case when t.window_start <= now() - v_window then 0 else t.hits end, t.window_start
      into v_hits, v_start
      from public.rate_limits t where t.bucket = p_bucket and t.key = p_key;
  elsif v_cost < 0 then
    update public.rate_limits t set hits = greatest(t.hits + v_cost, 0)
     where t.bucket = p_bucket and t.key = p_key and t.window_start > now() - v_window
    returning t.hits, t.window_start into v_hits, v_start;
  else
    insert into public.rate_limits as t (bucket, key, window_start, hits)
    values (p_bucket, p_key, now(), v_cost)
    on conflict (bucket, key) do update
      set hits         = case when t.window_start <= now() - v_window then excluded.hits else t.hits + excluded.hits end,
          window_start = case when t.window_start <= now() - v_window then now() else t.window_start end
    returning t.hits, t.window_start into v_hits, v_start;
    if random() < 0.005 then
      delete from public.rate_limits r where r.window_start < now() - interval '8 days';
    end if;
  end if;
  v_hits := coalesce(v_hits, 0);
  return jsonb_build_object(
    'allowed', v_hits <= v_max,
    'hits', v_hits,
    'retry_after', case when v_hits <= v_max or v_start is null then 0
                        else greatest(ceil(extract(epoch from (v_start + v_window - now())))::integer, 1) end);
end;
$$;

-- Forgets every window of one key, in every bucket: an operator's lift.
create or replace function public.rate_limit_clear(p_key text)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_n integer;
begin
  delete from public.rate_limits r where r.key = p_key;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;


-- 2. Security events --------------------------------------------------------------

-- The kinds a security event may have. suspicious marks the kinds the
-- console adds up per address. A later migration adds its own kinds with an
-- insert like the one below, so two migrations never fight over one list.
create table if not exists public.security_event_kinds (
  kind       text    primary key,
  suspicious boolean not null default false,

  constraint security_event_kinds_sane check (kind ~ '^[a-z_]{1,40}$')
);

alter table public.security_event_kinds enable row level security;
revoke all on public.security_event_kinds from anon, authenticated;
grant select, insert, update, delete on public.security_event_kinds to service_role;

insert into public.security_event_kinds (kind, suspicious) values
  ('sign_in', false), ('sign_in_failed', true), ('code_sent', false), ('sign_up', false),
  ('password_set', false), ('username_set', false), ('sign_out', false),
  ('device_connected', false), ('device_revoked', false), ('token_rejected', true),
  ('rate_limited', true), ('usage_limited', false), ('connect_refused', true),
  ('memory_deleted', false), ('memory_backup_on', false), ('account_deleted', false),
  ('org_created', false), ('org_deleted', false), ('org_invite_sent', false), ('org_joined', false),
  ('org_left', false), ('org_member_removed', false),
  ('admin_sign_in', false), ('admin_sign_in_failed', true), ('admin_viewed_memory', false),
  ('admin_set_password', false), ('admin_set_username', false),
  -- New here.
  ('scanner_probe', true), ('suspicious_request', true), ('blocked_request', true),
  ('ip_blocked', false), ('ip_unblocked', false), ('limit_lifted', false)
on conflict (kind) do update set suspicious = excluded.suspicious;

-- The check on security_events.kind becomes a foreign key to the list. The
-- name stays, so a refusal still says security_events_kind_known.
do $$
begin
  if exists (select 1 from pg_catalog.pg_constraint c
              where c.conname = 'security_events_kind_known'
                and c.conrelid = 'public.security_events'::regclass and c.contype <> 'f') then
    alter table public.security_events drop constraint security_events_kind_known;
  end if;
  if not exists (select 1 from pg_catalog.pg_constraint c
                  where c.conname = 'security_events_kind_known'
                    and c.conrelid = 'public.security_events'::regclass) then
    alter table public.security_events
      add constraint security_events_kind_known foreign key (kind) references public.security_event_kinds (kind);
  end if;
end;
$$;

-- ip is the caller's address, set to null after 30 days
-- (security_forget_old_ips); ip_hash stays for the 25 months the row is kept.
-- route is the path asked for, reason a short plain line, hits how many
-- requests one row stands for (the proxy folds a burst into one row).
alter table public.security_events
  add column if not exists ip     inet,
  add column if not exists route  text,
  add column if not exists reason text,
  add column if not exists hits   integer not null default 1;

alter table public.security_events
  drop constraint if exists security_events_route_sane,
  add constraint security_events_route_sane check (route is null or char_length(route) <= 200),
  drop constraint if exists security_events_reason_sane,
  add constraint security_events_reason_sane check (reason is null or char_length(reason) <= 200),
  drop constraint if exists security_events_hits_sane,
  add constraint security_events_hits_sane check (hits between 1 and 1000000);

create index if not exists security_events_ip_idx on public.security_events (ip, created_at desc) where ip is not null;


-- 3. Blocked addresses ------------------------------------------------------------

-- A block covers one address (/32 or /128) or a range. A range wider than
-- /8 (IPv4) or /32 (IPv6) is refused, so one typo cannot shut out the world.
-- expires_at null means until lifted. Lifted and expired rows stay 30 days
-- for the console, then go (security_forget_old_ips).
create table if not exists public.ip_blocks (
  id         bigint      generated always as identity primary key,
  target     cidr        not null,
  source     text        not null default 'manual',
  reason     text        not null default '',
  created_at timestamptz not null default now(),
  expires_at timestamptz,
  lifted_at  timestamptz,

  constraint ip_blocks_source_known check (source in ('manual', 'auto')),
  constraint ip_blocks_reason_sane check (char_length(reason) <= 200),
  constraint ip_blocks_range_sane check ((family(target) = 4 and masklen(target) >= 8) or (family(target) = 6 and masklen(target) >= 32))
);

create index if not exists ip_blocks_live_idx on public.ip_blocks (created_at desc) where lifted_at is null;

alter table public.ip_blocks enable row level security;
revoke all on public.ip_blocks from anon, authenticated;
grant select, insert, update, delete on public.ip_blocks to service_role;

-- True while a live block covers the address.
create or replace function public.ip_is_blocked(p_ip inet)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (select 1 from public.ip_blocks b
                  where b.lifted_at is null and (b.expires_at is null or b.expires_at > now())
                    and p_ip <<= b.target);
$$;

-- Every live block, for the proxy's cache. At most 10000, newest first.
create or replace function public.active_ip_blocks()
returns table (target text, expires_at timestamptz)
language sql
stable
set search_path = ''
as $$
  select b.target::text, b.expires_at from public.ip_blocks b
   where b.lifted_at is null and (b.expires_at is null or b.expires_at > now())
   order by b.created_at desc
   limit 10000;
$$;

-- An operator's block of an address or range, for p_minutes or (null) until
-- lifted. A live block of the same target is updated rather than doubled.
-- Answers the block's id. A target that is not an address is refused with
-- 22023.
create or replace function public.security_block(p_target text, p_reason text, p_minutes integer)
returns bigint
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_target  cidr;
  v_expires timestamptz;
  v_id      bigint;
  v_reason  text := left(coalesce(btrim(p_reason), ''), 200);
begin
  begin
    v_target := btrim(p_target)::cidr;
  exception when others then
    raise exception 'not an address' using errcode = '22023';
  end;
  v_expires := case when p_minutes is null then null
                    else now() + make_interval(mins => least(greatest(p_minutes, 1), 525600)) end;
  select b.id into v_id from public.ip_blocks b
   where b.target = v_target and b.lifted_at is null and (b.expires_at is null or b.expires_at > now())
   order by b.id desc limit 1;
  if v_id is null then
    insert into public.ip_blocks (target, source, reason, expires_at)
    values (v_target, 'manual', v_reason, v_expires) returning id into v_id;
  else
    update public.ip_blocks b set source = 'manual', reason = v_reason, expires_at = v_expires where b.id = v_id;
  end if;
  insert into public.security_events (kind, ip, route, reason)
  values ('ip_blocked', case when masklen(v_target) in (32, 128) then host(v_target)::inet end, '/admin/security',
          left('Blocked by the operator' || case when v_reason <> '' then ': ' || v_reason else '' end, 200));
  return v_id;
end;
$$;

-- Lifts one block. True when it was live.
create or replace function public.security_unblock(p_id bigint)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_target cidr;
begin
  update public.ip_blocks b set lifted_at = now()
   where b.id = p_id and b.lifted_at is null
  returning b.target into v_target;
  if v_target is null then
    return false;
  end if;
  insert into public.security_events (kind, ip, route, reason)
  values ('ip_unblocked', case when masklen(v_target) in (32, 128) then host(v_target)::inet end, '/admin/security', 'Unblocked by the operator');
  return true;
end;
$$;


-- 4. Lifts -------------------------------------------------------------------------

-- An operator's lift of one device or address from the sign up limits (one
-- account per device, sign ups per address a day). key_hash is the same
-- keyed hash the limiter uses for that device or address; label is what the
-- operator typed for an address, or the start of a device id.
create table if not exists public.security_lifts (
  id         bigint      generated always as identity primary key,
  kind       text        not null,
  key_hash   text        not null,
  label      text        not null default '',
  reason     text        not null default '',
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz,

  constraint security_lifts_kind_known check (kind in ('ip', 'device')),
  constraint security_lifts_key_hashed check (key_hash ~ '^[0-9a-f]{16,128}$'),
  constraint security_lifts_label_sane check (char_length(label) <= 64),
  constraint security_lifts_reason_sane check (char_length(reason) <= 200)
);

create index if not exists security_lifts_key_idx on public.security_lifts (kind, key_hash) where revoked_at is null;

alter table public.security_lifts enable row level security;
revoke all on public.security_lifts from anon, authenticated;
grant select, insert, update, delete on public.security_lifts to service_role;

-- Lifts a device or address for p_hours (1 hour to 90 days), clears every
-- limiter window of its key, and for an address (p_ip) lifts a live block of
-- exactly that address. Answers the lift's id.
create or replace function public.security_lift(
  p_kind text, p_key_hash text, p_label text, p_reason text, p_hours integer, p_ip text default null
) returns bigint
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_id bigint;
  v_ip inet;
begin
  insert into public.security_lifts (kind, key_hash, label, reason, expires_at)
  values (p_kind, p_key_hash, left(coalesce(p_label, ''), 64), left(coalesce(btrim(p_reason), ''), 200),
          now() + make_interval(hours => least(greatest(coalesce(p_hours, 24), 1), 2160)))
  returning id into v_id;
  perform public.rate_limit_clear(p_key_hash);
  if p_ip is not null then
    begin
      v_ip := btrim(p_ip)::inet;
    exception when others then
      v_ip := null;
    end;
  end if;
  if v_ip is not null then
    update public.ip_blocks b set lifted_at = now()
     where b.lifted_at is null and b.target = v_ip::cidr;
  end if;
  insert into public.security_events (kind, ip, route, reason)
  values ('limit_lifted', v_ip, '/admin/security',
          left(case when p_kind = 'ip' then 'Address lifted' else 'Device lifted' end
               || case when coalesce(btrim(p_reason), '') <> '' then ': ' || btrim(p_reason) else '' end, 200));
  return v_id;
end;
$$;

-- True while a lift of this device or address is live.
create or replace function public.security_lifted(p_kind text, p_key_hash text)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (select 1 from public.security_lifts l
                  where l.kind = p_kind and l.key_hash = p_key_hash and l.revoked_at is null and l.expires_at > now());
$$;

-- Ends a lift early.
create or replace function public.security_end_lift(p_id bigint)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
begin
  update public.security_lifts l set revoked_at = now() where l.id = p_id and l.revoked_at is null;
  return found;
end;
$$;


-- 5. The writer and the automatic blocks ----------------------------------------------

-- Drops what the 30 day promise covers, at most p_limit rows of each: the
-- raw address of events older than 30 days (the keyed hash stays), blocks
-- lifted or expired more than 30 days ago, and lifts ended more than 30
-- days ago. Answers how many rows it changed.
create or replace function public.security_forget_old_ips(p_limit integer)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_limit  integer := least(greatest(coalesce(p_limit, 5000), 1), 50000);
  v_cutoff timestamptz := now() - interval '30 days';
  v_n      integer;
  v_total  integer := 0;
begin
  update public.security_events e set ip = null
   where e.ctid = any(array(select t.ctid from public.security_events t
                             where t.ip is not null and t.created_at < v_cutoff limit v_limit));
  get diagnostics v_n = row_count;
  v_total := v_total + v_n;
  delete from public.ip_blocks b
   where b.ctid = any(array(select t.ctid from public.ip_blocks t
                             where coalesce(t.lifted_at, t.expires_at) < v_cutoff limit v_limit));
  get diagnostics v_n = row_count;
  v_total := v_total + v_n;
  delete from public.security_lifts l
   where l.ctid = any(array(select t.ctid from public.security_lifts t
                             where coalesce(t.revoked_at, t.expires_at) < v_cutoff limit v_limit));
  get diagnostics v_n = row_count;
  return v_total + v_n;
end;
$$;

-- The automatic block rules: an address that goes past max_hits of one
-- kind inside window_seconds is blocked for an hour, or a day once it has
-- been blocked automatically twice in the last 7 days. Kept here, next to
-- the writer, so every server instance applies the same rule. The sign in
-- rules sit under the sign in limits (10 tries in 15 minutes an address):
-- an address that keeps failing at the limit for an hour, or fails the
-- admin form 9 times, is blocked.
create or replace function public.security_auto_rule(p_kind text)
returns table (max_hits integer, window_seconds integer)
language sql
immutable
set search_path = ''
as $$
  select r.max_hits, r.window_seconds from (values
    ('scanner_probe', 20, 600),
    ('suspicious_request', 20, 600),
    ('sign_in_failed', 20, 3600),
    ('admin_sign_in_failed', 8, 900),
    ('rate_limited', 60, 600),
    ('token_rejected', 120, 600),
    ('connect_refused', 60, 600)
  ) as r(kind, max_hits, window_seconds)
  where r.kind = p_kind;
$$;

-- Writes one security event and applies the automatic rules. p_ip is the
-- caller's address as text; one that does not parse, or a range, is stored
-- as null. p_weight is how many requests the row stands for (1 to 10000).
-- p_auto false skips the rules, for an address the owner never blocks
-- (SECURITY_ALLOW_IPS). Answers {"blocked": true} when this event started a
-- block.
create or replace function public.security_note(
  p_kind    text,
  p_ip      text    default null,
  p_ip_hash text    default null,
  p_user    uuid    default null,
  p_org     uuid    default null,
  p_route   text    default null,
  p_reason  text    default null,
  p_country text    default null,
  p_weight  integer default 1,
  p_auto    boolean default true
) returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_ip      inet;
  v_weight  integer := least(greatest(coalesce(p_weight, 1), 1), 10000);
  v_rule    record;
  v_hit     jsonb;
  v_recent  integer;
  v_minutes integer;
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

  insert into public.security_events (kind, user_id, org_id, ip_hash, ip, route, reason, country, hits)
  values (p_kind, p_user, p_org, p_ip_hash, v_ip, left(p_route, 200), left(p_reason, 200), left(p_country, 8), v_weight);

  if random() < 0.02 then
    perform public.security_forget_old_ips(5000);
  end if;

  if not coalesce(p_auto, true) or v_ip is null then
    return jsonb_build_object('blocked', false);
  end if;
  select * into v_rule from public.security_auto_rule(p_kind);
  if not found then
    return jsonb_build_object('blocked', false);
  end if;
  v_hit := public.rate_limit_hit('auto.' || p_kind, md5('auto:' || host(v_ip)), v_rule.max_hits, v_rule.window_seconds, v_weight);
  if (v_hit ->> 'allowed')::boolean or public.ip_is_blocked(v_ip) then
    return jsonb_build_object('blocked', false);
  end if;

  select count(*) into v_recent from public.ip_blocks b
   where b.source = 'auto' and b.target = v_ip::cidr and b.created_at > now() - interval '7 days';
  v_minutes := case when v_recent >= 2 then 1440 else 60 end;
  insert into public.ip_blocks (target, source, reason, expires_at)
  values (v_ip::cidr, 'auto', left('Automatic: ' || replace(p_kind, '_', ' '), 200), now() + make_interval(mins => v_minutes));
  insert into public.security_events (kind, ip_hash, ip, route, reason)
  values ('ip_blocked', p_ip_hash, v_ip, left(p_route, 200),
          left('Blocked for ' || case when v_minutes = 60 then 'an hour' else 'a day' end || ' after too many ' || replace(p_kind, '_', ' ') || ' events', 200));
  return jsonb_build_object('blocked', true);
end;
$$;


-- 6. Readers for the Security console ----------------------------------------------

-- Each address seen since p_since: its hits, its suspicious hits, hits by
-- kind, how many accounts it touched, when it was last seen, its country,
-- and whether a live block covers it. Most suspicious first. Only rows that
-- still hold the address (30 days).
create or replace function public.admin_security_ips(p_since timestamptz, p_limit integer)
returns table (ip text, hits bigint, suspicious bigint, kinds jsonb, accounts integer, last_at timestamptz, country text, blocked boolean)
language sql
stable
set search_path = ''
as $$
  with e as (
    select s.ip, s.kind, s.hits, s.user_id, s.created_at, s.country
      from public.security_events s
     where s.ip is not null and s.created_at >= p_since
  ),
  per_kind as (
    select e.ip, e.kind, sum(e.hits)::bigint as n from e group by e.ip, e.kind
  ),
  per_ip as (
    select e.ip, count(distinct e.user_id)::integer as accounts, max(e.created_at) as last_at, max(e.country) as country
      from e group by e.ip
  )
  select host(p.ip), sum(k.n)::bigint, coalesce(sum(k.n) filter (where sk.suspicious), 0)::bigint,
         jsonb_object_agg(k.kind, k.n), p.accounts, p.last_at, p.country, public.ip_is_blocked(p.ip)
    from per_ip p
    join per_kind k on k.ip = p.ip
    left join public.security_event_kinds sk on sk.kind = k.kind
   group by p.ip, p.accounts, p.last_at, p.country
   order by 3 desc, 2 desc, p.last_at desc
   limit least(greatest(coalesce(p_limit, 50), 1), 500);
$$;


-- Grants ----------------------------------------------------------------------------

revoke all on function public.rate_limit_hit(text, text, integer, integer, integer) from public, anon, authenticated;
revoke all on function public.rate_limit_clear(text) from public, anon, authenticated;
revoke all on function public.ip_is_blocked(inet) from public, anon, authenticated;
revoke all on function public.active_ip_blocks() from public, anon, authenticated;
revoke all on function public.security_block(text, text, integer) from public, anon, authenticated;
revoke all on function public.security_unblock(bigint) from public, anon, authenticated;
revoke all on function public.security_lift(text, text, text, text, integer, text) from public, anon, authenticated;
revoke all on function public.security_lifted(text, text) from public, anon, authenticated;
revoke all on function public.security_end_lift(bigint) from public, anon, authenticated;
revoke all on function public.security_forget_old_ips(integer) from public, anon, authenticated;
revoke all on function public.security_auto_rule(text) from public, anon, authenticated;
revoke all on function public.security_note(text, text, text, uuid, uuid, text, text, text, integer, boolean) from public, anon, authenticated;
revoke all on function public.admin_security_ips(timestamptz, integer) from public, anon, authenticated;

grant execute on function public.rate_limit_hit(text, text, integer, integer, integer) to service_role;
grant execute on function public.rate_limit_clear(text) to service_role;
grant execute on function public.ip_is_blocked(inet) to service_role;
grant execute on function public.active_ip_blocks() to service_role;
grant execute on function public.security_block(text, text, integer) to service_role;
grant execute on function public.security_unblock(bigint) to service_role;
grant execute on function public.security_lift(text, text, text, text, integer, text) to service_role;
grant execute on function public.security_lifted(text, text) to service_role;
grant execute on function public.security_end_lift(bigint) to service_role;
grant execute on function public.security_forget_old_ips(integer) to service_role;
grant execute on function public.security_auto_rule(text) to service_role;
grant execute on function public.security_note(text, text, text, uuid, uuid, text, text, text, integer, boolean) to service_role;
grant execute on function public.admin_security_ips(timestamptz, integer) to service_role;
