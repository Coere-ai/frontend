-- Coere: the dev round. One file for every part of this round that needs
-- the database, each in its own marked section below.
--
-- Runs after 20261211000000_admin_round.sql (file 15 of the set), so it is
-- file 16. Paste into the Supabase SQL editor and run. Safe to run again:
-- create if not exists, add column if not exists, create or replace, drop
-- before add, and inserts that keep what is there. It changes no existing
-- row and replaces no existing function.
-- The site works before this runs: every caller treats a missing table or
-- function (42P01, PGRST202, PGRST205, 42883) or column (42703) as "not
-- yet" and says so.
--
-- Sections:
--
--   E. Browser errors (docs/admin.md, Dev; docs/security.md 17):
--      E1. dev_error_groups: one row for each kind of error, by its
--          fingerprint, with open or resolved and when it came back.
--      E2. dev_error_events: each error, rejection or warning a browser
--          reported, scrubbed, kept 30 days.
--      E3. Record a batch, resolve and reopen, the Dev page's reader, and
--          the upkeep that deletes what is older than 30 days.
--
--   V. Developer accounts (docs/admin.md 15; docs/accounts.md 8.3):
--      V1. profiles.developer: whether the extension shows this account
--          its developer views (AI cost, the speed benchmark, token and
--          time figures, Restart onboarding). Off for every account. Only
--          the server writes it, from the admin panel; a person can neither
--          read nor change it with their own session.
--      V2. The security kind the admin's change writes.
--      Section E does not depend on it, nor V on E.
--
--   M. Reset memory (docs/admin.md 5.2; docs/accounts.md 6.11, 8.3, 8.6
--      and 8.12): the admin's reset of one account's memory, so its first
--      build can start over. Its own section; E and V do not depend on it.
--      M1. profiles.memory_reset_at and profiles.memory_reset_applied_at.
--      M2. The security kind admin_reset_memory.
--      M3. reset_account_memory(): deletes the server's memory rows of one
--          account and its keyed call answers, gives it the free first
--          build again and stamps the reset, in one transaction.
--      M4. memory_reset_applied(): the extension says it applied a reset.
--
-- Every new table has Row Level Security on and no policy: only the
-- server's secret key reads or writes them. Every function runs for
-- service_role only.


-- ===========================================================================
-- E. Browser errors
-- ===========================================================================

-- The site and Coere's own extension pages report uncaught errors, promise
-- rejections and console warnings to POST /api/dev-errors. The route has
-- already scrubbed each one (no query or hash in a URL, no email, no long
-- number, nothing shaped like a key, short message and stack), counted the
-- address in the shared limiter and dropped bots. This section stores what
-- is left and groups it by fingerprint: the normalized message and the top
-- frame, hashed by the server.


-- E1. Groups -------------------------------------------------------------------------

create table if not exists public.dev_error_groups (
  fingerprint  text        primary key,
  kind         text        not null,
  -- The newest message of the group, scrubbed and short.
  message      text        not null,
  -- The top frame the fingerprint was made from, without line and column.
  top_frame    text,
  status       text        not null default 'open',
  first_seen   timestamptz not null default now(),
  last_seen    timestamptz not null default now(),
  resolved_at  timestamptz,
  -- When an event arrived after the group was resolved. Cleared by resolve and reopen.
  came_back_at timestamptz,

  constraint dev_error_groups_fingerprint_sane check (fingerprint ~ '^[0-9a-f]{16}$'),
  constraint dev_error_groups_kind_known check (kind in ('error', 'rejection', 'warning')),
  constraint dev_error_groups_status_known check (status in ('open', 'resolved')),
  constraint dev_error_groups_message_short check (char_length(message) between 1 and 300),
  constraint dev_error_groups_frame_short check (top_frame is null or char_length(top_frame) <= 200)
);

create index if not exists dev_error_groups_last_seen_idx on public.dev_error_groups (last_seen desc);


-- E2. Events -------------------------------------------------------------------------

