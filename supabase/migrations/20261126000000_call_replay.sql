-- Coere: keyed message calls are seen through and their sealed answers kept
-- 24 hours, so a build that Chrome closing, sleep or a dropped network cut
-- off is never charged twice for one answer (docs/accounts.md 8.4).
--
-- Runs after 20261125000000_proxy_settle.sql. Paste into the Supabase SQL
-- editor and run, before the site that calls it deploys. It only adds: one
-- table and three functions. Nothing that exists changes. A site that runs
-- before this has run gets an error from call_replay_begin and sends the
-- call on as an unkeyed one, exactly as today. Safe to run again: a second
-- run changes nothing. `npm run db:check` runs every migration twice and
-- tests what this builds (scripts/db/checks-replay.mjs).
--
-- What a row holds: the account, the device, the call key (an HMAC the
-- device made; it names no job or chat), the SHA-256 of the request body,
-- whether the call is still running, and once it answered, the answer sealed
-- with AES-256-GCM under a key only the device holds. coere.ai never stores
-- that key, so it cannot read a stored answer. Rows run out after 24 hours,
-- a device keeps at most 256, and they go with the device or the account.


create table if not exists public.call_replay (
  user_id     uuid        not null references public.profiles (id) on delete cascade,
  device_id   uuid        not null references public.devices (id) on delete cascade,
  call_key    text        not null check (char_length(call_key) = 43),
  body_sha256 text        not null check (char_length(body_sha256) = 64),
  state       text        not null check (state in ('running', 'done')),
  sealed      bytea,
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null,
  primary key (device_id, call_key)
);

create index if not exists call_replay_device_idx on public.call_replay (device_id, created_at);
create index if not exists call_replay_expires_idx on public.call_replay (expires_at);

alter table public.call_replay enable row level security;
revoke all on public.call_replay from anon, authenticated;
grant select, insert, update, delete on public.call_replay to service_role;


-- The first step of a keyed call. Deletes this device's expired rows and a
-- few of any other device's, then claims the key with a running row
-- (`new`), or answers what the key holds:
-- `running`, `done` with the sealed answer, or `mismatch` when the key is
-- known with another body or another account. A running row older than
-- the route's 300 s belongs to a call that was killed, and is claimed anew.
-- A new row past the device's 256th pushes out its oldest.
create or replace function public.call_replay_begin(p_user uuid, p_device uuid, p_key text, p_body text)
returns table (state text, sealed bytea)
language plpgsql
security invoker
set search_path = ''
as $$
declare
  r record;
begin
  delete from public.call_replay c where c.device_id = p_device and c.expires_at < now();
  -- And up to 64 expired rows of any other device, so the rows of a device that never calls again
  -- (revoked, uninstalled, done building) go too, a few at a time and never in one long delete.
  delete from public.call_replay c
  where (c.device_id, c.call_key) in (
    select o.device_id, o.call_key from public.call_replay o
    where o.expires_at < now()
    order by o.expires_at
    limit 64
    for update skip locked
  );

  insert into public.call_replay (user_id, device_id, call_key, body_sha256, state, created_at, expires_at)
  values (p_user, p_device, p_key, p_body, 'running', clock_timestamp(), now() + interval '24 hours')
  on conflict (device_id, call_key) do nothing;
  if found then
    delete from public.call_replay c
    where c.device_id = p_device
      and c.call_key in (
        select o.call_key from public.call_replay o
        where o.device_id = p_device
        order by o.created_at desc, o.call_key desc
        offset 256
      );
    return query select 'new'::text, null::bytea;
    return;
  end if;

  select c.* into r from public.call_replay c where c.device_id = p_device and c.call_key = p_key for update;
  if not found or r.user_id <> p_user or r.body_sha256 <> p_body then
    return query select 'mismatch'::text, null::bytea;
    return;
  end if;
  if r.state = 'running' and r.created_at < now() - interval '330 seconds' then
    update public.call_replay c set created_at = clock_timestamp(), expires_at = now() + interval '24 hours'
    where c.device_id = p_device and c.call_key = p_key;
    return query select 'new'::text, null::bytea;
    return;
  end if;
  return query select r.state::text, case when r.state = 'done' then r.sealed else null::bytea end;
end;
$$;

-- The call answered and was settled: its sealed answer is kept for 24 hours.
create or replace function public.call_replay_done(p_user uuid, p_device uuid, p_key text, p_sealed bytea)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
begin
  update public.call_replay c
  set state = 'done', sealed = p_sealed, expires_at = now() + interval '24 hours'
  where c.device_id = p_device and c.call_key = p_key and c.user_id = p_user and c.state = 'running';
  return found;
end;
$$;

-- The call ended with no answer worth keeping: its running row goes, so a rerun calls again.
create or replace function public.call_replay_drop(p_user uuid, p_device uuid, p_key text)
returns void
language sql
security invoker
set search_path = ''
as $$
  delete from public.call_replay c
  where c.device_id = p_device and c.call_key = p_key and c.user_id = p_user and c.state = 'running';
$$;

revoke all on function public.call_replay_begin(uuid, uuid, text, text) from public, anon, authenticated;
revoke all on function public.call_replay_done(uuid, uuid, text, bytea) from public, anon, authenticated;
revoke all on function public.call_replay_drop(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.call_replay_begin(uuid, uuid, text, text) to service_role;
grant execute on function public.call_replay_done(uuid, uuid, text, bytea) to service_role;
grant execute on function public.call_replay_drop(uuid, uuid, text) to service_role;
