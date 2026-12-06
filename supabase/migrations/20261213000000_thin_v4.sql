-- Coere: thin v4, the tables behind the cloud (coere-v2
-- docs/design/v4-thin.md 8.2, 9, 10 and 3.3). The extension becomes a
-- harness; chats, memory files and builds live here, read and written by
-- coere-v2's `apps/cloud`, a second Vercel project reached under
-- www.coere.ai/api/v1/cloud by a rewrite.
--
-- Runs after 20261212000000_dev_round.sql (file 16), so it is file 17.
-- Paste into the Supabase SQL editor and run. Safe to run again: create if
-- not exists, add column if not exists, create or replace, drop before add,
-- and inserts that keep what is there. It changes no existing row and
-- replaces one existing function, reset_account_memory (T15c), with the
-- same steps plus the thin tables.
--
-- Sections:
--
--   T1. Extensions: pgvector for chat search, pg_cron and pg_net for the
--       build tick. Each is made only where the project offers it, so the
--       file also runs on a database without them (the db:check stand in).
--   T2. plans.chat_storage_limit_bytes: how much chat text an account may
--       keep, 1 GiB on every plan to start.
--   T3. Memory: memory_stores (the live memory.db of each account, compare
--       and swap by version) and account_leases (one step at a time per
--       account, fenced).
--   T4. Builds: build_runs (one active per account), build_steps and
--       build_events (job errors by class, never chat or model text, kept
--       30 days).
--   T5. Chats: chat_libraries (each account's change counter and totals),
--       chats, chat_chunks (text pieces with a tsvector and, where pgvector
--       is on, a 384 dimension vector), chat_projects and chat_tombstones.
--   T6. Frame sessions: app_tickets (good once, 60 seconds) and
--       app_sessions (12 hours, ended by revoking the device).
--   T7. Storage: the private `chats` bucket, and SQLite files allowed in
--       the `memory` bucket for the live memory file.
--   T8. Row Level Security and grants: a person reads their own rows of
--       the memory, build and chat tables; leases, tickets and sessions are
--       server only; every write goes through the server.
--   T9. Server functions: the account for a service credential, leases,
--       the memory compare and swap, starting a run, the library counter,
--       tickets and sessions, the runs due a step, the tick and the upkeep.
--   T10. The pg_cron jobs: the tick every minute and the upkeep daily.
--   T11. Added in Phase 1 by lane A: cloud_call_replay, the keyed calls of
--       the cloud's builds, which have no device.
--   T12. Added in Phase 1 by lane C: chats.text_sha, the chat writes
--       (the batch read, the chat write, the library delete) and the
--       Library's search and totals.
--   T13. Added in Phase 2 by lane G: importing's receipts, the sends
--       recorded later, and the chat vectors for Recall and Library search.
--   T14. Added in Phase 2 by lane F: build_live_events (the live view's
--       rows) and memory_page_calls (a page's write while a step holds the
--       lease), the waiting runs due sooner, the upkeep forgetting both, the
--       old memory versions to remove, and the daily call to apps/cloud's
--       upkeep. It sits before T10, whose jobs it leaves as they are.
--   T15. Added in Phase 2 by lane I: the cloud's security kinds
--       (cloud_rate_limited, cloud_bulk_read, frame_session,
--       rules_refused), the frame session's address hash and its check,
--       Reset memory covering the thin tables (this replaces file 16's
--       reset_account_memory), and the admin Builds tab's three reads.
--
-- Every function runs for service_role only. The tick's address and secret
-- live in Supabase Vault (names coere_cloud_tick_url and
-- coere_cloud_tick_secret), never in this file; until both are set the
-- tick does nothing.


-- ===========================================================================
-- T1. Extensions
-- ===========================================================================

-- Supabase puts vector and pg_net in the `extensions` schema and pg_cron in
-- pg_catalog. A project that already has one keeps it where it is.
do $$
begin
  if exists (select 1 from pg_catalog.pg_available_extensions where name = 'vector') then
    create schema if not exists extensions;
    create extension if not exists vector with schema extensions;
  end if;
  if exists (select 1 from pg_catalog.pg_available_extensions where name = 'pg_net') then
    create schema if not exists extensions;
    create extension if not exists pg_net with schema extensions;
  end if;
  if exists (select 1 from pg_catalog.pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron with schema pg_catalog;
  end if;
end
$$;


-- ===========================================================================
-- T2. Chat storage per plan
-- ===========================================================================

-- What an account may keep in chats (doc 10): the gzip body objects,
-- counted in chat_libraries.bytes. 1 GiB on every plan to start; the
-- owner sets each plan's own from the admin's Plans.
alter table public.plans add column if not exists chat_storage_limit_bytes bigint not null default 1073741824;

do $$
begin
  alter table public.plans add constraint plans_chat_storage_sane check (chat_storage_limit_bytes >= 0);
exception when duplicate_object then null;
end
$$;


-- ===========================================================================
-- T3. Memory
-- ===========================================================================

-- The live memory.db of each account (doc 9.1), at
-- memory/<user id>/live/<version>.db. `version` moves from v to v+1 only
-- through cloud_save_memory, and only for the step holding the lease.
create table if not exists public.memory_stores (
  user_id    uuid        primary key references public.profiles (id) on delete cascade,
  version    bigint      not null default 0,
  digest     text        not null,
  bytes      bigint      not null default 0,
  path       text        not null,
  updated_at timestamptz not null default now(),

  constraint memory_stores_version_sane check (version >= 0),
  constraint memory_stores_digest_sane check (digest ~ '^[0-9a-f]{64}$'),
  constraint memory_stores_bytes_sane check (bytes between 0 and 52428800),
  constraint memory_stores_path_sane check (char_length(path) between 1 and 200)
);

-- One build step at a time per account (doc 8.3). A new holder takes an
-- expired lease with a new fence; a step whose fence moved on writes nothing.
create table if not exists public.account_leases (
  user_id uuid        primary key references public.profiles (id) on delete cascade,
  holder  text        not null,
  fence   bigint      not null default 1,
  until   timestamptz not null,

  constraint account_leases_holder_short check (char_length(holder) between 1 and 100),
  constraint account_leases_fence_sane check (fence >= 1)
);


-- ===========================================================================
-- T4. Builds
-- ===========================================================================

create table if not exists public.build_runs (
  id              uuid        primary key default gen_random_uuid(),
  user_id         uuid        not null references public.profiles (id) on delete cascade,
  kind            text        not null,
  state           text        not null default 'queued',
  wait_reason     text,
  chats           integer     not null default 0,
  jobs_planned    integer     not null default 0,
  jobs_done       integer     not null default 0,
  jobs_failed     integer     not null default 0,
  jobs_refused    integer     not null default 0,
  memories_added  integer     not null default 0,
  cost_micros     bigint      not null default 0,
  stop_class      text,
  started_at      timestamptz not null default now(),
  ended_at        timestamptz,
  finish_seen_at  timestamptz,
  idempotency_key text        not null,
  updated_at      timestamptz not null default now(),

  constraint build_runs_kind_known check (kind in ('first', 'update')),
  constraint build_runs_state_known check (state in ('queued', 'running', 'waiting', 'paused', 'stopped', 'done', 'failed')),
  constraint build_runs_wait_known check (wait_reason is null or wait_reason in ('usage_limit', 'rate_limited', 'hold', 'batch', 'unavailable')),
  constraint build_runs_counts_sane check (chats >= 0 and jobs_planned >= 0 and jobs_done >= 0 and jobs_failed >= 0 and jobs_refused >= 0 and memories_added >= 0 and cost_micros >= 0),
  constraint build_runs_stop_short check (stop_class is null or stop_class ~ '^[a-z_]{1,40}$'),
  constraint build_runs_key_sane check (idempotency_key ~ '^[A-Za-z0-9_-]{16,64}$'),
  constraint build_runs_key_unique unique (user_id, idempotency_key)
);

-- One active run per account (doc 8.2). A paused run is still the account's run.
create unique index if not exists build_runs_one_active on public.build_runs (user_id)
  where state in ('queued', 'running', 'waiting', 'paused');
create index if not exists build_runs_user_idx on public.build_runs (user_id, started_at desc);
create index if not exists build_runs_due_idx on public.build_runs (updated_at)
  where state in ('queued', 'running', 'waiting');

create table if not exists public.build_steps (
  id          bigint      generated always as identity primary key,
  run_id      uuid        not null references public.build_runs (id) on delete cascade,
  -- The run's account again, so the read policy needs no join.
  user_id     uuid        not null references public.profiles (id) on delete cascade,
  seq         integer     not null,
  started_at  timestamptz not null default now(),
  ended_at    timestamptz,
  jobs_done   integer     not null default 0,
  jobs_failed integer     not null default 0,
  calls       integer     not null default 0,
  cost_micros bigint      not null default 0,
  end_reason  text,

  constraint build_steps_seq_sane check (seq >= 1),
  constraint build_steps_counts_sane check (jobs_done >= 0 and jobs_failed >= 0 and calls >= 0 and cost_micros >= 0),
  constraint build_steps_end_short check (end_reason is null or end_reason ~ '^[a-z_]{1,40}$'),
  constraint build_steps_seq_unique unique (run_id, seq)
);

create index if not exists build_steps_user_idx on public.build_steps (user_id);

-- What happened to each job, by class and stage (doc 8.2, 8.8). Ids, counts,
-- statuses and hashes only: never chat, memory or model text.
create table if not exists public.build_events (
  id            bigint      generated always as identity primary key,
  run_id        uuid        not null references public.build_runs (id) on delete cascade,
  user_id       uuid        not null references public.profiles (id) on delete cascade,
  at            timestamptz not null default now(),
  job_kind      text        not null,
  stage         text        not null,
  class         text,
  status        integer,
  stop_reason   text,
  output_tokens integer,
  prompt_sha    text,
  request_id    text,

  constraint build_events_kind_short check (job_kind ~ '^[a-z_.]{1,40}$'),
  constraint build_events_stage_short check (stage ~ '^[a-z_.]{1,40}$'),
  constraint build_events_class_known check (class is null or class in ('http', 'refused', 'parse', 'validate', 'max_tokens', 'empty', 'stale', 'limit')),
  constraint build_events_status_sane check (status is null or status between 0 and 999),
  constraint build_events_stop_short check (stop_reason is null or stop_reason ~ '^[a-z_]{1,40}$'),
  constraint build_events_tokens_sane check (output_tokens is null or output_tokens >= 0),
  constraint build_events_sha_sane check (prompt_sha is null or prompt_sha ~ '^[0-9a-f]{64}$'),
  constraint build_events_request_short check (request_id is null or request_id ~ '^[A-Za-z0-9_-]{1,100}$')
);

create index if not exists build_events_run_idx on public.build_events (run_id, at);
create index if not exists build_events_user_idx on public.build_events (user_id);
create index if not exists build_events_at_idx on public.build_events (at);


-- ===========================================================================
-- T5. Chats
-- ===========================================================================

-- Each account's library counter (doc 4.2): `seq` grows with every change,
-- so a page or the extension reads what changed since a seq; `chats` and
-- `bytes` are checked against the plan's chat_storage_limit_bytes.
create table if not exists public.chat_libraries (
  user_id    uuid        primary key references public.profiles (id) on delete cascade,
  seq        bigint      not null default 0,
  chats      integer     not null default 0,
  bytes      bigint      not null default 0,
  updated_at timestamptz not null default now(),

  constraint chat_libraries_counts_sane check (seq >= 0 and chats >= 0 and bytes >= 0)
);

-- One row per saved chat (doc 10). The body is a gzip object in the chats
-- bucket at <user id>/<sha of chat key>.json.gz; a raw body the server
-- parsed is kept until raw_kept_until (7 days, or 30 while it fails to parse).
create table if not exists public.chats (
  id              bigint      generated always as identity primary key,
  user_id         uuid        not null references public.profiles (id) on delete cascade,
  -- <platform>:<site id>, and its SHA-256, which the tombstones and paths use.
  chat_key        text        not null,
  key_sha         text        not null,
  platform        text        not null,
  site_id         text        not null,
  title           text        not null default '',
  url             text,
  project_id      text,
  project_name    text,
  site_created_at timestamptz,
  site_updated_at timestamptz,
  archived        boolean     not null default false,
  adapter         text        not null,
  captured_at     timestamptz not null,
  message_count   integer     not null default 0,
  -- The engine's tail hash of the last stored message, which an append names.
  tail_hash       text,
  -- SHA-256 of the last body taken; the same body again answers `skip`.
  body_sha        text        not null,
  body_path       text        not null,
  body_bytes      bigint      not null default 0,
  raw_format      text,
  raw_path        text,
  raw_kept_until  timestamptz,
  parse_state     text        not null default 'parsed',
  seq             bigint      not null,
  saved_at        timestamptz not null default now(),
  changed_at      timestamptz not null default now(),

  constraint chats_key_unique unique (user_id, chat_key),
  constraint chats_key_sane check (chat_key ~ '^(chatgpt|claude|gemini|deepseek|kimi|perplexity|grok|copilot|meta_ai):[A-Za-z0-9_.:-]{1,200}$'),
  constraint chats_key_matches check (chat_key = platform || ':' || site_id),
  constraint chats_key_sha_sane check (key_sha ~ '^[0-9a-f]{64}$'),
  constraint chats_title_short check (char_length(title) <= 1000),
  constraint chats_url_short check (url is null or char_length(url) <= 2000),
  constraint chats_project_short check (char_length(coalesce(project_id, '')) <= 400 and char_length(coalesce(project_name, '')) <= 1000),
  constraint chats_adapter_short check (char_length(adapter) between 1 and 100),
  constraint chats_counts_sane check (message_count >= 0 and body_bytes between 0 and 33554432 and seq >= 0),
  constraint chats_tail_sane check (tail_hash is null or tail_hash ~ '^[0-9a-f]{32}$'),
  constraint chats_body_sha_sane check (body_sha ~ '^[0-9a-f]{64}$'),
  constraint chats_paths_short check (char_length(body_path) between 1 and 200 and char_length(coalesce(raw_path, '')) <= 200),
  constraint chats_raw_known check (raw_format is null or raw_format in ('chatgpt.conversation@1', 'claude.conversation@1', 'gemini.read@1')),
  constraint chats_parse_known check (parse_state in ('parsed', 'pending', 'failed'))
);

create index if not exists chats_user_seq_idx on public.chats (user_id, seq);
create index if not exists chats_user_updated_idx on public.chats (user_id, site_updated_at desc nulls last);
create index if not exists chats_raw_kept_idx on public.chats (raw_kept_until) where raw_kept_until is not null;

-- The text pieces of each chat, for Recall, Library search and the saved
-- chat excerpts (doc 10). `tsv` is made by the database; `embedding` (added
-- below where pgvector is on) by the same MiniLM the extension uses, in Node.
create table if not exists public.chat_chunks (
  id        bigint  generated always as identity primary key,
  chat_id   bigint  not null references public.chats (id) on delete cascade,
  user_id   uuid    not null references public.profiles (id) on delete cascade,
  seq       integer not null,
  msg_start integer not null,
  msg_end   integer not null,
  text      text    not null,
  tsv       tsvector generated always as (to_tsvector('simple', text)) stored,

  constraint chat_chunks_seq_unique unique (chat_id, seq),
  constraint chat_chunks_range_sane check (seq >= 0 and msg_start >= 0 and msg_end >= msg_start),
  constraint chat_chunks_text_short check (char_length(text) <= 20000)
);

create index if not exists chat_chunks_user_idx on public.chat_chunks (user_id);
create index if not exists chat_chunks_tsv_idx on public.chat_chunks using gin (tsv);

-- The vector column and its index, only where pgvector is on, in whichever
-- schema the project has it.
do $$
declare
  v_schema text;
begin
  select n.nspname into v_schema
    from pg_catalog.pg_extension e join pg_catalog.pg_namespace n on n.oid = e.extnamespace
   where e.extname = 'vector';
  if v_schema is null then
    return;
  end if;
  execute format('alter table public.chat_chunks add column if not exists embedding %I.vector(384)', v_schema);
  execute format('create index if not exists chat_chunks_embedding_idx on public.chat_chunks using hnsw (embedding %I.vector_cosine_ops)', v_schema);
end
$$;

-- Projects and project like containers, as the engine's upsertProject takes them.
create table if not exists public.chat_projects (
  user_id      uuid        not null references public.profiles (id) on delete cascade,
  platform     text        not null,
  project_id   text        not null,
  name         text        not null default '',
  instructions text,
  file_names   text[]      not null default '{}',
  updated_at   timestamptz not null default now(),

  primary key (user_id, platform, project_id),
  constraint chat_projects_platform_known check (platform in ('chatgpt', 'claude', 'gemini', 'deepseek', 'kimi', 'perplexity', 'grok', 'copilot', 'meta_ai')),
  constraint chat_projects_short check (char_length(project_id) between 1 and 400 and char_length(name) <= 1000 and char_length(coalesce(instructions, '')) <= 200000 and cardinality(file_names) <= 1000)
);

-- A chat the person deleted (doc 4.2): a capture of the same key is refused
-- `deleted` unless saved by hand. Kept as the key's SHA-256, never the key.
create table if not exists public.chat_tombstones (
  user_id    uuid        not null references public.profiles (id) on delete cascade,
  key_sha    text        not null,
  seq        bigint      not null,
  deleted_at timestamptz not null default now(),

  primary key (user_id, key_sha),
  constraint chat_tombstones_sha_sane check (key_sha ~ '^[0-9a-f]{64}$'),
  constraint chat_tombstones_seq_sane check (seq >= 0)
);

create index if not exists chat_tombstones_seq_idx on public.chat_tombstones (user_id, seq);


-- ===========================================================================
-- T6. Frame sessions
-- ===========================================================================

-- The one time ticket the extension's frame shell trades for a session
-- (doc 3.3). Kept as the ticket's SHA-256; good once, for 60 seconds.
create table if not exists public.app_tickets (
  ticket_sha text        primary key,
  user_id    uuid        not null references public.profiles (id) on delete cascade,
  device_id  uuid        not null references public.devices (id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_at    timestamptz,

  constraint app_tickets_sha_sane check (ticket_sha ~ '^[0-9a-f]{64}$')
);

create index if not exists app_tickets_expires_idx on public.app_tickets (expires_at);

-- The `coere_app` cookie's session, kept as the cookie's SHA-256. 12 hours,
-- and over as soon as its device is revoked.
create table if not exists public.app_sessions (
  session_sha text        primary key,
  user_id     uuid        not null references public.profiles (id) on delete cascade,
  device_id   uuid        not null references public.devices (id) on delete cascade,
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null,

  constraint app_sessions_sha_sane check (session_sha ~ '^[0-9a-f]{64}$')
);

create index if not exists app_sessions_device_idx on public.app_sessions (device_id);
create index if not exists app_sessions_expires_idx on public.app_sessions (expires_at);


-- ===========================================================================
-- T7. Storage
-- ===========================================================================

-- Chat bodies, raw bodies and the one staged large upload of each account,
-- all under a folder named by the user id. Uploads come only through
-- signed upload URLs the server makes. A person may read their own folder;
-- deletes go through the server, so every delete writes its tombstone.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('chats', 'chats', false, 33554432, array['application/gzip', 'application/json'])
on conflict (id) do update
  set public             = false,
      file_size_limit    = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists coere_chats_read_own on storage.objects;
create policy coere_chats_read_own on storage.objects
  for select to authenticated using (
    bucket_id = 'chats' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- The live memory file is SQLite (doc 9.1). Added to the memory bucket's
-- list once, after what is there, so a rerun changes nothing.
update storage.buckets
   set allowed_mime_types = allowed_mime_types || array['application/vnd.sqlite3']
 where id = 'memory'
   and not ('application/vnd.sqlite3' = any (coalesce(allowed_mime_types, array[]::text[])));


-- ===========================================================================
-- T8. Row Level Security and grants
-- ===========================================================================

alter table public.memory_stores   enable row level security;
alter table public.account_leases  enable row level security;
alter table public.build_runs      enable row level security;
alter table public.build_steps     enable row level security;
alter table public.build_events    enable row level security;
alter table public.chat_libraries  enable row level security;
alter table public.chats           enable row level security;
alter table public.chat_chunks     enable row level security;
alter table public.chat_projects   enable row level security;
alter table public.chat_tombstones enable row level security;
alter table public.app_tickets     enable row level security;
alter table public.app_sessions    enable row level security;

revoke all on
  public.memory_stores, public.account_leases, public.build_runs, public.build_steps, public.build_events,
  public.chat_libraries, public.chats, public.chat_chunks, public.chat_projects, public.chat_tombstones,
  public.app_tickets, public.app_sessions
from anon, authenticated;

grant select, insert, update, delete on
  public.memory_stores, public.account_leases, public.build_runs, public.build_steps, public.build_events,
  public.chat_libraries, public.chats, public.chat_chunks, public.chat_projects, public.chat_tombstones,
  public.app_tickets, public.app_sessions
to service_role;

-- What a signed in person may read: their own rows, narrowed by the
-- policies below. Leases, tickets and sessions have no policy and no grant.
grant select on
  public.memory_stores, public.build_runs, public.build_steps, public.build_events,
  public.chat_libraries, public.chats, public.chat_chunks, public.chat_projects, public.chat_tombstones
to authenticated;

drop policy if exists memory_stores_read_own on public.memory_stores;
create policy memory_stores_read_own on public.memory_stores
  for select to authenticated using (user_id = (select auth.uid()));

drop policy if exists build_runs_read_own on public.build_runs;
create policy build_runs_read_own on public.build_runs
  for select to authenticated using (user_id = (select auth.uid()));

drop policy if exists build_steps_read_own on public.build_steps;
create policy build_steps_read_own on public.build_steps
  for select to authenticated using (user_id = (select auth.uid()));

drop policy if exists build_events_read_own on public.build_events;
create policy build_events_read_own on public.build_events
  for select to authenticated using (user_id = (select auth.uid()));

drop policy if exists chat_libraries_read_own on public.chat_libraries;
create policy chat_libraries_read_own on public.chat_libraries
  for select to authenticated using (user_id = (select auth.uid()));

drop policy if exists chats_read_own on public.chats;
create policy chats_read_own on public.chats
  for select to authenticated using (user_id = (select auth.uid()));

drop policy if exists chat_chunks_read_own on public.chat_chunks;
create policy chat_chunks_read_own on public.chat_chunks
  for select to authenticated using (user_id = (select auth.uid()));

drop policy if exists chat_projects_read_own on public.chat_projects;
create policy chat_projects_read_own on public.chat_projects
  for select to authenticated using (user_id = (select auth.uid()));

drop policy if exists chat_tombstones_read_own on public.chat_tombstones;
create policy chat_tombstones_read_own on public.chat_tombstones
  for select to authenticated using (user_id = (select auth.uid()));


-- ===========================================================================
-- T9. Server functions
-- ===========================================================================

-- T9a. The account behind a service credential (doc 7.2). The same columns
-- as device_auth(), so the proxy's gate checks a build's call exactly as it
-- checks a browser's, with no device: device_id is null. Nothing is
-- touched (no last_used_at), since no browser is in use.
create or replace function public.cloud_service_account(p_user uuid)
returns table (
  device_id uuid, user_id uuid, status text, plan_id text,
  monthly_limit_micros bigint, lifetime_limit_micros bigint,
  storage_limit_bytes bigint, requests_per_minute integer,
  month_cost_micros bigint, lifetime_cost_micros bigint,
  memory_sync boolean, include_sensitive boolean, org_id uuid,
  daily_limit_micros bigint, day_cost_micros bigint, first_build_done boolean,
  first_build_limit_micros bigint, first_build_cost_micros bigint)
language plpgsql
security invoker
set search_path = ''
as $$
#variable_conflict use_column
begin
  return query
    select null::uuid, p.id, p.status, p.plan_id,
           s.monthly_limit_micros, s.lifetime_limit_micros,
           pl.storage_limit_bytes, pl.requests_per_minute,
           s.month_cost_micros, s.lifetime_cost_micros,
           p.memory_sync, p.include_sensitive, m.org_id,
           s.daily_limit_micros, s.day_cost_micros, s.first_build_done,
           s.first_build_limit_micros, s.first_build_cost_micros
      from public.profiles p
      join public.plans pl on pl.id = p.plan_id
      cross join lateral public.spend_state(p.id) s
      left join public.org_members m on m.user_id = p.id
     where p.id = p_user;
end;
$$;


-- T9b. Leases (doc 8.3). Take answers the new fence, or null while another
-- holder's lease runs. Renew and release act only for the fence that holds it.
create or replace function public.cloud_take_lease(p_user uuid, p_holder text, p_seconds integer)
returns bigint
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_fence bigint;
begin
  if p_seconds is null or p_seconds < 1 or p_seconds > 900 then
    raise exception 'cloud_take_lease: seconds must be 1 to 900';
  end if;
  insert into public.account_leases as l (user_id, holder, fence, until)
  values (p_user, p_holder, 1, now() + make_interval(secs => p_seconds))
  on conflict (user_id) do update
    set holder = excluded.holder, fence = l.fence + 1, until = excluded.until
    where l.until <= now()
  returning l.fence into v_fence;
  return v_fence;
end;
$$;

create or replace function public.cloud_renew_lease(p_user uuid, p_fence bigint, p_seconds integer)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if p_seconds is null or p_seconds < 1 or p_seconds > 900 then
    raise exception 'cloud_renew_lease: seconds must be 1 to 900';
  end if;
  update public.account_leases l
     set until = now() + make_interval(secs => p_seconds)
   where l.user_id = p_user and l.fence = p_fence and l.until > now();
  return found;
end;
$$;

create or replace function public.cloud_release_lease(p_user uuid, p_fence bigint)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
begin
  update public.account_leases l set until = now() where l.user_id = p_user and l.fence = p_fence and l.until > now();
  return found;
end;
$$;


-- T9c. The memory compare and swap (doc 8.3 step 4). The step uploads the
-- new file first, then moves the version from p_from to p_from + 1, only
-- while its fence still holds the lease. Answers the new version, or null
-- when the lease or the version moved on, and then nothing changed.
create or replace function public.cloud_save_memory(p_user uuid, p_fence bigint, p_from bigint, p_path text, p_digest text, p_bytes bigint)
returns bigint
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_version bigint;
begin
  perform 1 from public.account_leases l
   where l.user_id = p_user and l.fence = p_fence and l.until > now()
     for update;
  if not found then
    return null;
  end if;
  if p_from = 0 then
    insert into public.memory_stores (user_id, version, digest, bytes, path)
    values (p_user, 1, p_digest, p_bytes, p_path)
    on conflict (user_id) do nothing
    returning version into v_version;
  else
    update public.memory_stores m
       set version = m.version + 1, digest = p_digest, bytes = p_bytes, path = p_path, updated_at = now()
     where m.user_id = p_user and m.version = p_from
    returning m.version into v_version;
  end if;
  return v_version;
end;
$$;


-- T9d. Start a run (doc 8.5): a second start with the same key, or any start
-- while the account has an active run, answers that run with created false.
create or replace function public.cloud_start_run(p_user uuid, p_kind text, p_key text)
returns table (run_id uuid, created boolean)
language plpgsql
security invoker
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_id uuid;
begin
  select r.id into v_id from public.build_runs r
   where r.user_id = p_user
     and (r.idempotency_key = p_key or r.state in ('queued', 'running', 'waiting', 'paused'))
   order by (r.idempotency_key = p_key) desc
   limit 1;
  if v_id is not null then
    return query select v_id, false;
    return;
  end if;
  insert into public.build_runs (user_id, kind, idempotency_key)
  values (p_user, p_kind, p_key)
  on conflict do nothing
  returning id into v_id;
  if v_id is not null then
    return query select v_id, true;
    return;
  end if;
  -- Another start won the race between the read and the insert: answer its run.
  return query
    select r.id, false from public.build_runs r
     where r.user_id = p_user
       and (r.idempotency_key = p_key or r.state in ('queued', 'running', 'waiting', 'paused'))
     order by (r.idempotency_key = p_key) desc
     limit 1;
end;
$$;


-- T9e. The library counter (doc 4.2): every change to an account's chats
-- takes the next seq here, with the change in chats and bytes, in the same
-- transaction as the change. Answers the new seq.
create or replace function public.cloud_library_bump(p_user uuid, p_chats integer, p_bytes bigint)
returns bigint
language sql
security invoker
set search_path = ''
as $$
  insert into public.chat_libraries as l (user_id, seq, chats, bytes)
  values (p_user, 1, greatest(p_chats, 0), greatest(p_bytes, 0))
  on conflict (user_id) do update
    set seq = l.seq + 1,
        chats = greatest(l.chats + p_chats, 0),
        bytes = greatest(l.bytes + p_bytes, 0),
        updated_at = now()
  returning seq;
$$;


-- T9f. Tickets and sessions (doc 3.3). The route hashes the ticket and the
-- cookie before they reach here. A ticket is made only for a live device,
-- trades once and only within its minute; a session answers only while it
-- has not expired and its device is not revoked.
create or replace function public.cloud_issue_ticket(p_device uuid, p_ticket_sha text)
returns timestamptz
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_user uuid;
  v_expires timestamptz := now() + interval '60 seconds';
begin
  select d.user_id into v_user from public.devices d where d.id = p_device and d.revoked_at is null;
  if v_user is null then
    return null;
  end if;
  insert into public.app_tickets (ticket_sha, user_id, device_id, expires_at)
  values (p_ticket_sha, v_user, p_device, v_expires);
  return v_expires;
end;
$$;

create or replace function public.cloud_redeem_ticket(p_ticket_sha text, p_session_sha text)
returns table (user_id uuid, device_id uuid, expires_at timestamptz)
language plpgsql
security invoker
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_user uuid;
  v_device uuid;
  v_expires timestamptz := now() + interval '12 hours';
begin
  update public.app_tickets t set used_at = now()
   where t.ticket_sha = p_ticket_sha and t.used_at is null and t.expires_at > now()
     and exists (select 1 from public.devices d where d.id = t.device_id and d.revoked_at is null)
  returning t.user_id, t.device_id into v_user, v_device;
  if v_user is null then
    return;
  end if;
  insert into public.app_sessions (session_sha, user_id, device_id, expires_at)
  values (p_session_sha, v_user, v_device, v_expires);
  return query select v_user, v_device, v_expires;
end;
$$;

create or replace function public.cloud_app_session(p_session_sha text)
returns table (user_id uuid, device_id uuid, expires_at timestamptz)
language sql
stable
security invoker
set search_path = ''
as $$
  select s.user_id, s.device_id, s.expires_at
    from public.app_sessions s
    join public.devices d on d.id = s.device_id and d.revoked_at is null
   where s.session_sha = p_session_sha and s.expires_at > now();
$$;


-- T9g. The runs due a step (doc 8.3 step 1, 8.5): queued or running runs,
-- and waiting runs not touched for an hour, whose account lease is free.
-- The tick takes each one's lease itself, so two ticks never step one account.
create or replace function public.cloud_due_runs(p_limit integer)
returns table (user_id uuid, run_id uuid)
language sql
stable
security invoker
set search_path = ''
as $$
  select r.user_id, r.id
    from public.build_runs r
    left join public.account_leases l on l.user_id = r.user_id
   where (r.state in ('queued', 'running') or (r.state = 'waiting' and r.updated_at < now() - interval '1 hour'))
     and (l.until is null or l.until <= now())
   order by r.updated_at
   limit least(greatest(coalesce(p_limit, 0), 0), 500);
$$;


-- T9h. The tick (doc 8.4). pg_cron calls it every minute. With an active run
-- somewhere, it posts to apps/cloud's /api/v1/cloud/build/tick with the
-- secret, both read from Supabase Vault at the moment of the call. It
-- answers what it did: idle, not_configured, bad_url or posted. pg_net and
-- Vault are reached through dynamic SQL, so the function exists (and says
-- not_configured) on a database without them.
create or replace function public.cloud_tick_post()
returns text
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_url text;
  v_secret text;
  v_net text;
begin
  if not exists (select 1 from public.build_runs r where r.state in ('queued', 'running', 'waiting')) then
    return 'idle';
  end if;
  select n.nspname into v_net
    from pg_catalog.pg_extension e join pg_catalog.pg_namespace n on n.oid = e.extnamespace
   where e.extname = 'pg_net';
  if v_net is null or to_regclass('vault.decrypted_secrets') is null then
    return 'not_configured';
  end if;
  execute 'select decrypted_secret from vault.decrypted_secrets where name = $1' into v_url using 'coere_cloud_tick_url';
  execute 'select decrypted_secret from vault.decrypted_secrets where name = $1' into v_secret using 'coere_cloud_tick_secret';
  if v_url is null or v_secret is null then
    return 'not_configured';
  end if;
  if v_url !~ '^https://[a-z0-9.-]+/api/v1/cloud/build/tick$' then
    return 'bad_url';
  end if;
  -- pg_net's own schema is `net` whatever schema the extension row names.
  execute 'select net.http_post(url := $1, body := ''{}''::jsonb, headers := jsonb_build_object(''content-type'', ''application/json'', ''authorization'', ''Bearer '' || $2), timeout_milliseconds := 10000)'
    using v_url, v_secret;
  return 'posted';
end;
$$;


-- T9i. The daily upkeep: build events older than 30 days (doc 8.2), and
-- tickets and sessions a day past their end. Storage objects (old memory
-- versions, raw bodies past raw_kept_until) are removed by apps/cloud,
-- which can reach Storage; this only forgets rows.
create or replace function public.cloud_upkeep()
returns table (events integer, tickets integer, sessions integer)
language plpgsql
security invoker
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_events integer;
  v_tickets integer;
  v_sessions integer;
begin
  delete from public.build_events e where e.at < now() - interval '30 days';
  get diagnostics v_events = row_count;
  delete from public.app_tickets t where t.expires_at < now() - interval '1 day';
  get diagnostics v_tickets = row_count;
  delete from public.app_sessions s where s.expires_at < now() - interval '1 day';
  get diagnostics v_sessions = row_count;
  return query select v_events, v_tickets, v_sessions;
end;
$$;

revoke all on function public.cloud_service_account(uuid) from public, anon, authenticated;
revoke all on function public.cloud_take_lease(uuid, text, integer) from public, anon, authenticated;
revoke all on function public.cloud_renew_lease(uuid, bigint, integer) from public, anon, authenticated;
revoke all on function public.cloud_release_lease(uuid, bigint) from public, anon, authenticated;
revoke all on function public.cloud_save_memory(uuid, bigint, bigint, text, text, bigint) from public, anon, authenticated;
revoke all on function public.cloud_start_run(uuid, text, text) from public, anon, authenticated;
revoke all on function public.cloud_library_bump(uuid, integer, bigint) from public, anon, authenticated;
revoke all on function public.cloud_issue_ticket(uuid, text) from public, anon, authenticated;
revoke all on function public.cloud_redeem_ticket(text, text) from public, anon, authenticated;
revoke all on function public.cloud_app_session(text) from public, anon, authenticated;
revoke all on function public.cloud_due_runs(integer) from public, anon, authenticated;
revoke all on function public.cloud_tick_post() from public, anon, authenticated;
revoke all on function public.cloud_upkeep() from public, anon, authenticated;

grant execute on function public.cloud_service_account(uuid) to service_role;
grant execute on function public.cloud_take_lease(uuid, text, integer) to service_role;
grant execute on function public.cloud_renew_lease(uuid, bigint, integer) to service_role;
grant execute on function public.cloud_release_lease(uuid, bigint) to service_role;
grant execute on function public.cloud_save_memory(uuid, bigint, bigint, text, text, bigint) to service_role;
grant execute on function public.cloud_start_run(uuid, text, text) to service_role;
grant execute on function public.cloud_library_bump(uuid, integer, bigint) to service_role;
grant execute on function public.cloud_issue_ticket(uuid, text) to service_role;
grant execute on function public.cloud_redeem_ticket(text, text) to service_role;
grant execute on function public.cloud_app_session(text) to service_role;
grant execute on function public.cloud_due_runs(integer) to service_role;
grant execute on function public.cloud_tick_post() to service_role;
grant execute on function public.cloud_upkeep() to service_role;


-- ===========================================================================
-- T11. Lane A (Phase 1): keyed calls of the cloud's builds
-- ===========================================================================

-- Added by thin v4 Phase 1 lane A. A call apps/cloud makes through the
-- Anthropic proxy with the service credential has no device, and
-- call_replay is keyed by the device, so its keyed calls are kept here,
-- keyed by the account: a step that died and the step after it are the same
-- account, and the next one finds what the first began, answered with no
-- second charge (doc 7.2, 8.5). The same rules as call_replay: claim with a
-- running row, a second look waits, the sealed answer only for the same
-- body, a running row past 330 s is claimed anew, 24 hours kept, at most
-- 4,096 rows an account (a build runs up to 100 calls at once, many more
-- than a browser's 256), expired rows swept a few at a time.
create table if not exists public.cloud_call_replay (
  user_id     uuid        not null references public.profiles (id) on delete cascade,
  call_key    text        not null check (char_length(call_key) = 43),
  body_sha256 text        not null check (char_length(body_sha256) = 64),
  state       text        not null check (state in ('running', 'done')),
  sealed      bytea,
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null,
  primary key (user_id, call_key)
);

create index if not exists cloud_call_replay_user_idx on public.cloud_call_replay (user_id, created_at);
create index if not exists cloud_call_replay_expires_idx on public.cloud_call_replay (expires_at);

alter table public.cloud_call_replay enable row level security;
revoke all on public.cloud_call_replay from anon, authenticated;
grant select, insert, update, delete on public.cloud_call_replay to service_role;

create or replace function public.cloud_call_replay_begin(p_user uuid, p_key text, p_body text)
returns table (state text, sealed bytea)
language plpgsql
security invoker
set search_path = ''
as $$
declare
  r record;
begin
  delete from public.cloud_call_replay c where c.user_id = p_user and c.expires_at < now();
  delete from public.cloud_call_replay c
  where (c.user_id, c.call_key) in (
    select o.user_id, o.call_key from public.cloud_call_replay o
    where o.expires_at < now()
    order by o.expires_at
    limit 64
    for update skip locked
  );

  insert into public.cloud_call_replay (user_id, call_key, body_sha256, state, created_at, expires_at)
  values (p_user, p_key, p_body, 'running', clock_timestamp(), now() + interval '24 hours')
  on conflict (user_id, call_key) do nothing;
  if found then
    delete from public.cloud_call_replay c
    where c.user_id = p_user
      and c.call_key in (
        select o.call_key from public.cloud_call_replay o
        where o.user_id = p_user
        order by o.created_at desc, o.call_key desc
        offset 4096
      );
    return query select 'new'::text, null::bytea;
    return;
  end if;

  select c.* into r from public.cloud_call_replay c where c.user_id = p_user and c.call_key = p_key for update;
  if not found or r.body_sha256 <> p_body then
    return query select 'mismatch'::text, null::bytea;
    return;
  end if;
  if r.state = 'running' and r.created_at < now() - interval '330 seconds' then
    update public.cloud_call_replay c set created_at = clock_timestamp(), expires_at = now() + interval '24 hours'
    where c.user_id = p_user and c.call_key = p_key;
    return query select 'new'::text, null::bytea;
    return;
  end if;
  return query select r.state::text, case when r.state = 'done' then r.sealed else null::bytea end;
end;
$$;

create or replace function public.cloud_call_replay_done(p_user uuid, p_key text, p_sealed bytea)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
begin
  update public.cloud_call_replay c
  set state = 'done', sealed = p_sealed, expires_at = now() + interval '24 hours'
  where c.user_id = p_user and c.call_key = p_key and c.state = 'running';
  return found;
end;
$$;

create or replace function public.cloud_call_replay_drop(p_user uuid, p_key text)
returns void
language sql
security invoker
set search_path = ''
as $$
  delete from public.cloud_call_replay c
  where c.user_id = p_user and c.call_key = p_key and c.state = 'running';
$$;

revoke all on function public.cloud_call_replay_begin(uuid, text, text) from public, anon, authenticated;
revoke all on function public.cloud_call_replay_done(uuid, text, bytea) from public, anon, authenticated;
revoke all on function public.cloud_call_replay_drop(uuid, text) from public, anon, authenticated;
grant execute on function public.cloud_call_replay_begin(uuid, text, text) to service_role;
grant execute on function public.cloud_call_replay_done(uuid, text, bytea) to service_role;
grant execute on function public.cloud_call_replay_drop(uuid, text) to service_role;


-- ===========================================================================
-- T12. Chat writes (added in Phase 1 by lane C, coere-v2 apps/cloud/src/chats)
-- ===========================================================================

-- The rendered text file's SHA-256, the hash the memory engine's planner
-- compares (body_sha is the upload's own hash, which answers `skip`), and
-- its size in UTF-8 bytes, which the planner weighs a chat by and the
-- Library lists (body_bytes is the gzip object's size, which the plan's
-- limit counts).
alter table public.chats add column if not exists text_sha text;
alter table public.chats add column if not exists text_bytes bigint not null default 0;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'chats_text_sha_sane' and conrelid = 'public.chats'::regclass) then
    alter table public.chats add constraint chats_text_sha_sane check (text_sha is null or text_sha ~ '^[0-9a-f]{64}$');
  end if;
  if not exists (select 1 from pg_constraint where conname = 'chats_text_bytes_sane' and conrelid = 'public.chats'::regclass) then
    alter table public.chats add constraint chats_text_bytes_sane check (text_bytes >= 0);
  end if;
end
$$;

-- The rows and tombstones of a batch of chat keys, in one read. Keys that
-- are not chat keys are left out.
create or replace function public.cloud_chat_heads(p_user uuid, p_keys text[])
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select jsonb_build_object(
    'rows', coalesce((select jsonb_agg(to_jsonb(c)) from public.chats c
                       where c.user_id = p_user and c.chat_key = any (p_keys)), '[]'::jsonb),
    'tombstoned', coalesce((select jsonb_agg(k) from unnest(p_keys) k
                             where exists (select 1 from public.chat_tombstones t
                                            where t.user_id = p_user
                                              and t.key_sha = encode(sha256(convert_to(k, 'UTF8')), 'hex'))), '[]'::jsonb));
$$;

-- Writes one chat and, unless p_chunks is null, replaces its search pieces,
-- in one transaction. The account's library row is locked first, so one
-- account's writes take turns. Answers {outcome, seq}: `deleted` when a
-- tombstone stands and the save was not by hand (a save by hand lifts it),
-- `conflict` when the stored body_sha is no longer p_expect (null for a
-- chat not held), `storage_full` when a chat that grows would pass the
-- plan's chat_storage_limit_bytes (a chat that shrinks is always taken),
-- else `new` or `updated` with the library seq the change took. The key's
-- hash is made here, so a caller cannot file a chat under another hash.
create or replace function public.cloud_chat_put(p_user uuid, p_row jsonb, p_chunks jsonb, p_expect text, p_manual boolean)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_key    text   := p_row->>'chat_key';
  v_sha    text   := encode(sha256(convert_to(coalesce(p_row->>'chat_key', ''), 'UTF8')), 'hex');
  v_bytes  bigint := coalesce((p_row->>'body_bytes')::bigint, 0);
  v_held   public.chats%rowtype;
  v_found  boolean;
  v_lib    bigint;
  v_limit  bigint;
  v_seq    bigint;
  v_id     bigint;
  v_vector text;
begin
  insert into public.chat_libraries (user_id) values (p_user) on conflict (user_id) do nothing;
  select l.bytes into v_lib from public.chat_libraries l where l.user_id = p_user for update;

  if not coalesce(p_manual, false) and exists (select 1 from public.chat_tombstones t where t.user_id = p_user and t.key_sha = v_sha) then
    return jsonb_build_object('outcome', 'deleted');
  end if;

  select c.* into v_held from public.chats c where c.user_id = p_user and c.chat_key = v_key for update;
  v_found := found;
  if (case when v_found then v_held.body_sha end) is distinct from p_expect then
    return jsonb_build_object('outcome', 'conflict');
  end if;

  select pl.chat_storage_limit_bytes into v_limit
    from public.profiles p join public.plans pl on pl.id = p.plan_id where p.id = p_user;
  if v_bytes > coalesce(v_held.body_bytes, 0) and v_lib - coalesce(v_held.body_bytes, 0) + v_bytes > coalesce(v_limit, 0) then
    return jsonb_build_object('outcome', 'storage_full');
  end if;

  delete from public.chat_tombstones t where t.user_id = p_user and t.key_sha = v_sha;
  v_seq := public.cloud_library_bump(p_user, case when v_found then 0 else 1 end, v_bytes - coalesce(v_held.body_bytes, 0));

  insert into public.chats as c (
    user_id, chat_key, key_sha, platform, site_id, title, url, project_id, project_name,
    site_created_at, site_updated_at, archived, adapter, captured_at, message_count, tail_hash,
    body_sha, text_sha, text_bytes, body_path, body_bytes, raw_format, raw_path, raw_kept_until, parse_state, seq, changed_at)
  values (
    p_user, v_key, v_sha, p_row->>'platform', p_row->>'site_id', coalesce(p_row->>'title', ''), p_row->>'url',
    p_row->>'project_id', p_row->>'project_name', (p_row->>'site_created_at')::timestamptz, (p_row->>'site_updated_at')::timestamptz,
    coalesce((p_row->>'archived')::boolean, false), p_row->>'adapter', (p_row->>'captured_at')::timestamptz,
    coalesce((p_row->>'message_count')::integer, 0), p_row->>'tail_hash', p_row->>'body_sha', p_row->>'text_sha',
    coalesce((p_row->>'text_bytes')::bigint, 0),
    p_row->>'body_path', v_bytes, p_row->>'raw_format', p_row->>'raw_path', (p_row->>'raw_kept_until')::timestamptz,
    coalesce(p_row->>'parse_state', 'parsed'), v_seq, now())
  on conflict on constraint chats_key_unique do update
    set title = excluded.title, url = excluded.url, project_id = excluded.project_id, project_name = excluded.project_name,
        site_created_at = excluded.site_created_at, site_updated_at = excluded.site_updated_at, archived = excluded.archived,
        adapter = excluded.adapter, captured_at = excluded.captured_at, message_count = excluded.message_count,
        tail_hash = excluded.tail_hash, body_sha = excluded.body_sha, text_sha = excluded.text_sha, text_bytes = excluded.text_bytes,
        body_path = excluded.body_path, body_bytes = excluded.body_bytes, raw_format = excluded.raw_format,
        raw_path = excluded.raw_path, raw_kept_until = excluded.raw_kept_until, parse_state = excluded.parse_state,
        seq = excluded.seq, changed_at = now()
  returning c.id into v_id;

  if p_chunks is not null then
    delete from public.chat_chunks k where k.chat_id = v_id;
    select n.nspname into v_vector
      from pg_catalog.pg_attribute a
      join pg_catalog.pg_type ty on ty.oid = a.atttypid
      join pg_catalog.pg_namespace n on n.oid = ty.typnamespace
     where a.attrelid = 'public.chat_chunks'::regclass and a.attname = 'embedding' and not a.attisdropped;
    if v_vector is null then
      insert into public.chat_chunks (chat_id, user_id, seq, msg_start, msg_end, text)
      select v_id, p_user, x.seq, x.msg_start, x.msg_end, x.text
        from jsonb_to_recordset(p_chunks) as x(seq integer, msg_start integer, msg_end integer, text text);
    else
      execute format(
        'insert into public.chat_chunks (chat_id, user_id, seq, msg_start, msg_end, text, embedding)
         select $1, $2, x.seq, x.msg_start, x.msg_end, x.text, (x.embedding::text)::%I.vector
           from jsonb_to_recordset($3) as x(seq integer, msg_start integer, msg_end integer, text text, embedding jsonb)', v_vector)
      using v_id, p_user, p_chunks;
    end if;
  end if;

  return jsonb_build_object('outcome', case when v_found then 'updated' else 'new' end, 'seq', v_seq);
end;
$$;

-- Library delete: the rows go (their pieces with them through the foreign
-- key) and every chat key asked gets a tombstone at one new seq, held or
-- not, as the extension keeps every deleted chat out of later captures.
-- Answers {removed: [{key, body_path, raw_path}], seq}, the objects for the
-- server to remove from the bucket.
create or replace function public.cloud_chats_remove(p_user uuid, p_keys text[])
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_keys    text[];
  v_removed jsonb;
  v_count   integer;
  v_bytes   bigint;
  v_seq     bigint;
begin
  select coalesce(array_agg(distinct k), '{}') into v_keys from unnest(p_keys) k
   where k ~ '^(chatgpt|claude|gemini|deepseek|kimi|perplexity|grok|copilot|meta_ai):[A-Za-z0-9_.:-]{1,200}$';
  insert into public.chat_libraries (user_id) values (p_user) on conflict (user_id) do nothing;
  perform 1 from public.chat_libraries l where l.user_id = p_user for update;

  with gone as (
    delete from public.chats c where c.user_id = p_user and c.chat_key = any (v_keys)
    returning c.chat_key, c.body_path, c.raw_path, c.body_bytes)
  select coalesce(jsonb_agg(jsonb_build_object('key', g.chat_key, 'body_path', g.body_path, 'raw_path', g.raw_path)), '[]'::jsonb),
         count(*)::integer, coalesce(sum(g.body_bytes), 0)::bigint
    into v_removed, v_count, v_bytes
    from gone g;

  v_seq := public.cloud_library_bump(p_user, -v_count, -v_bytes);
  insert into public.chat_tombstones as t (user_id, key_sha, seq)
  select p_user, encode(sha256(convert_to(k, 'UTF8')), 'hex'), v_seq from unnest(v_keys) k
  on conflict (user_id, key_sha) do update set seq = excluded.seq, deleted_at = now();
  return jsonb_build_object('removed', v_removed, 'seq', v_seq);
end;
$$;

revoke all on function public.cloud_chat_heads(uuid, text[]) from public, anon, authenticated;
revoke all on function public.cloud_chat_put(uuid, jsonb, jsonb, text, boolean) from public, anon, authenticated;
revoke all on function public.cloud_chats_remove(uuid, text[]) from public, anon, authenticated;
grant execute on function public.cloud_chat_heads(uuid, text[]) to service_role;
grant execute on function public.cloud_chat_put(uuid, jsonb, jsonb, text, boolean) to service_role;
grant execute on function public.cloud_chats_remove(uuid, text[]) to service_role;

-- Library search over the search pieces (doc 10): the best piece of each
-- chat that matches, ranked by full text, with the count of pieces that
-- matched (stopped at 2,000). A chat whose title matches counts too, by its
-- first piece, and its title adds to the rank, as the extension's own search
-- weighs the title above the text. Vectors, where pgvector is on, join the
-- rank in Phase 2 with Recall. Filters by AI, project and the chat's date.
create or replace function public.cloud_chat_search(
  p_user uuid, p_query text, p_limit integer, p_platforms text[], p_projects text[], p_from timestamptz, p_to timestamptz)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  with q as (select websearch_to_tsquery('simple', coalesce(p_query, '')) as tsq),
  m as (
    select k.id, k.chat_id, k.msg_start, k.msg_end, k.text,
           ts_rank(k.tsv, q.tsq) + case when to_tsvector('simple', c.title) @@ q.tsq then 0.3 else 0 end as rank
      from q
      join public.chats c on c.user_id = p_user
      join public.chat_chunks k on k.chat_id = c.id
     where k.user_id = p_user
       and (k.tsv @@ q.tsq or (k.seq = 0 and to_tsvector('simple', c.title) @@ q.tsq))
       and (p_platforms is null or c.platform = any (p_platforms))
       and (p_projects is null or c.project_id = any (p_projects))
       and (p_from is null or coalesce(c.site_updated_at, c.site_created_at, c.captured_at) between p_from and coalesce(p_to, 'infinity'))
     limit 2000),
  best as (select distinct on (m.chat_id) m.* from m order by m.chat_id, m.rank desc, m.id),
  top as (select * from best order by rank desc, id limit least(greatest(coalesce(p_limit, 8), 1), 100))
  select jsonb_build_object(
    'total', (select count(*) from m),
    'hits', coalesce((select jsonb_agg(jsonb_build_object(
               'chunk_id', t.id, 'chat_key', c.chat_key, 'msg_start', t.msg_start, 'msg_end', t.msg_end,
               'text', t.text, 'rank', t.rank) order by t.rank desc, t.id)
             from top t join public.chats c on c.id = t.chat_id), '[]'::jsonb));
$$;

-- The Library's totals (the engine's `stats`): chats, pieces, projects,
-- the pieces' text bytes, and chats and body bytes per AI.
create or replace function public.cloud_chat_stats(p_user uuid)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select jsonb_build_object(
    'conversations', (select count(*) from public.chats c where c.user_id = p_user),
    'chunks', (select count(*) from public.chat_chunks k where k.user_id = p_user),
    'projects', (select count(*) from public.chat_projects p where p.user_id = p_user),
    'text_bytes', (select coalesce(sum(octet_length(k.text)), 0) from public.chat_chunks k where k.user_id = p_user),
    'by_platform', coalesce((select jsonb_object_agg(g.platform, jsonb_build_object('conversations', g.n, 'bytes', g.bytes))
                               from (select c.platform, count(*) as n, sum(c.body_bytes) as bytes
                                       from public.chats c where c.user_id = p_user group by c.platform) g), '{}'::jsonb));
$$;

revoke all on function public.cloud_chat_search(uuid, text, integer, text[], text[], timestamptz, timestamptz) from public, anon, authenticated;
revoke all on function public.cloud_chat_stats(uuid) from public, anon, authenticated;
grant execute on function public.cloud_chat_search(uuid, text, integer, text[], text[], timestamptz, timestamptz) to service_role;
grant execute on function public.cloud_chat_stats(uuid) to service_role;



-- ===========================================================================
-- T13. Importing and Recall (added in Phase 2 by lane G, coere-v2
--      apps/cloud/src/context and src/recall)
-- ===========================================================================

-- Added by thin v4 Phase 2 lane G (coere-v2 docs/design/v4-thin.md 5, 9.2,
-- 10). Three parts, all server only:
--
--   T13a. cloud_context_receipts: what a /context answer's send needs and
--         the strip does not send back (the AI, the chat, the options and
--         the lines each offered memory stood for, as ids and hashes; never
--         the draft or a line's text), kept 10 minutes under the SHA-256 of
--         the receipt, so a send that reaches another function instance
--         records exactly what was offered.
--   T13b. cloud_context_sends: a send that met a running build step waits
--         here until the next writer records it (the next send, or the
--         step). Ids, versions, counts and the block that went, which
--         Statistics counts and drops. At most 200 an account, a day.
--   T13c. Chat vectors for Recall and Library search: the pieces still
--         without a vector, writing vectors, and the nearest piece of each
--         chat to a query. Where pgvector is off they answer nothing.

-- T13a. Receipts.
create table if not exists public.cloud_context_receipts (
  receipt_sha text        primary key check (receipt_sha ~ '^[0-9a-f]{64}$'),
  user_id     uuid        not null references public.profiles (id) on delete cascade,
  entry       jsonb       not null check (octet_length(entry::text) <= 262144),
  expires_at  timestamptz not null
);

create index if not exists cloud_context_receipts_user_idx on public.cloud_context_receipts (user_id, expires_at);

-- T13b. Sends recorded later.
create table if not exists public.cloud_context_sends (
  id          bigint      generated always as identity primary key,
  user_id     uuid        not null references public.profiles (id) on delete cascade,
  send        jsonb       not null check (octet_length(send::text) <= 131072),
  created_at  timestamptz not null default now()
);

create index if not exists cloud_context_sends_user_idx on public.cloud_context_sends (user_id, id);

alter table public.cloud_context_receipts enable row level security;
alter table public.cloud_context_sends    enable row level security;
revoke all on public.cloud_context_receipts, public.cloud_context_sends from anon, authenticated;
grant select, insert, update, delete on public.cloud_context_receipts, public.cloud_context_sends to service_role;

-- Keeps a receipt, and drops the account's receipts past their time.
create or replace function public.cloud_receipt_put(p_user uuid, p_sha text, p_entry jsonb, p_until timestamptz)
returns void
language sql
security invoker
set search_path = ''
as $$
  delete from public.cloud_context_receipts where user_id = p_user and expires_at < now();
  insert into public.cloud_context_receipts (receipt_sha, user_id, entry, expires_at)
  values (p_sha, p_user, p_entry, least(p_until, now() + interval '10 minutes'))
  on conflict (receipt_sha) do nothing;
$$;

-- A receipt of this account that still lives, or null.
create or replace function public.cloud_receipt_get(p_user uuid, p_sha text, p_now timestamptz)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select r.entry from public.cloud_context_receipts r
   where r.receipt_sha = p_sha and r.user_id = p_user and r.expires_at > coalesce(p_now, now());
$$;

-- Queues a send, keeping the account's newest 200 of the last day.
create or replace function public.cloud_sends_push(p_user uuid, p_send jsonb)
returns void
language sql
security invoker
set search_path = ''
as $$
  delete from public.cloud_context_sends where user_id = p_user and created_at < now() - interval '1 day';
  insert into public.cloud_context_sends (user_id, send) values (p_user, p_send);
  delete from public.cloud_context_sends
   where user_id = p_user
     and id not in (select s.id from public.cloud_context_sends s where s.user_id = p_user order by s.id desc limit 200);
$$;

-- The account's waiting sends, oldest first.
create or replace function public.cloud_sends_waiting(p_user uuid, p_limit integer)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'send', s.send) order by s.id), '[]'::jsonb)
    from (select id, send from public.cloud_context_sends
           where user_id = p_user and created_at >= now() - interval '1 day'
           order by id limit least(greatest(coalesce(p_limit, 50), 1), 200)) s;
$$;

-- Drops recorded sends of this account.
create or replace function public.cloud_sends_done(p_user uuid, p_ids bigint[])
returns void
language sql
security invoker
set search_path = ''
as $$
  delete from public.cloud_context_sends where user_id = p_user and id = any (coalesce(p_ids, '{}'));
$$;

-- T13c. Chat vectors. The vector type lives in whichever schema pgvector
-- was made in (T1), so each function finds it on chat_chunks.embedding and
-- runs its query as dynamic SQL; with no such column it answers nothing.

-- Pieces of this account with no vector yet, oldest first.
create or replace function public.cloud_chunks_unembedded(p_user uuid, p_limit integer)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_out jsonb;
begin
  if not exists (select 1 from pg_catalog.pg_attribute a
                  where a.attrelid = 'public.chat_chunks'::regclass and a.attname = 'embedding' and not a.attisdropped) then
    return '[]'::jsonb;
  end if;
  execute $q$
    select coalesce(jsonb_agg(jsonb_build_object('id', k.id, 'text', k.text) order by k.id), '[]'::jsonb)
      from (select id, text from public.chat_chunks
             where user_id = $1 and embedding is null
             order by id limit least(greatest(coalesce($2, 64), 1), 256)) k
  $q$ into v_out using p_user, p_limit;
  return v_out;
end
$$;

-- Writes vectors ([{id, embedding: "[0.1,...]"}]) to pieces of this account.
create or replace function public.cloud_chunks_embed(p_user uuid, p_rows jsonb)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_vector text;
begin
  select n.nspname into v_vector
    from pg_catalog.pg_attribute a
    join pg_catalog.pg_type t on t.oid = a.atttypid
    join pg_catalog.pg_namespace n on n.oid = t.typnamespace
   where a.attrelid = 'public.chat_chunks'::regclass and a.attname = 'embedding' and not a.attisdropped;
  if v_vector is null or p_rows is null then
    return;
  end if;
  execute format($q$
    update public.chat_chunks k
       set embedding = (x.embedding)::%1$I.vector
      from jsonb_to_recordset($2) as x(id bigint, embedding text)
     where k.id = x.id and k.user_id = $1
  $q$, v_vector) using p_user, p_rows;
end
$$;

-- The nearest piece of each chat of this account to a query vector, best
-- first, under the Library search's filters. An exact scan of the
-- account's pieces: the shared HNSW index ranks every account's pieces
-- before the account filter, which would lose most of one account's.
create or replace function public.cloud_chat_near(
  p_user uuid, p_embedding text, p_limit integer, p_platforms text[], p_projects text[], p_from timestamptz, p_to timestamptz)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_vector text;
  v_out jsonb;
begin
  select n.nspname into v_vector
    from pg_catalog.pg_attribute a
    join pg_catalog.pg_type t on t.oid = a.atttypid
    join pg_catalog.pg_namespace n on n.oid = t.typnamespace
   where a.attrelid = 'public.chat_chunks'::regclass and a.attname = 'embedding' and not a.attisdropped;
  if v_vector is null or p_embedding is null then
    return '[]'::jsonb;
  end if;
  execute format($q$
    with scored as materialized (
      select k.id, k.chat_id, k.msg_start, k.msg_end, k.text,
             1 - (k.embedding operator(%1$I.<=>) ($1)::%1$I.vector) as score
        from public.chat_chunks k
        join public.chats c on c.id = k.chat_id and c.user_id = $2
       where k.user_id = $2 and k.embedding is not null
         and ($4 is null or c.platform = any ($4))
         and ($5 is null or c.project_id = any ($5))
         and ($6 is null or coalesce(c.site_updated_at, c.site_created_at, c.captured_at) between $6 and coalesce($7, 'infinity'))),
    best as (select distinct on (s.chat_id) s.* from scored s order by s.chat_id, s.score desc, s.id),
    top as (select * from best order by score desc, id limit least(greatest(coalesce($3, 8), 1), 100))
    select coalesce(jsonb_agg(jsonb_build_object(
             'chunk_id', t.id, 'chat_key', c.chat_key, 'msg_start', t.msg_start, 'msg_end', t.msg_end,
             'text', t.text, 'score', t.score) order by t.score desc, t.id), '[]'::jsonb)
      from top t join public.chats c on c.id = t.chat_id
  $q$, v_vector) into v_out using p_embedding, p_user, p_limit, p_platforms, p_projects, p_from, p_to;
  return v_out;
end
$$;

revoke all on function public.cloud_receipt_put(uuid, text, jsonb, timestamptz) from public, anon, authenticated;
revoke all on function public.cloud_receipt_get(uuid, text, timestamptz) from public, anon, authenticated;
revoke all on function public.cloud_sends_push(uuid, jsonb) from public, anon, authenticated;
revoke all on function public.cloud_sends_waiting(uuid, integer) from public, anon, authenticated;
revoke all on function public.cloud_sends_done(uuid, bigint[]) from public, anon, authenticated;
revoke all on function public.cloud_chunks_unembedded(uuid, integer) from public, anon, authenticated;
revoke all on function public.cloud_chunks_embed(uuid, jsonb) from public, anon, authenticated;
revoke all on function public.cloud_chat_near(uuid, text, integer, text[], text[], timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.cloud_receipt_put(uuid, text, jsonb, timestamptz) to service_role;
grant execute on function public.cloud_receipt_get(uuid, text, timestamptz) to service_role;
grant execute on function public.cloud_sends_push(uuid, jsonb) to service_role;
grant execute on function public.cloud_sends_waiting(uuid, integer) to service_role;
grant execute on function public.cloud_sends_done(uuid, bigint[]) to service_role;
grant execute on function public.cloud_chunks_unembedded(uuid, integer) to service_role;
grant execute on function public.cloud_chunks_embed(uuid, jsonb) to service_role;
grant execute on function public.cloud_chat_near(uuid, text, integer, text[], text[], timestamptz, timestamptz) to service_role;


-- ===========================================================================
-- T14. Builds (added in Phase 2 by lane F, coere-v2 apps/cloud/src/build)
-- ===========================================================================

-- The Memory page's live view (doc 8.7): the engine's events of a running
-- build (memory.work, memory.status, memory.build, memory.planning,
-- memory.changed, memory.built), read since a cursor by GET /build. Ids and
-- counts, and the chat title memory.work carries for the person's own page
-- (as 8.7 says); never in build_events. Server only, and forgotten a day
-- after it was written.
create table if not exists public.build_live_events (
  id      bigint      generated always as identity primary key,
  run_id  uuid        not null references public.build_runs (id) on delete cascade,
  user_id uuid        not null references public.profiles (id) on delete cascade,
  at      timestamptz not null default now(),
  event   jsonb       not null,

  constraint build_live_events_event_small check (octet_length(event::text) <= 16384)
);

create index if not exists build_live_events_user_idx on public.build_live_events (user_id, id);
create index if not exists build_live_events_run_idx on public.build_live_events (run_id);
create index if not exists build_live_events_at_idx on public.build_live_events (at);

-- A page's memory write that came while a build step held the account's
-- lease (doc 8.3, decided in Phase 2): the page answers from its own copy,
-- the method and its argument wait here, and the step applies them to its
-- own copy before its next save, then removes them. At most 200 wait per
-- account; forgotten a day after they were written.
create table if not exists public.memory_page_calls (
  id      bigint      generated always as identity primary key,
  user_id uuid        not null references public.profiles (id) on delete cascade,
  at      timestamptz not null default now(),
  method  text        not null,
  args    jsonb,

  constraint memory_page_calls_method_short check (method ~ '^[a-z][A-Za-z0-9_.]{0,63}$'),
  constraint memory_page_calls_args_small check (args is null or octet_length(args::text) <= 1048576)
);

create index if not exists memory_page_calls_user_idx on public.memory_page_calls (user_id, id);
create index if not exists memory_page_calls_at_idx on public.memory_page_calls (at);

alter table public.build_live_events enable row level security;
alter table public.memory_page_calls enable row level security;
revoke all on public.build_live_events, public.memory_page_calls from anon, authenticated;
grant select, insert, update, delete on public.build_live_events, public.memory_page_calls to service_role;

-- A page write for the running step. Answers its id, or null when 200
-- already wait (the page then answers `conflict`, as before).
create or replace function public.cloud_page_call_put(p_user uuid, p_method text, p_args jsonb)
returns bigint
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_id bigint;
begin
  if (select count(*) from public.memory_page_calls c where c.user_id = p_user) >= 200 then
    return null;
  end if;
  insert into public.memory_page_calls (user_id, method, args)
  values (p_user, p_method, p_args)
  returning id into v_id;
  return v_id;
end;
$$;

-- A step's live events, in order, for its own run only. Answers the last id
-- written, or null when the run is not the account's.
create or replace function public.cloud_live_put(p_user uuid, p_run uuid, p_events jsonb)
returns bigint
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_id bigint;
begin
  if not exists (select 1 from public.build_runs r where r.id = p_run and r.user_id = p_user) then
    return null;
  end if;
  insert into public.build_live_events (run_id, user_id, event)
  select p_run, p_user, e.value from jsonb_array_elements(p_events) with ordinality as e(value, n)
   order by e.n;
  select max(l.id) into v_id from public.build_live_events l where l.user_id = p_user;
  return v_id;
end;
$$;

-- The runs due a step (replaces T9g): a run that waits on a batch, a per
-- minute lane or coere.ai itself is looked at again after 2 minutes; one
-- that waits on the plan's limit or a hold, hourly, as T9g had for all.
create or replace function public.cloud_due_runs(p_limit integer)
returns table (user_id uuid, run_id uuid)
language sql
stable
security invoker
set search_path = ''
as $$
  select r.user_id, r.id
    from public.build_runs r
    left join public.account_leases l on l.user_id = r.user_id
   where (r.state in ('queued', 'running')
          or (r.state = 'waiting'
              and r.updated_at < now() - case when r.wait_reason in ('batch', 'rate_limited', 'unavailable')
                                              then interval '2 minutes' else interval '1 hour' end))
     and (l.until is null or l.until <= now())
   order by r.updated_at
   limit least(greatest(coalesce(p_limit, 0), 0), 500);
$$;

-- The daily upkeep (replaces T9i, same answer): also forgets live events and
-- page writes a day old.
create or replace function public.cloud_upkeep()
returns table (events integer, tickets integer, sessions integer)
language plpgsql
security invoker
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_events integer;
  v_tickets integer;
  v_sessions integer;
begin
  delete from public.build_events e where e.at < now() - interval '30 days';
  get diagnostics v_events = row_count;
  delete from public.app_tickets t where t.expires_at < now() - interval '1 day';
  get diagnostics v_tickets = row_count;
  delete from public.app_sessions s where s.expires_at < now() - interval '1 day';
  get diagnostics v_sessions = row_count;
  delete from public.build_live_events l where l.at < now() - interval '1 day';
  delete from public.memory_page_calls c where c.at < now() - interval '1 day';
  return query select v_events, v_tickets, v_sessions;
end;
$$;

-- Old memory versions (doc 9.1): objects under <user>/live/ in the memory
-- bucket that no memory_stores row points at and that are a day old. The
-- upkeep in apps/cloud removes them through Storage, which keeps the files
-- and the rows together. Read through dynamic SQL, so the function exists on
-- a database without Storage.
create or replace function public.cloud_old_memory_versions(p_limit integer)
returns table (path text)
language plpgsql
stable
security invoker
set search_path = ''
as $$
begin
  if to_regclass('storage.objects') is null then
    return;
  end if;
  return query execute
    'select o.name::text from storage.objects o
      where o.bucket_id = ''memory''
        and o.name ~ ''^[0-9a-f-]{36}/live/[0-9]+-[0-9]+\.db$''
        and o.created_at < now() - interval ''1 day''
        and not exists (select 1 from public.memory_stores m where m.path = o.name)
      order by o.created_at
      limit $1'
    using least(greatest(coalesce(p_limit, 0), 0), 1000);
end;
$$;

-- The daily call to apps/cloud's upkeep: the tick's address and secret from
-- Vault, as cloud_tick_post reads them, with the body {"upkeep": true}. It
-- answers not_configured, bad_url or posted.
create or replace function public.cloud_upkeep_post()
returns text
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_url text;
  v_secret text;
  v_net text;
begin
  select n.nspname into v_net
    from pg_catalog.pg_extension e join pg_catalog.pg_namespace n on n.oid = e.extnamespace
   where e.extname = 'pg_net';
  if v_net is null or to_regclass('vault.decrypted_secrets') is null then
    return 'not_configured';
  end if;
  execute 'select decrypted_secret from vault.decrypted_secrets where name = $1' into v_url using 'coere_cloud_tick_url';
  execute 'select decrypted_secret from vault.decrypted_secrets where name = $1' into v_secret using 'coere_cloud_tick_secret';
  if v_url is null or v_secret is null then
    return 'not_configured';
  end if;
  if v_url !~ '^https://[a-z0-9.-]+/api/v1/cloud/build/tick$' then
    return 'bad_url';
  end if;
  execute 'select net.http_post(url := $1, body := ''{"upkeep": true}''::jsonb, headers := jsonb_build_object(''content-type'', ''application/json'', ''authorization'', ''Bearer '' || $2), timeout_milliseconds := 10000)'
    using v_url, v_secret;
  return 'posted';
end;
$$;

revoke all on function public.cloud_page_call_put(uuid, text, jsonb) from public, anon, authenticated;
revoke all on function public.cloud_live_put(uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.cloud_due_runs(integer) from public, anon, authenticated;
revoke all on function public.cloud_upkeep() from public, anon, authenticated;
revoke all on function public.cloud_old_memory_versions(integer) from public, anon, authenticated;
revoke all on function public.cloud_upkeep_post() from public, anon, authenticated;
grant execute on function public.cloud_page_call_put(uuid, text, jsonb) to service_role;
grant execute on function public.cloud_live_put(uuid, uuid, jsonb) to service_role;
grant execute on function public.cloud_due_runs(integer) to service_role;
grant execute on function public.cloud_upkeep() to service_role;
grant execute on function public.cloud_old_memory_versions(integer) to service_role;
grant execute on function public.cloud_upkeep_post() to service_role;

-- apps/cloud's daily upkeep, after the database's own (T10's 03:17 UTC).
do $$
begin
  if to_regnamespace('cron') is null then
    return;
  end if;
  execute $sql$select cron.schedule('coere-cloud-upkeep-post', '23 3 * * *', 'select public.cloud_upkeep_post()')$sql$;
end
$$;


-- ===========================================================================
-- T15. Added in Phase 2 by lane I: security events, Reset memory, Builds
-- ===========================================================================

-- T15a. The cloud's security kinds (doc 11; docs/security.md 5). Written by
-- the site, never by apps/cloud:
--   cloud_rate_limited  the cloud's front door refused a call over a shared
--                       limit or a lane (src/lib/v1/cloud/door.ts);
--   cloud_bulk_read     one account's chat body reads passed a day's bound,
--                       or every account's together passed the fleet's;
--   frame_session       a device made a second frame session from an
--                       address none of its live sessions came from;
--   rules_refused       an extension reported that it refused a rules
--                       document (counted from its error reports).
-- No automatic block rule names any of them: the address is a person's.
insert into public.security_event_kinds (kind, suspicious) values
  ('cloud_rate_limited', true), ('cloud_bulk_read', true), ('frame_session', true), ('rules_refused', false)
on conflict (kind) do update set suspicious = excluded.suspicious;

-- T15b. Where a frame session came from, as the security log's keyed hash
-- of the address (16 hex characters), never the address itself.
alter table public.app_sessions add column if not exists ip_hash text;

do $$
begin
  if not exists (select 1 from pg_catalog.pg_constraint c
                  where c.conname = 'app_sessions_ip_hash_sane' and c.conrelid = 'public.app_sessions'::regclass) then
    alter table public.app_sessions
      add constraint app_sessions_ip_hash_sane check (ip_hash is null or ip_hash ~ '^[0-9a-f]{16}$');
  end if;
end
$$;

-- The front door calls this right after a ticket became a session. It
-- stamps the new session's address hash and answers true when the device
-- holds another live session and none of them came from this address:
-- the case doc 11 asks a frame_session event for. A session from an
-- address seen before, the first session, or no hash answers false.
create or replace function public.cloud_frame_session_note(p_session_sha text, p_ip_hash text)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_device uuid;
begin
  if p_ip_hash is null or p_ip_hash !~ '^[0-9a-f]{16}$' then
    return false;
  end if;
  update public.app_sessions s
     set ip_hash = p_ip_hash
   where s.session_sha = p_session_sha
     and s.expires_at > now()
  returning s.device_id into v_device;
  if v_device is null then
    return false;
  end if;
  return exists (select 1 from public.app_sessions o
                  where o.device_id = v_device and o.session_sha <> p_session_sha
                    and o.expires_at > now() and o.ip_hash is not null)
     and not exists (select 1 from public.app_sessions o
                      where o.device_id = v_device and o.session_sha <> p_session_sha
                        and o.expires_at > now() and o.ip_hash = p_ip_hash);
end;
$$;

revoke all on function public.cloud_frame_session_note(text, text) from public, anon, authenticated;
grant execute on function public.cloud_frame_session_note(text, text) to service_role;

-- T15c. Reset memory covers thin v4 (doc 12). This replaces file 16's
-- reset_account_memory (section M3) with the same steps and answers, plus,
-- in the same transaction: the live memory file's row goes
-- (memory_stores; the site removes `memory/<user id>/live/` after it), the
-- keyed calls of the cloud's builds go (cloud_call_replay: their key
-- secret lived in the memory file), a page's memory writes that wait for
-- a step go (memory_page_calls, T14), importing's waiting sends and
-- receipts go (cloud_context_sends and cloud_context_receipts, T13), an
-- active run stops with stop_class
-- `memory_reset` and its finish counted as seen (no finish screen for a
-- run the admin ended), and the lease moves its fence on and ends, so a
-- step under way saves nothing more. Chats, the library, past runs with
-- their steps and events, settings, spend and usage stay. Reset
-- everything (file 18) deletes the thin rows itself and is not changed.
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

  delete from public.memory_stores where user_id = p_user;
  delete from public.cloud_call_replay where user_id = p_user;
  delete from public.memory_page_calls where user_id = p_user;
  -- Importing's waiting sends and receipts (T13), each only where its table exists.
  if to_regclass('public.cloud_context_sends') is not null then
    execute 'delete from public.cloud_context_sends where user_id = $1' using p_user;
  end if;
  if to_regclass('public.cloud_context_receipts') is not null then
    execute 'delete from public.cloud_context_receipts where user_id = $1' using p_user;
  end if;
  update public.build_runs
     set state = 'stopped',
         wait_reason = null,
         stop_class = 'memory_reset',
         ended_at = now(),
         finish_seen_at = coalesce(finish_seen_at, now()),
         updated_at = now()
   where user_id = p_user
     and state in ('queued', 'running', 'waiting', 'paused');
  update public.account_leases
     set fence = fence + 1,
         until = least(until, now())
   where user_id = p_user;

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

-- T15d. The admin Builds tab's reads (doc 8.8; docs/admin.md, Dev). Counts,
-- states, classes and token counts only: never chat, memory or model text,
-- since build_events holds none.

-- The runs started since p_since, newest first, at most p_limit (1 to 500),
-- with the account's username, the steps taken and the run's events by
-- class ({"max_tokens": 12, ...}; a null class counts as "ok").
create or replace function public.admin_build_runs(p_since timestamptz, p_limit integer default 200)
returns table (
  id uuid, user_id uuid, username text, kind text, state text, wait_reason text, stop_class text,
  chats integer, jobs_planned integer, jobs_done integer, jobs_failed integer, jobs_refused integer,
  memories_added integer, cost_micros bigint, steps integer, classes jsonb,
  started_at timestamptz, ended_at timestamptz, updated_at timestamptz
)
language sql
stable
security invoker
set search_path = ''
as $$
  select r.id, r.user_id, p.username, r.kind, r.state, r.wait_reason, r.stop_class,
         r.chats, r.jobs_planned, r.jobs_done, r.jobs_failed, r.jobs_refused,
         r.memories_added, r.cost_micros,
         (select count(*)::int from public.build_steps s where s.run_id = r.id),
         coalesce((select jsonb_object_agg(c.k, c.n) from (
                     select coalesce(e.class, 'ok') as k, count(*)::int as n
                       from public.build_events e where e.run_id = r.id
                      group by 1) c), '{}'::jsonb),
         r.started_at, r.ended_at, r.updated_at
    from public.build_runs r
    left join public.profiles p on p.id = r.user_id
   where r.started_at >= p_since
   order by r.started_at desc
   limit greatest(1, least(coalesce(p_limit, 200), 500));
$$;

-- One run's steps in order, and its events grouped by job kind, stage,
-- class and stop reason, with how many, the statuses seen, and the output
-- tokens (most and average), most first.
create or replace function public.admin_build_run(p_run uuid)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select jsonb_build_object(
    'steps', coalesce((select jsonb_agg(jsonb_build_object(
                 'seq', s.seq, 'startedAt', s.started_at, 'endedAt', s.ended_at,
                 'jobsDone', s.jobs_done, 'jobsFailed', s.jobs_failed, 'calls', s.calls,
                 'costMicros', s.cost_micros, 'endReason', s.end_reason) order by s.seq)
               from public.build_steps s where s.run_id = p_run), '[]'::jsonb),
    'events', coalesce((select jsonb_agg(g order by (g->>'n')::int desc) from (
                 select jsonb_build_object(
                   'jobKind', e.job_kind, 'stage', e.stage, 'class', e.class, 'stopReason', e.stop_reason,
                   'n', count(*)::int,
                   'statuses', coalesce(jsonb_agg(distinct e.status) filter (where e.status is not null), '[]'::jsonb),
                   'maxOutputTokens', max(e.output_tokens),
                   'avgOutputTokens', round(avg(e.output_tokens))::int,
                   'firstAt', min(e.at), 'lastAt', max(e.at)) as g
                   from public.build_events e where e.run_id = p_run
                  group by e.job_kind, e.stage, e.class, e.stop_reason) x), '[]'::jsonb));
$$;

-- The tab's tiles over runs started since p_since: how many, their cost,
-- the memories they added, the runs active now, and the runs that cost
-- money and saved no memory (ended or not).
create or replace function public.admin_build_summary(p_since timestamptz)
returns table (runs integer, active integer, cost_micros bigint, memories integer, costly_empty integer, failed integer)
language sql
stable
security invoker
set search_path = ''
as $$
  select count(*)::int,
         (count(*) filter (where r.state in ('queued', 'running', 'waiting', 'paused')))::int,
         coalesce(sum(r.cost_micros), 0)::bigint,
         coalesce(sum(r.memories_added), 0)::int,
         (count(*) filter (where r.cost_micros > 0 and r.memories_added = 0
                             and r.state not in ('queued', 'running', 'waiting', 'paused')))::int,
         (count(*) filter (where r.state = 'failed'))::int
    from public.build_runs r
   where r.started_at >= p_since;
$$;

revoke all on function public.admin_build_runs(timestamptz, integer) from public, anon, authenticated;
revoke all on function public.admin_build_run(uuid) from public, anon, authenticated;
revoke all on function public.admin_build_summary(timestamptz) from public, anon, authenticated;
grant execute on function public.admin_build_runs(timestamptz, integer) to service_role;
grant execute on function public.admin_build_run(uuid) to service_role;
grant execute on function public.admin_build_summary(timestamptz) to service_role;


-- ===========================================================================
-- T10. The pg_cron jobs
-- ===========================================================================

-- cron.schedule replaces a job of the same name, so a rerun keeps one of
-- each. The upkeep runs at 03:17 UTC, off the hour most jobs take.
do $$
begin
  if to_regnamespace('cron') is null then
    return;
  end if;
  execute $sql$select cron.schedule('coere-cloud-tick', '* * * * *', 'select public.cloud_tick_post()')$sql$;
  execute $sql$select cron.schedule('coere-cloud-upkeep', '17 3 * * *', 'select public.cloud_upkeep()')$sql$;
end
$$;

-- PostgREST reads the new tables and functions at once.
notify pgrst, 'reload schema';

-- ===========================================================================
-- END migration 20261213000000_thin_v4
-- ===========================================================================