create table if not exists public.dev_error_events (
  id           bigint      generated always as identity primary key,
  fingerprint  text        not null references public.dev_error_groups (fingerprint) on delete cascade,
  at           timestamptz not null default now(),
  kind         text        not null,
  message      text        not null,
  stack        text,
  -- 'site' with the page's path, or 'extension' with the extension page's name.
  source       text        not null,
  page         text        not null,
  browser      text,
  os           text,
  app_version  text,
  -- The signed in account, or null for a visitor who is not signed in.
  user_id      uuid        references auth.users (id) on delete set null,
  -- How many times the browser saw it before sending, and any the flood guard folded in.
  repeats      integer     not null default 1,

  constraint dev_error_events_kind_known check (kind in ('error', 'rejection', 'warning')),
  constraint dev_error_events_source_known check (source in ('site', 'extension')),
  constraint dev_error_events_message_short check (char_length(message) between 1 and 300),
  constraint dev_error_events_stack_short check (stack is null or char_length(stack) <= 1500),
  constraint dev_error_events_page_short check (char_length(page) between 1 and 120),
  constraint dev_error_events_labels_short check (char_length(coalesce(browser, '')) <= 40 and char_length(coalesce(os, '')) <= 40 and char_length(coalesce(app_version, '')) <= 40),
  constraint dev_error_events_repeats_sane check (repeats between 1 and 1000000)
);

create index if not exists dev_error_events_group_idx on public.dev_error_events (fingerprint, at desc);
create index if not exists dev_error_events_at_idx on public.dev_error_events (at);
create index if not exists dev_error_events_user_idx on public.dev_error_events (user_id) where user_id is not null;

alter table public.dev_error_groups enable row level security;
alter table public.dev_error_events enable row level security;

revoke all on public.dev_error_groups, public.dev_error_events from anon, authenticated;
grant select, insert, update, delete on public.dev_error_groups, public.dev_error_events to service_role;


-- E3. Functions ----------------------------------------------------------------------

-- Stores one batch from the route, at most 50 rows. Each row carries the
-- fingerprint, kind, message, top frame, stack, source, page, browser, os,
-- app version, account and repeats, already checked by the route. A group
-- that was resolved opens again and is marked as come back. A group past
-- 200 events in the last hour stops growing its event list: the newest
-- event's repeats take the rest, so a loop in one browser cannot fill the
-- table. An account that no longer exists is stored as anonymous. Answers
-- how many rows it took.
create or replace function public.dev_error_record(p_rows jsonb)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  r        jsonb;
  v_n      integer := 0;
  v_now    timestamptz := now();
  v_fp     text;
  v_user   uuid;
  v_rep    integer;
  v_recent integer;
begin
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then
    return 0;
  end if;
  for r in select e.value from jsonb_array_elements(p_rows) e limit 50 loop
    v_fp := r->>'fingerprint';
    v_rep := greatest(1, least(1000, coalesce((r->>'repeats')::integer, 1)));
    v_user := null;
    if nullif(r->>'user_id', '') is not null then
      select p.id into v_user from public.profiles p where p.id = (r->>'user_id')::uuid;
    end if;

    insert into public.dev_error_groups as g (fingerprint, kind, message, top_frame, first_seen, last_seen)
    values (v_fp, r->>'kind', r->>'message', nullif(r->>'top_frame', ''), v_now, v_now)
    on conflict (fingerprint) do update set
      message      = excluded.message,
      last_seen    = excluded.last_seen,
      status       = 'open',
      resolved_at  = case when g.status = 'resolved' then null else g.resolved_at end,
      came_back_at = case when g.status = 'resolved' then excluded.last_seen else g.came_back_at end;

    select count(*)::integer into v_recent
      from public.dev_error_events e
     where e.fingerprint = v_fp and e.at > v_now - interval '1 hour';

    if v_recent >= 200 then
      update public.dev_error_events e set repeats = least(1000000, e.repeats + v_rep)
       where e.id = (select x.id from public.dev_error_events x where x.fingerprint = v_fp order by x.at desc, x.id desc limit 1);
    else
      insert into public.dev_error_events (fingerprint, at, kind, message, stack, source, page, browser, os, app_version, user_id, repeats)
      values (v_fp, v_now, r->>'kind', r->>'message', nullif(r->>'stack', ''), r->>'source', r->>'page',
              nullif(r->>'browser', ''), nullif(r->>'os', ''), nullif(r->>'app_version', ''), v_user, v_rep);
    end if;
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;

-- Resolves or reopens a group from the Dev page. Either clears "came back".
-- Answers false when there is no such group.
create or replace function public.dev_error_set_status(p_fingerprint text, p_status text)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if p_status not in ('open', 'resolved') then
    raise exception 'unknown status' using errcode = '22023';
  end if;
  update public.dev_error_groups g
     set status = p_status,
         resolved_at = case when p_status = 'resolved' then now() else null end,
         came_back_at = null
   where g.fingerprint = p_fingerprint;
  return found;
end;
$$;

-- The Dev page in one read: today's errors and warnings (since midnight
-- UTC), today's events from signed in accounts and from anonymous
-- visitors, how many groups are open and resolved, the newest groups with
-- what their details show, and the newest events for the list of every
-- event. Counts add up repeats.
create or replace function public.admin_dev_errors(p_groups integer default 200, p_events integer default 500)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  with today as (
    select e.kind, e.user_id, e.repeats
      from public.dev_error_events e
     where e.at >= date_trunc('day', now() at time zone 'utc') at time zone 'utc'
  ),
  shown as (
    select g.* from public.dev_error_groups g
     order by g.last_seen desc
     limit greatest(1, least(coalesce(p_groups, 200), 500))
  )
  select jsonb_build_object(
    'today', jsonb_build_object(
      'errors',    coalesce((select sum(t.repeats) from today t where t.kind <> 'warning'), 0),
      'warnings',  coalesce((select sum(t.repeats) from today t where t.kind = 'warning'), 0),
      'signed_in', coalesce((select sum(t.repeats) from today t where t.user_id is not null), 0),
      'anonymous', coalesce((select sum(t.repeats) from today t where t.user_id is null), 0)
    ),
    'open_groups',     (select count(*) from public.dev_error_groups g where g.status = 'open'),
    'resolved_groups', (select count(*) from public.dev_error_groups g where g.status = 'resolved'),
    'groups', coalesce((
      select jsonb_agg(jsonb_build_object(
        'fingerprint', s.fingerprint, 'kind', s.kind, 'message', s.message, 'top_frame', s.top_frame,
        'status', s.status, 'first_seen', s.first_seen, 'last_seen', s.last_seen,
        'resolved_at', s.resolved_at, 'came_back_at', s.came_back_at,
        'count', coalesce((select sum(e.repeats) from public.dev_error_events e where e.fingerprint = s.fingerprint), 0),
        'users', (select count(distinct e.user_id) from public.dev_error_events e where e.fingerprint = s.fingerprint),
        'anonymous', coalesce((select sum(e.repeats) from public.dev_error_events e where e.fingerprint = s.fingerprint and e.user_id is null), 0),
        'stack', (select e.stack from public.dev_error_events e where e.fingerprint = s.fingerprint and e.stack is not null order by e.at desc limit 1),
        'sources', coalesce((select jsonb_agg(jsonb_build_object('source', x.source, 'page', x.page, 'n', x.n) order by x.n desc, x.page)
                               from (select e.source, e.page, sum(e.repeats) as n from public.dev_error_events e
                                      where e.fingerprint = s.fingerprint group by e.source, e.page order by n desc limit 10) x), '[]'::jsonb),
        'browsers', coalesce((select jsonb_agg(jsonb_build_object('browser', x.browser, 'os', x.os, 'n', x.n) order by x.n desc)
                                from (select e.browser, e.os, sum(e.repeats) as n from public.dev_error_events e
                                       where e.fingerprint = s.fingerprint group by e.browser, e.os order by n desc limit 10) x), '[]'::jsonb),
        'versions', coalesce((select jsonb_agg(jsonb_build_object('version', x.app_version, 'n', x.n) order by x.n desc)
                                from (select e.app_version, sum(e.repeats) as n from public.dev_error_events e
                                       where e.fingerprint = s.fingerprint group by e.app_version order by n desc limit 10) x), '[]'::jsonb),
        'accounts', coalesce((select jsonb_agg(jsonb_build_object('id', x.user_id, 'username', x.username, 'n', x.n) order by x.n desc)
                                from (select e.user_id, p.username, sum(e.repeats) as n from public.dev_error_events e
                                       left join public.profiles p on p.id = e.user_id
                                      where e.fingerprint = s.fingerprint and e.user_id is not null
                                      group by e.user_id, p.username order by n desc limit 20) x), '[]'::jsonb),
        'recent', coalesce((select jsonb_agg(jsonb_build_object('at', x.at, 'source', x.source, 'page', x.page, 'browser', x.browser, 'os', x.os,
                                                               'app_version', x.app_version, 'user_id', x.user_id, 'username', x.username, 'repeats', x.repeats) order by x.at desc, x.id desc)
                              from (select e.id, e.at, e.source, e.page, e.browser, e.os, e.app_version, e.user_id, p.username, e.repeats
                                      from public.dev_error_events e left join public.profiles p on p.id = e.user_id
                                     where e.fingerprint = s.fingerprint order by e.at desc, e.id desc limit 10) x), '[]'::jsonb)
      ) order by s.last_seen desc, s.fingerprint)
      from shown s), '[]'::jsonb),
    'events', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', x.id, 'fingerprint', x.fingerprint, 'at', x.at, 'kind', x.kind, 'message', x.message, 'stack', x.stack,
        'source', x.source, 'page', x.page, 'browser', x.browser, 'os', x.os, 'app_version', x.app_version,
        'user_id', x.user_id, 'username', x.username, 'repeats', x.repeats, 'status', x.status
      ) order by x.at desc, x.id desc)
      from (select e.*, p.username, g.status from public.dev_error_events e
              join public.dev_error_groups g on g.fingerprint = e.fingerprint
              left join public.profiles p on p.id = e.user_id
             order by e.at desc, e.id desc
             limit greatest(1, least(coalesce(p_events, 500), 2000))) x), '[]'::jsonb)
  );
$$;

-- Deletes events older than 30 days, then the groups with no event left
-- and nothing seen for 30 days, a few thousand rows a run. The proxy's
-- hourly turn on each server instance calls it (src/lib/security/proxy-db.ts).
-- Answers how many rows went.
create or replace function public.dev_errors_upkeep()
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_events integer;
  v_groups integer;
begin
  delete from public.dev_error_events e where e.id = any(array(
    select x.id from public.dev_error_events x where x.at < now() - interval '30 days' order by x.at limit 5000));
  get diagnostics v_events = row_count;
  delete from public.dev_error_groups g where g.fingerprint = any(array(
    select x.fingerprint from public.dev_error_groups x
     where x.last_seen < now() - interval '30 days'
       and not exists (select 1 from public.dev_error_events e where e.fingerprint = x.fingerprint)
     limit 5000));
  get diagnostics v_groups = row_count;
  return v_events + v_groups;
end;
$$;


-- E. Who may run what ---------------------------------------------------------------

revoke all on function public.dev_error_record(jsonb) from public, anon, authenticated;
revoke all on function public.dev_error_set_status(text, text) from public, anon, authenticated;
revoke all on function public.admin_dev_errors(integer, integer) from public, anon, authenticated;
revoke all on function public.dev_errors_upkeep() from public, anon, authenticated;

grant execute on function public.dev_error_record(jsonb) to service_role;
grant execute on function public.dev_error_set_status(text, text) to service_role;
grant execute on function public.admin_dev_errors(integer, integer) to service_role;
grant execute on function public.dev_errors_upkeep() to service_role;

-- ===========================================================================
-- END of section E
-- ===========================================================================


-- ===========================================================================
-- V. Developer accounts
-- ===========================================================================

-- V1. The flag. GET /api/v1/account answers it as `developer`, and the
-- extension shows its developer views only while it is true. No grant to
-- authenticated: the column grants on profiles name the columns a person
-- may read and the one they may change (display_name), so this one stays
-- with the server's secret key.
alter table public.profiles add column if not exists developer boolean not null default false;

-- V2. The admin's switch on a user's page and the terminal's `dev on` and
-- `dev off` write one row each, naming the account, with the reason
-- "on" or "off".
insert into public.security_event_kinds (kind, suspicious) values
  ('admin_set_developer', false)
on conflict (kind) do update set suspicious = excluded.suspicious;

-- ===========================================================================
-- END of section V
-- ===========================================================================


notify pgrst, 'reload schema';


-- ===========================================================================
-- M. Reset memory
-- ===========================================================================


-- M1. The reset stamp and when the extension applied it ---------------------

-- memory_reset_at: when an admin last reset this account's memory. Null
-- when never. GET /api/v1/account answers it as memoryResetAt, and the
-- extension wipes its own memory when it sees a newer one than it applied.
-- memory_reset_applied_at: when the extension said it applied that reset.
-- Null while the reset waits for the extension. Neither is readable by a
-- signed in session: the profiles grants name their columns one by one.
alter table public.profiles add column if not exists memory_reset_at timestamptz;
alter table public.profiles add column if not exists memory_reset_applied_at timestamptz;


-- M2. The security kind ---------------------------------------------------------

insert into public.security_event_kinds (kind, suspicious) values
  ('admin_reset_memory', false)
on conflict (kind) do update set suspicious = excluded.suspicious;


-- M3. The reset ---------------------------------------------------------------

-- Resets one account's memory on the server. The account row is locked, so
-- two resets at once take turns. Answers:
--   'ok'         done;
--   'not_found'  no such account;
--   'too_soon'   the last reset was under a minute ago (a double click).
-- It deletes the memory_files row (the backup's record; the site removes
-- the Storage files and the organization part after it) and the account's
-- call_replay rows (sealed answers under a key the wiped extension no
-- longer holds). It gives the free first build again as reset_first_build
-- does, and stamps memory_reset_at with no applied time. Spend, usage,
-- holds and batches stay: they are money already spent or held. The
-- account, its plan, devices and settings stay too.
create or replace function public.reset_account_memory(p_user uuid)
returns text
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_last timestamptz;
begin
  select p.memory_reset_at into v_last from public.profiles p where p.id = p_user for update;
  if not found then
    return 'not_found';
  end if;
  if v_last is not null and v_last > now() - interval '1 minute' then
    return 'too_soon';
  end if;
  delete from public.memory_files where user_id = p_user;
  delete from public.call_replay where user_id = p_user;
  perform public.reset_first_build(p_user);
  update public.profiles
     set memory_reset_at = now(),
         memory_reset_applied_at = null,
         updated_at = now()
   where id = p_user;
  perform public.set_memory_totals(p_user);
  return 'ok';
end;
$$;

revoke all on function public.reset_account_memory(uuid) from public, anon, authenticated;
grant execute on function public.reset_account_memory(uuid) to service_role;


-- M4. The extension applied it ---------------------------------------------

-- The extension sends the stamp it applied. It is recorded only when it is
-- the account's newest reset, compared to the millisecond since the site
-- answers the stamp as a JavaScript ISO time, so an old one never marks a
-- newer reset applied. True when recorded, or recorded already.
create or replace function public.memory_reset_applied(p_user uuid, p_at timestamptz)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
begin
  update public.profiles p
     set memory_reset_applied_at = coalesce(p.memory_reset_applied_at, now())
   where p.id = p_user
     and p.memory_reset_at is not null
     and date_trunc('milliseconds', p.memory_reset_at) = date_trunc('milliseconds', p_at);
  return found;
end;
$$;

revoke all on function public.memory_reset_applied(uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.memory_reset_applied(uuid, timestamptz) to service_role;

-- PostgREST reads the new columns and functions at once.
notify pgrst, 'reload schema';
