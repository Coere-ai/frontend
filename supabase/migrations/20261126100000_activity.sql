-- Coere: activity counts for the admin view, the usage statistics choice and
-- retention.
--
-- Runs after 20261125000000_proxy_settle.sql. It touches none of the objects
-- of 20261126000000_call_replay.sql, so the two run in either order. Paste
-- into the Supabase SQL editor and run, before the site that calls it
-- deploys. Safe to run again: a second run changes nothing. `npm run
-- db:check` runs every migration twice against a local Postgres and tests
-- what this builds (scripts/db/checks-activity.mjs).
--
-- What it adds (docs/accounts.md 6.7, 8.9, 15):
--
--   * profiles.share_usage, on by default, and share_usage_at, when the
--     person last changed it. While it is off, the feature counts of POST
--     /api/v1/events are neither stored nor added anywhere. Billing metering
--     (usage_events and its rollups) is not a feature count and stays for
--     everyone. A sign up whose user_metadata says share_usage false (the
--     site sends it with Sec-GPC: 1) starts off.
--   * app_events.ai, used_at and tokens_sent. ai is the AI a count is about:
--     one of the nine platform ids, 'other' for any other value, '' when the
--     extension sent none. used_at is the UTC hour the use happened, floored
--     and held to the last 7 days. tokens_sent is the tokens a context import
--     or a transfer put into a chat.
--   * Rollups kept in the same transaction as the event, so no admin reader
--     scans raw rows: activity_hourly and activity_daily for the product (no
--     foreign key, so a deleted account's numbers stay in their hours),
--     activity_daily_user and activity_user_hours for one person (gone with
--     the account), and three new user_totals columns.
--   * ai_hourly: metered calls per UTC hour and model, kept by a trigger on
--     usage_events, for everyone (it is billing).
--   * active_counts: how many accounts were seen in each UTC hour, day, week
--     and month, kept by a trigger on profiles.last_seen_at. Numbers only, no
--     row per person. device_auth writes last_seen_at at most every 5
--     minutes, so an account whose only calls in an hour came within 5
--     minutes of a call in the hour before is missed in that hour.
--   * Admin readers, security invoker and for the server only, like
--     admin_usage_by_model. Every range is held to 400 days.
--   * purge_expired(p_limit): raw site analytics, feature counts and
--     security records, and the per person rollups, go after 25 months, in
--     bounded batches. usage_events stays, as billing.
--   * Site analytics minimisation: a visit row keeps no user agent and its
--     coordinates to 1 decimal, existing rows included.
--
-- Counts, ids and fixed enums only. Never chat text, titles, memory text,
-- queries, chat URLs, host names, keys or a memory section category.


-- The usage statistics choice -----------------------------------------------

alter table public.profiles add column if not exists share_usage boolean not null default true;
alter table public.profiles add column if not exists share_usage_at timestamptz;

-- The person reads their own choice the way they read the other switches.
-- Changing it goes through the server, as for the memory switches.
grant select (share_usage, share_usage_at) on public.profiles to authenticated;

-- Last active, for the active account tiles and the per person sort.
create index if not exists profiles_last_seen_idx on public.profiles (last_seen_at desc nulls last, id desc);

-- A sign up made with Global Privacy Control on starts with usage statistics
-- off: the site puts share_usage false in the new user's metadata. It reads
-- auth.users, so it runs as its owner, as handle_new_user does.
create or replace function public.share_usage_default()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from auth.users u where u.id = new.id and u.raw_user_meta_data ->> 'share_usage' = 'false') then
    new.share_usage := false;
    new.share_usage_at := now();
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_share_usage_default on public.profiles;
create trigger profiles_share_usage_default
  before insert on public.profiles
  for each row execute function public.share_usage_default();


-- Feature counts: the new fields -------------------------------------------

alter table public.app_events add column if not exists ai text not null default '';
alter table public.app_events add column if not exists used_at timestamptz;
alter table public.app_events add column if not exists tokens_sent bigint not null default 0;

-- Added once, so a rerun does not check every stored row again.
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'app_events_ai_known' and conrelid = 'public.app_events'::regclass) then
    alter table public.app_events add constraint app_events_ai_known check (ai in (
      '', 'chatgpt', 'claude', 'gemini', 'deepseek', 'kimi', 'perplexity', 'grok', 'copilot', 'meta_ai', 'other'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'app_events_sent_sane' and conrelid = 'public.app_events'::regclass) then
    alter table public.app_events add constraint app_events_sent_sane check (tokens_sent between 0 and 100000000);
  end if;
end;
$$;

alter table public.user_totals add column if not exists chats_saved bigint not null default 0;
alter table public.user_totals add column if not exists memory_sent bigint not null default 0;
alter table public.user_totals add column if not exists tokens_sent bigint not null default 0;

-- The per person table sorts by each, a page at a time.
create index if not exists user_totals_chats_idx  on public.user_totals (chats_saved desc, user_id desc);
create index if not exists user_totals_tokens_idx on public.user_totals (tokens_sent desc, user_id desc);
create index if not exists user_totals_cost_idx   on public.user_totals (cost_micros desc, user_id desc);


-- Rollups -------------------------------------------------------------------

-- The product's feature counts per UTC hour of use, kind and AI.
create table if not exists public.activity_hourly (
  hour         timestamptz not null,
  kind         text        not null,
  ai           text        not null default '',
  uses         bigint      not null default 0,
  tokens_saved bigint      not null default 0,
  tokens_sent  bigint      not null default 0,
  primary key (hour, kind, ai)
);

-- The same per UTC day, so a year reads 365 days of rows, not 8,760 hours.
create table if not exists public.activity_daily (
  day          date        not null,
  kind         text        not null,
  ai           text        not null default '',
  uses         bigint      not null default 0,
  tokens_saved bigint      not null default 0,
  tokens_sent  bigint      not null default 0,
  primary key (day, kind, ai)
);

-- One person's feature counts per UTC day, kind and AI, kept only while they
-- share usage statistics, and gone with the account.
create table if not exists public.activity_daily_user (
  user_id      uuid        not null references public.profiles (id) on delete cascade,
  day          date        not null,
  kind         text        not null,
  ai           text        not null default '',
  uses         bigint      not null default 0,
  tokens_saved bigint      not null default 0,
  tokens_sent  bigint      not null default 0,
  primary key (user_id, day, kind, ai)
);

-- One person's week as a grid of UTC hours, per month: dow 0 is Sunday. At
-- most 168 rows a person a month, so a person's peak times read a few rows.
create table if not exists public.activity_user_hours (
  user_id     uuid     not null references public.profiles (id) on delete cascade,
  month       date     not null,
  dow         smallint not null,
  hour        smallint not null,
  uses        bigint   not null default 0,
  chats_saved bigint   not null default 0,
  memory_sent bigint   not null default 0,
  tokens_sent bigint   not null default 0,
  primary key (user_id, month, dow, hour),
  constraint activity_user_hours_cell check (dow between 0 and 6 and hour between 0 and 23)
);

-- Metered calls per UTC hour and model. Billing, so everyone's calls count.
create table if not exists public.ai_hourly (
  hour               timestamptz not null,
  model              text        not null default '',
  requests           bigint      not null default 0,
  input_tokens       bigint      not null default 0,
  output_tokens      bigint      not null default 0,
  cache_write_tokens bigint      not null default 0,
  cache_read_tokens  bigint      not null default 0,
  cost_micros        bigint      not null default 0,
  primary key (hour, model)
);

-- How many accounts were seen in each UTC hour, day, week (from Monday) and
-- month. A number per bucket, never a row per person.
create table if not exists public.active_counts (
  grain    text        not null,
  at       timestamptz not null,
  accounts bigint      not null default 0,
  primary key (grain, at),
  constraint active_counts_grain_known check (grain in ('hour', 'day', 'week', 'month'))
);

create index if not exists activity_daily_user_day_idx  on public.activity_daily_user (day);
create index if not exists activity_user_hours_month_idx on public.activity_user_hours (month);

alter table public.activity_hourly     enable row level security;
alter table public.activity_daily      enable row level security;
alter table public.activity_daily_user enable row level security;
alter table public.activity_user_hours enable row level security;
alter table public.ai_hourly           enable row level security;
alter table public.active_counts       enable row level security;

revoke all on public.activity_hourly, public.activity_daily, public.activity_daily_user,
  public.activity_user_hours, public.ai_hourly, public.active_counts
from anon, authenticated;

grant select, insert, update, delete on public.activity_hourly, public.activity_daily, public.activity_daily_user,
  public.activity_user_hours, public.ai_hourly, public.active_counts
to service_role;


-- The AI a count names, as stored: a platform id, 'other', or '' for none.
create or replace function public.activity_ai(p_ai text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_ai is null or p_ai = '' then ''
    when p_ai in ('chatgpt', 'claude', 'gemini', 'deepseek', 'kimi', 'perplexity', 'grok', 'copilot', 'meta_ai') then p_ai
    else 'other'
  end;
$$;

-- The UTC hour a count happened in: the hour it names, floored, held between
-- 7 days ago and now. A missing or malformed hour is the hour it arrives.
create or replace function public.activity_hour(p_hour text)
returns timestamptz
language sql
stable
set search_path = ''
as $$
  select greatest(
           least(
             coalesce(
               case when p_hour ~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,6})?)?Z$'
                    then date_trunc('hour', p_hour::timestamptz at time zone 'utc') at time zone 'utc' end,
               date_trunc('hour', now() at time zone 'utc') at time zone 'utc'),
             date_trunc('hour', now() at time zone 'utc') at time zone 'utc'),
           date_trunc('hour', now() at time zone 'utc') at time zone 'utc' - interval '7 days');
$$;


-- Stores one batch of feature counts and adds it to every rollup in the same
-- transaction. An entry is {kind, count, tokensSaved?, ai?, hour?,
-- tokensSent?}; tokensSaved and tokensSent count only on context_import and
-- transfer. The first memory_built marks the free first build done, which is
-- billing, so it happens whatever the person chose. Past that, when the
-- person has usage statistics off, nothing is stored or added anywhere.
create or replace function public.record_app_events(p_user uuid, p_device uuid, p_events jsonb)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_day         date := (now() at time zone 'utc')::date;
  v_share       boolean := true;
  v_org         uuid;
  v_imports     bigint;
  v_transfers   bigint;
  v_extractions bigint;
  v_cori        bigint;
  v_actions     bigint;
  v_saved       bigint;
  v_builds      bigint;
  v_chats       bigint;
  v_sent        bigint;
begin
  if p_events is null or jsonb_typeof(p_events) <> 'array' or jsonb_array_length(p_events) = 0 then
    return;
  end if;

  select coalesce(sum(e.count) filter (where e.kind = 'memory_built'), 0) into v_builds
    from jsonb_to_recordset(p_events) as e(kind text, count integer);
  if p_user is not null and v_builds > 0 then
    update public.profiles p
       set first_build_at = now(),
           first_build_mark_micros = coalesce((select ut.cost_micros from public.user_totals ut where ut.user_id = p_user), 0)
     where p.id = p_user and p.first_build_at is null;
  end if;

  if p_user is not null then
    select coalesce(p.share_usage, true) into v_share from public.profiles p where p.id = p_user;
    if not coalesce(v_share, true) then
      return;
    end if;
  end if;

  -- One statement: the batch is parsed once, stored, and added to each
  -- rollup. Entries that land on one key (two unknown AIs both read 'other')
  -- are summed first, since one upsert may not touch a row twice.
  with batch as (
    select e.kind, e.count,
           case when e.kind in ('context_import', 'transfer')
                then least(greatest(coalesce(e."tokensSaved", 0), 0), 100000000) else 0 end as saved,
           case when e.kind in ('context_import', 'transfer')
                then least(greatest(coalesce(e."tokensSent", 0), 0), 100000000) else 0 end as sent,
           public.activity_ai(e.ai) as ai,
           public.activity_hour(e.hour) as used_at
      from jsonb_to_recordset(p_events) as e(kind text, count integer, "tokensSaved" bigint, "tokensSent" bigint, ai text, hour text)
  ), stored as (
    insert into public.app_events (user_id, device_id, kind, count, tokens_saved, ai, used_at, tokens_sent)
    select p_user, p_device, b.kind, b.count, b.saved, b.ai, b.used_at, b.sent from batch b
  ), hourly as (
    insert into public.activity_hourly as t (hour, kind, ai, uses, tokens_saved, tokens_sent)
    select b.used_at, b.kind, b.ai, sum(b.count), sum(b.saved), sum(b.sent) from batch b group by 1, 2, 3
    on conflict (hour, kind, ai) do update
      set uses = t.uses + excluded.uses, tokens_saved = t.tokens_saved + excluded.tokens_saved,
          tokens_sent = t.tokens_sent + excluded.tokens_sent
  ), daily as (
    insert into public.activity_daily as t (day, kind, ai, uses, tokens_saved, tokens_sent)
    select (b.used_at at time zone 'utc')::date, b.kind, b.ai, sum(b.count), sum(b.saved), sum(b.sent) from batch b group by 1, 2, 3
    on conflict (day, kind, ai) do update
      set uses = t.uses + excluded.uses, tokens_saved = t.tokens_saved + excluded.tokens_saved,
          tokens_sent = t.tokens_sent + excluded.tokens_sent
  ), user_daily as (
    insert into public.activity_daily_user as t (user_id, day, kind, ai, uses, tokens_saved, tokens_sent)
    select p_user, (b.used_at at time zone 'utc')::date, b.kind, b.ai, sum(b.count), sum(b.saved), sum(b.sent)
      from batch b where p_user is not null group by 2, 3, 4
    on conflict (user_id, day, kind, ai) do update
      set uses = t.uses + excluded.uses, tokens_saved = t.tokens_saved + excluded.tokens_saved,
          tokens_sent = t.tokens_sent + excluded.tokens_sent
  ), user_hours as (
    insert into public.activity_user_hours as t (user_id, month, dow, hour, uses, chats_saved, memory_sent, tokens_sent)
    select p_user,
           date_trunc('month', b.used_at at time zone 'utc')::date,
           extract(dow from b.used_at at time zone 'utc')::smallint,
           extract(hour from b.used_at at time zone 'utc')::smallint,
           sum(b.count),
           coalesce(sum(b.count) filter (where b.kind = 'extract_chat'), 0),
           coalesce(sum(b.count) filter (where b.kind in ('context_import', 'transfer')), 0),
           sum(b.sent)
      from batch b where p_user is not null group by 2, 3, 4
    on conflict (user_id, month, dow, hour) do update
      set uses = t.uses + excluded.uses, chats_saved = t.chats_saved + excluded.chats_saved,
          memory_sent = t.memory_sent + excluded.memory_sent, tokens_sent = t.tokens_sent + excluded.tokens_sent
  )
  select coalesce(sum(b.count) filter (where b.kind = 'context_import'), 0),
         coalesce(sum(b.count) filter (where b.kind = 'transfer'), 0),
         coalesce(sum(b.count) filter (where b.kind in ('extract_chat', 'extract_all')), 0),
         coalesce(sum(b.count) filter (where b.kind = 'cori_chat'), 0),
         coalesce(sum(b.count) filter (where b.kind in ('action_run', 'rewrite', 'voice')), 0),
         coalesce(sum(b.saved), 0),
         coalesce(sum(b.count) filter (where b.kind = 'extract_chat'), 0),
         coalesce(sum(b.sent), 0)
    into v_imports, v_transfers, v_extractions, v_cori, v_actions, v_saved, v_chats, v_sent
    from batch b;

  if p_user is not null then
    insert into public.user_totals as t
      (user_id, context_imports, transfers, extractions, cori_chats, action_runs, tokens_saved,
       chats_saved, memory_sent, tokens_sent)
    values (p_user, v_imports, v_transfers, v_extractions, v_cori, v_actions, v_saved,
            v_chats, v_imports + v_transfers, v_sent)
    on conflict (user_id) do update
      set context_imports = t.context_imports + excluded.context_imports,
          transfers       = t.transfers + excluded.transfers,
          extractions     = t.extractions + excluded.extractions,
          cori_chats      = t.cori_chats + excluded.cori_chats,
          action_runs     = t.action_runs + excluded.action_runs,
          tokens_saved    = t.tokens_saved + excluded.tokens_saved,
          chats_saved     = t.chats_saved + excluded.chats_saved,
          memory_sent     = t.memory_sent + excluded.memory_sent,
          tokens_sent     = t.tokens_sent + excluded.tokens_sent,
          updated_at      = now();

    select m.org_id into v_org from public.org_members m where m.user_id = p_user;
    if v_org is not null then
      insert into public.org_totals as t
        (org_id, context_imports, transfers, extractions, cori_chats, action_runs, tokens_saved)
      values (v_org, v_imports, v_transfers, v_extractions, v_cori, v_actions, v_saved)
      on conflict (org_id) do update
        set context_imports = t.context_imports + excluded.context_imports,
            transfers       = t.transfers + excluded.transfers,
            extractions     = t.extractions + excluded.extractions,
            cori_chats      = t.cori_chats + excluded.cori_chats,
            action_runs     = t.action_runs + excluded.action_runs,
            tokens_saved    = t.tokens_saved + excluded.tokens_saved,
            updated_at      = now();
    end if;
  end if;

  insert into public.daily_totals as t
    (day, context_imports, transfers, extractions, cori_chats, action_runs, tokens_saved)
  values (v_day, v_imports, v_transfers, v_extractions, v_cori, v_actions, v_saved)
  on conflict (day) do update
    set context_imports = t.context_imports + excluded.context_imports,
        transfers       = t.transfers + excluded.transfers,
        extractions     = t.extractions + excluded.extractions,
        cori_chats      = t.cori_chats + excluded.cori_chats,
        action_runs     = t.action_runs + excluded.action_runs,
        tokens_saved    = t.tokens_saved + excluded.tokens_saved,
        updated_at      = now();
end;
$$;

-- record_app_events, with each entry clamped to what the account has left
-- today across all its devices: p_day_count per kind, however many entries
-- (one per AI and hour) the kind comes in, and p_day_saved tokens saved and
-- p_day_sent tokens sent in all. An entry with nothing left is dropped.
-- Calls of one account take turns, so two at once cannot both spend the same
-- room. A call with no account is bounded by the batch alone.
create or replace function public.record_app_events_capped(
  p_user uuid, p_device uuid, p_events jsonb, p_day_count integer, p_day_saved bigint, p_day_sent bigint
) returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_since timestamptz := date_trunc('day', now() at time zone 'utc') at time zone 'utc';
  v_used  jsonb := '{}'::jsonb;
  v_saved bigint := 0;
  v_sent  bigint := 0;
  v_out   jsonb := '[]'::jsonb;
  v_kind  text;
  v_count integer;
  v_keep  bigint;
  v_item  jsonb;
  e       record;
begin
  if p_events is null or jsonb_typeof(p_events) <> 'array' or jsonb_array_length(p_events) = 0 then
    return;
  end if;
  if p_user is not null then
    perform pg_advisory_xact_lock(hashtextextended('app_events:' || p_user::text, 0));
    select coalesce(jsonb_object_agg(s.kind, s.n), '{}'::jsonb), coalesce(sum(s.saved), 0), coalesce(sum(s.sent), 0)
      into v_used, v_saved, v_sent
      from (select a.kind, sum(a.count) as n, sum(a.tokens_saved) as saved, sum(a.tokens_sent) as sent
              from public.app_events a
             where a.user_id = p_user and a.created_at >= v_since
             group by a.kind) s;
  end if;
  v_saved := greatest(coalesce(p_day_saved, 0) - v_saved, 0);
  v_sent  := greatest(coalesce(p_day_sent, 0) - v_sent, 0);

  for e in
    select x.kind, x.count, x."tokensSaved" as saved, x."tokensSent" as sent, x.ai, x.hour
      from jsonb_to_recordset(p_events) as x(kind text, count integer, "tokensSaved" bigint, "tokensSent" bigint, ai text, hour text)
  loop
    v_kind := coalesce(e.kind, '');
    v_count := least(greatest(coalesce(e.count, 0), 0),
                     greatest(coalesce(p_day_count, 0) - coalesce((v_used ->> v_kind)::bigint, 0), 0))::integer;
    continue when v_count < 1;
    v_used := v_used || jsonb_build_object(v_kind, coalesce((v_used ->> v_kind)::bigint, 0) + v_count);
    v_item := jsonb_build_object('kind', e.kind, 'count', v_count);
    if e.ai is not null then v_item := v_item || jsonb_build_object('ai', e.ai); end if;
    if e.hour is not null then v_item := v_item || jsonb_build_object('hour', e.hour); end if;
    if e.saved is not null then
      v_keep := least(greatest(e.saved, 0), v_saved);
      v_saved := v_saved - v_keep;
      v_item := v_item || jsonb_build_object('tokensSaved', v_keep);
    end if;
    if e.sent is not null then
      v_keep := least(greatest(e.sent, 0), v_sent);
      v_sent := v_sent - v_keep;
      v_item := v_item || jsonb_build_object('tokensSent', v_keep);
    end if;
    v_out := v_out || jsonb_build_array(v_item);
  end loop;

  perform public.record_app_events(p_user, p_device, v_out);
end;
$$;

-- The five argument form a site from before this migration calls: the same
-- rules, with tokens sent held to 200,000,000 a day.
create or replace function public.record_app_events_capped(
  p_user uuid, p_device uuid, p_events jsonb, p_day_count integer, p_day_saved bigint
) returns void
language sql
security invoker
set search_path = ''
as $$
  select public.record_app_events_capped(p_user, p_device, p_events, p_day_count, p_day_saved, 200000000::bigint);
$$;


-- Rollups kept by triggers ----------------------------------------------------

-- Each metered call into its UTC hour and model.
create or replace function public.count_ai_hour()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  insert into public.ai_hourly as t
    (hour, model, requests, input_tokens, output_tokens, cache_write_tokens, cache_read_tokens, cost_micros)
  values (date_trunc('hour', new.created_at at time zone 'utc') at time zone 'utc', coalesce(left(new.model, 64), ''), 1,
          new.input_tokens, new.output_tokens, new.cache_write_tokens, new.cache_read_tokens, new.cost_micros)
  on conflict (hour, model) do update
    set requests           = t.requests + 1,
        input_tokens       = t.input_tokens + excluded.input_tokens,
        output_tokens      = t.output_tokens + excluded.output_tokens,
        cache_write_tokens = t.cache_write_tokens + excluded.cache_write_tokens,
        cache_read_tokens  = t.cache_read_tokens + excluded.cache_read_tokens,
        cost_micros        = t.cost_micros + excluded.cost_micros;
  return null;
end;
$$;

-- An account counts once in each hour, day, week and month it was seen in:
-- last_seen_at only moves forward, so a bucket counts the account when the
-- value before was earlier than the bucket's start. Runs as its owner, so a
-- write of last_seen_at from any role is counted.
create or replace function public.count_active()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old   timestamptz := case when tg_op = 'UPDATE' then old.last_seen_at end;
  v_grain text;
  v_at    timestamptz;
begin
  if new.last_seen_at is null or (v_old is not null and new.last_seen_at <= v_old) then
    return null;
  end if;
  foreach v_grain in array array['hour', 'day', 'week', 'month'] loop
    v_at := date_trunc(v_grain, new.last_seen_at at time zone 'utc') at time zone 'utc';
    if v_old is null or v_old < v_at then
      insert into public.active_counts as t (grain, at, accounts) values (v_grain, v_at, 1)
      on conflict (grain, at) do update set accounts = t.accounts + 1;
    end if;
  end loop;
  return null;
end;
$$;

-- The history from before this migration, once, under locks so a call that
-- lands meanwhile is counted by its trigger or here, never both. Feature
-- counts already stored have no used_at: they go into the rollups at the
-- hour they arrived, and used_at marks them done, so a rerun adds nothing.
do $$
begin
  -- The trigger on usage_events is made here and nowhere before, so its
  -- absence means this is the first run.
  if not exists (select 1 from pg_trigger where tgname = 'usage_events_ai_hour' and tgrelid = 'public.usage_events'::regclass) then
    lock table public.usage_events, public.profiles in share row exclusive mode;

    create trigger usage_events_ai_hour after insert on public.usage_events
      for each row execute function public.count_ai_hour();
    drop trigger if exists profiles_count_active on public.profiles;
    create trigger profiles_count_active after insert or update of last_seen_at on public.profiles
      for each row execute function public.count_active();

    insert into public.ai_hourly as t
      (hour, model, requests, input_tokens, output_tokens, cache_write_tokens, cache_read_tokens, cost_micros)
    select date_trunc('hour', u.created_at at time zone 'utc') at time zone 'utc', coalesce(left(u.model, 64), ''), count(*),
           sum(u.input_tokens), sum(u.output_tokens), sum(u.cache_write_tokens), sum(u.cache_read_tokens), sum(u.cost_micros)
      from public.usage_events u group by 1, 2
    on conflict (hour, model) do update
      set requests = t.requests + excluded.requests, input_tokens = t.input_tokens + excluded.input_tokens,
          output_tokens = t.output_tokens + excluded.output_tokens,
          cache_write_tokens = t.cache_write_tokens + excluded.cache_write_tokens,
          cache_read_tokens = t.cache_read_tokens + excluded.cache_read_tokens,
          cost_micros = t.cost_micros + excluded.cost_micros;

    -- Each account's last sighting is the one point of its history known.
    insert into public.active_counts as t (grain, at, accounts)
    select g.grain, date_trunc(g.grain, p.last_seen_at at time zone 'utc') at time zone 'utc', count(*)
      from public.profiles p cross join (values ('hour'), ('day'), ('week'), ('month')) as g(grain)
     where p.last_seen_at is not null group by 1, 2
    on conflict (grain, at) do update set accounts = t.accounts + excluded.accounts;

    update public.user_totals set memory_sent = context_imports + transfers where memory_sent = 0;
  end if;
end;
$$;

-- On every later run, the same triggers.
create or replace trigger usage_events_ai_hour after insert on public.usage_events
  for each row execute function public.count_ai_hour();
create or replace trigger profiles_count_active after insert or update of last_seen_at on public.profiles
  for each row execute function public.count_active();

do $$
begin
  lock table public.app_events in share row exclusive mode;
  if exists (select 1 from public.app_events where used_at is null) then
    insert into public.activity_hourly as t (hour, kind, ai, uses, tokens_saved, tokens_sent)
    select date_trunc('hour', a.created_at at time zone 'utc') at time zone 'utc', a.kind, a.ai, sum(a.count), sum(a.tokens_saved), sum(a.tokens_sent)
      from public.app_events a where a.used_at is null group by 1, 2, 3
    on conflict (hour, kind, ai) do update
      set uses = t.uses + excluded.uses, tokens_saved = t.tokens_saved + excluded.tokens_saved, tokens_sent = t.tokens_sent + excluded.tokens_sent;
    insert into public.activity_daily as t (day, kind, ai, uses, tokens_saved, tokens_sent)
    select (a.created_at at time zone 'utc')::date, a.kind, a.ai, sum(a.count), sum(a.tokens_saved), sum(a.tokens_sent)
      from public.app_events a where a.used_at is null group by 1, 2, 3
    on conflict (day, kind, ai) do update
      set uses = t.uses + excluded.uses, tokens_saved = t.tokens_saved + excluded.tokens_saved, tokens_sent = t.tokens_sent + excluded.tokens_sent;
    insert into public.activity_daily_user as t (user_id, day, kind, ai, uses, tokens_saved, tokens_sent)
    select a.user_id, (a.created_at at time zone 'utc')::date, a.kind, a.ai, sum(a.count), sum(a.tokens_saved), sum(a.tokens_sent)
      from public.app_events a join public.profiles p on p.id = a.user_id
     where a.used_at is null and p.share_usage group by 1, 2, 3, 4
    on conflict (user_id, day, kind, ai) do update
      set uses = t.uses + excluded.uses, tokens_saved = t.tokens_saved + excluded.tokens_saved, tokens_sent = t.tokens_sent + excluded.tokens_sent;
    insert into public.activity_user_hours as t (user_id, month, dow, hour, uses, chats_saved, memory_sent, tokens_sent)
    select a.user_id, date_trunc('month', a.created_at at time zone 'utc')::date,
           extract(dow from a.created_at at time zone 'utc')::smallint, extract(hour from a.created_at at time zone 'utc')::smallint,
           sum(a.count), coalesce(sum(a.count) filter (where a.kind = 'extract_chat'), 0),
           coalesce(sum(a.count) filter (where a.kind in ('context_import', 'transfer')), 0), sum(a.tokens_sent)
      from public.app_events a join public.profiles p on p.id = a.user_id
     where a.used_at is null and p.share_usage group by 1, 2, 3, 4
    on conflict (user_id, month, dow, hour) do update
      set uses = t.uses + excluded.uses, chats_saved = t.chats_saved + excluded.chats_saved,
          memory_sent = t.memory_sent + excluded.memory_sent, tokens_sent = t.tokens_sent + excluded.tokens_sent;
    update public.user_totals ut set chats_saved = ut.chats_saved + s.n
      from (select a.user_id, sum(a.count) as n from public.app_events a
             where a.used_at is null and a.kind = 'extract_chat' and a.user_id is not null group by 1) s
     where ut.user_id = s.user_id;
    update public.app_events set used_at = date_trunc('hour', created_at at time zone 'utc') at time zone 'utc' where used_at is null;
  end if;
end;
$$;


-- Site analytics minimisation -------------------------------------------------

-- A visit keeps no user agent (device, browser and os are parsed from it at
-- write time and stay) and its place to 1 decimal, about 11 km. The trigger
-- holds every write to that, whatever the site sends; the update does the
-- same to rows from before. A rerun finds nothing to change.
create or replace function public.trim_site_visit()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  new.user_agent := null;
  new.latitude := round(new.latitude::numeric, 1)::double precision;
  new.longitude := round(new.longitude::numeric, 1)::double precision;
  return new;
end;
$$;

drop trigger if exists site_visits_trim on public.site_visits;
create trigger site_visits_trim before insert or update of user_agent, latitude, longitude on public.site_visits
  for each row execute function public.trim_site_visit();

update public.site_visits
   set user_agent = null,
       latitude = round(latitude::numeric, 1)::double precision,
       longitude = round(longitude::numeric, 1)::double precision
 where user_agent is not null
    or latitude is distinct from round(latitude::numeric, 1)::double precision
    or longitude is distinct from round(longitude::numeric, 1)::double precision;


-- Retention ---------------------------------------------------------------------

-- Deletes what is past 25 months, at most p_limit rows a call across all the
-- tables, oldest first: raw site visits, site events, section views, feature
-- counts and security records, then the per person rollups. usage_events
-- stays, as billing. It runs at most once a day, or again after a minute
-- while the last call left more, and one at a time: a call that is not due
-- answers {"ran": false}. It runs as its owner, since the server key may not
-- delete analytics rows otherwise.
create or replace function public.purge_expired(p_limit integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cutoff timestamptz := now() - interval '25 months';
  v_left   integer := least(greatest(coalesce(p_limit, 5000), 1), 50000);
  v_state  jsonb;
  v_n      integer;
  v_out    jsonb := '{}'::jsonb;
  v_more   boolean := false;
  v_table  text;
begin
  if not pg_try_advisory_xact_lock(hashtextextended('purge_expired', 0)) then
    return jsonb_build_object('ran', false);
  end if;
  select s.value into v_state from public.site_settings s where s.key = 'retention.purge';
  if v_state is not null and (v_state ->> 'at')::timestamptz >
       now() - (case when coalesce((v_state ->> 'more')::boolean, false) then interval '1 minute' else interval '1 day' end) then
    return jsonb_build_object('ran', false);
  end if;

  foreach v_table in array array['site_visits', 'site_events', 'site_section_views', 'app_events', 'security_events'] loop
    execute format(
      'delete from public.%I where ctid = any(array(select t.ctid from public.%I t where t.created_at < $1 order by t.created_at limit $2))',
      v_table, v_table) using v_cutoff, v_left;
    get diagnostics v_n = row_count;
    v_out := v_out || jsonb_build_object(v_table, v_n);
    v_left := v_left - v_n;
    if v_left <= 0 then v_more := true; exit; end if;
  end loop;

  if v_left > 0 then
    delete from public.activity_daily_user where ctid = any(array(
      select t.ctid from public.activity_daily_user t where t.day < (v_cutoff at time zone 'utc')::date order by t.day limit v_left));
    get diagnostics v_n = row_count;
    v_out := v_out || jsonb_build_object('activity_daily_user', v_n);
    v_left := v_left - v_n;
    if v_left <= 0 then v_more := true; end if;
  end if;
  if v_left > 0 then
    delete from public.activity_user_hours where ctid = any(array(
      select t.ctid from public.activity_user_hours t
       where t.month < date_trunc('month', v_cutoff at time zone 'utc')::date order by t.month limit v_left));
    get diagnostics v_n = row_count;
    v_out := v_out || jsonb_build_object('activity_user_hours', v_n);
    v_left := v_left - v_n;
    if v_left <= 0 then v_more := true; end if;
  end if;

  insert into public.site_settings (key, value, updated_at)
  values ('retention.purge', jsonb_build_object('at', now(), 'more', v_more), now())
  on conflict (key) do update set value = excluded.value, updated_at = now();
  return jsonb_build_object('ran', true, 'more', v_more, 'deleted', v_out);
end;
$$;


-- Admin readers ---------------------------------------------------------------
--
-- For /admin only, through the server's key: security invoker and
-- executable by service_role alone, like admin_usage_by_model. Each reads
-- rollups, never raw events. A range is UTC days [p_from, p_to]; p_to
-- defaults to today, p_from to 29 days before it, and a range longer than
-- 400 days keeps its last 400.

-- The range every reader uses. One row, said so, so the planner does not
-- guess a thousand and reach for a costly plan.
create or replace function public.activity_range(p_from date, p_to date)
returns table (range_from date, range_to date)
language sql
stable
rows 1
set search_path = ''
as $$
  with t as (select coalesce(p_to, (now() at time zone 'utc')::date) as d)
  select greatest(least(coalesce(p_from, t.d - 29), t.d), t.d - 399), t.d from t;
$$;

-- The time zone a reader groups by, checked against the names Postgres knows.
create or replace function public.activity_zone(p_tz text)
returns text
language plpgsql
stable
set search_path = ''
as $$
begin
  if p_tz is null or p_tz = '' or p_tz = 'UTC' then
    return 'UTC';
  end if;
  if not exists (select 1 from pg_catalog.pg_timezone_names z where z.name = p_tz) then
    raise exception 'unknown time zone' using errcode = '22023';
  end if;
  return p_tz;
end;
$$;

-- The tiles. Accounts and the active counts are as of now: active means the
-- account's Coere reached coere.ai (profiles.last_seen_at) today (UTC), in
-- the last 7 days or in the last 30. sign_ups counts confirmed sign ups only
-- (daily_totals.new_users, counted by welcome_user at confirmation). The
-- feature counts and the AI numbers are the range's.
create or replace function public.admin_activity_totals(p_from date, p_to date)
returns table (range_from date, range_to date, accounts bigint, sharing bigint,
               active_today bigint, active_7d bigint, active_30d bigint, sign_ups bigint,
               chats_saved bigint, memory_sent bigint, tokens_sent bigint, tokens_saved bigint,
               ai_requests bigint, ai_tokens bigint, ai_cost_micros bigint)
language sql
stable
security invoker
set search_path = ''
as $$
  with r as (select * from public.activity_range(p_from, p_to)),
  people as (
    select count(*)::bigint as accounts, count(*) filter (where p.share_usage)::bigint as sharing
      from public.profiles p
  ), seen as (
    select count(*) filter (where p.last_seen_at >= date_trunc('day', now() at time zone 'utc') at time zone 'utc')::bigint as today,
           count(*) filter (where p.last_seen_at >= now() - interval '7 days')::bigint as d7,
           count(*)::bigint as d30
      from public.profiles p where p.last_seen_at >= now() - interval '30 days'
  ), acts as (
    select coalesce(sum(a.uses) filter (where a.kind = 'extract_chat'), 0)::bigint as chats,
           coalesce(sum(a.uses) filter (where a.kind in ('context_import', 'transfer')), 0)::bigint as sent_count,
           coalesce(sum(a.tokens_sent), 0)::bigint as sent, coalesce(sum(a.tokens_saved), 0)::bigint as saved
      from public.activity_daily a, r where a.day between r.range_from and r.range_to
  ), days as (
    select coalesce(sum(d.new_users), 0)::bigint as sign_ups, coalesce(sum(d.requests), 0)::bigint as requests,
           coalesce(sum(d.input_tokens + d.output_tokens), 0)::bigint as tokens, coalesce(sum(d.cost_micros), 0)::bigint as cost
      from public.daily_totals d, r where d.day between r.range_from and r.range_to
  )
  select r.range_from, r.range_to, people.accounts, people.sharing, seen.today, seen.d7, seen.d30, days.sign_ups,
         acts.chats, acts.sent_count, acts.sent, acts.saved, days.requests, days.tokens, days.cost
    from r, people, seen, acts, days;
$$;

-- One row per UTC day of the range, days with nothing included, for the year
-- graph and the trend lines.
create or replace function public.admin_activity_days(p_from date, p_to date)
returns table (day date, chats_saved bigint, memory_sent bigint, tokens_sent bigint, tokens_saved bigint, uses bigint,
               active_accounts bigint, sign_ups bigint, ai_requests bigint, ai_tokens bigint, ai_cost_micros bigint)
language sql
stable
security invoker
set search_path = ''
as $$
  with r as (select * from public.activity_range(p_from, p_to)),
  days as (select g::date as day from r, generate_series(r.range_from, r.range_to, interval '1 day') g),
  acts as (
    select a.day,
           sum(a.uses) filter (where a.kind = 'extract_chat') as chats,
           sum(a.uses) filter (where a.kind in ('context_import', 'transfer')) as sent_count,
           sum(a.tokens_sent) as sent, sum(a.tokens_saved) as saved, sum(a.uses) as uses
      from public.activity_daily a, r where a.day between r.range_from and r.range_to group by a.day
  ), active as (
    select (c.at at time zone 'utc')::date as day, c.accounts
      from public.active_counts c, r
     where c.grain = 'day' and c.at >= r.range_from::timestamp at time zone 'utc' and c.at < (r.range_to + 1)::timestamp at time zone 'utc'
  )
  select d.day, coalesce(a.chats, 0)::bigint, coalesce(a.sent_count, 0)::bigint, coalesce(a.sent, 0)::bigint,
         coalesce(a.saved, 0)::bigint, coalesce(a.uses, 0)::bigint, coalesce(v.accounts, 0)::bigint,
         coalesce(t.new_users, 0)::bigint, coalesce(t.requests, 0)::bigint,
         coalesce(t.input_tokens + t.output_tokens, 0)::bigint, coalesce(t.cost_micros, 0)::bigint
    from days d
    left join acts a on a.day = d.day
    left join active v on v.day = d.day
    left join public.daily_totals t on t.day = d.day
   order by d.day;
$$;

-- Peak times: the range's hours grouped by day of week (0 is Sunday) and hour
-- in time zone p_tz. hours is how many hours of the range fall in the cell,
-- so a cell's average is its sum over hours. active_accounts sums the
-- accounts seen in each of those hours.
create or replace function public.admin_activity_peak(p_from date, p_to date, p_tz text)
returns table (dow smallint, hour smallint, hours bigint, chats_saved bigint, memory_sent bigint, tokens_sent bigint,
               uses bigint, active_accounts bigint, ai_requests bigint, ai_tokens bigint)
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_tz   text := public.activity_zone(p_tz);
  v_from timestamptz;
  v_to   timestamptz;
begin
  select r.range_from::timestamp at time zone v_tz, (r.range_to + 1)::timestamp at time zone v_tz
    into v_from, v_to from public.activity_range(p_from, p_to) r;
  return query
  with cells as (
    select extract(dow from g at time zone v_tz)::smallint as dow, extract(hour from g at time zone v_tz)::smallint as hour, count(*)::bigint as hours
      from generate_series(v_from, v_to - interval '1 hour', interval '1 hour') g group by 1, 2
  ), acts as (
    select extract(dow from a.hour at time zone v_tz)::smallint as dow, extract(hour from a.hour at time zone v_tz)::smallint as hour,
           sum(a.uses) filter (where a.kind = 'extract_chat') as chats,
           sum(a.uses) filter (where a.kind in ('context_import', 'transfer')) as sent_count,
           sum(a.tokens_sent) as sent, sum(a.uses) as uses
      from public.activity_hourly a where a.hour >= v_from and a.hour < v_to group by 1, 2
  ), active as (
    select extract(dow from c.at at time zone v_tz)::smallint as dow, extract(hour from c.at at time zone v_tz)::smallint as hour,
           sum(c.accounts) as accounts
      from public.active_counts c where c.grain = 'hour' and c.at >= v_from and c.at < v_to group by 1, 2
  ), ai as (
    select extract(dow from h.hour at time zone v_tz)::smallint as dow, extract(hour from h.hour at time zone v_tz)::smallint as hour,
           sum(h.requests) as requests, sum(h.input_tokens + h.output_tokens) as tokens
      from public.ai_hourly h where h.hour >= v_from and h.hour < v_to group by 1, 2
  )
  select c.dow, c.hour, c.hours, coalesce(a.chats, 0)::bigint, coalesce(a.sent_count, 0)::bigint, coalesce(a.sent, 0)::bigint,
         coalesce(a.uses, 0)::bigint, coalesce(v.accounts, 0)::bigint, coalesce(i.requests, 0)::bigint, coalesce(i.tokens, 0)::bigint
    from cells c
    left join acts a on a.dow = c.dow and a.hour = c.hour
    left join active v on v.dow = c.dow and v.hour = c.hour
    left join ai i on i.dow = c.dow and i.hour = c.hour
   order by c.dow, c.hour;
end;
$$;

-- What moves where: feature counts by kind and AI over the range, at grain
-- 'all' (one period, the range's first day), 'day', 'week' (from Monday) or
-- 'month'. direction is 'in' for a chat saved into Coere (ai is the AI it
-- came from), 'out' for memory sent into a chat (ai is the AI it went to),
-- and '' for the other features.
create or replace function public.admin_activity_breakdown(p_from date, p_to date, p_grain text)
returns table (period date, direction text, kind text, ai text, uses bigint, tokens_sent bigint, tokens_saved bigint)
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_grain text := coalesce(nullif(p_grain, ''), 'all');
begin
  if v_grain not in ('all', 'day', 'week', 'month') then
    raise exception 'unknown grain' using errcode = '22023';
  end if;
  return query
  select case when v_grain = 'all' then r.range_from else date_trunc(v_grain, a.day::timestamp)::date end as period,
         case when a.kind = 'extract_chat' then 'in' when a.kind in ('context_import', 'transfer') then 'out' else '' end as direction,
         a.kind, a.ai, sum(a.uses)::bigint, sum(a.tokens_sent)::bigint, sum(a.tokens_saved)::bigint
    from public.activity_daily a, public.activity_range(p_from, p_to) r
   where a.day between r.range_from and r.range_to
   group by 1, 2, 3, 4
   order by 1, 5 desc, 3, 4;
end;
$$;

-- The per person table, a page at a time, sorted by p_sort: 'chats' (chats
-- saved), 'tokens' (tokens sent into chats), 'spend' (AI cost) or
-- 'last_active'. The next page starts after the last row's sort value and
-- id: p_after_num for the three numbers, p_after_at for last active (null
-- once the page is past everyone ever seen). Never the email: accounts hold
-- a placeholder address, and the username and display name name the person.
-- Feature counts stop while a person has usage statistics off; spend never.
create or replace function public.admin_user_activity(
  p_sort text, p_limit integer, p_after_num bigint, p_after_at timestamptz, p_after_id uuid
) returns table (user_id uuid, username text, display_name text, created_at timestamptz, last_seen_at timestamptz,
                 share_usage boolean, chats_saved bigint, memory_sent bigint, tokens_sent bigint, tokens_saved bigint,
                 requests bigint, ai_tokens bigint, cost_micros bigint)
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 200);
begin
  if p_sort = 'last_active' then
    return query
    with page as (
      (select p.id, p.last_seen_at from public.profiles p
        where p.last_seen_at is not null
          and (p_after_id is null or (p_after_at is not null and (p.last_seen_at, p.id) < (p_after_at, p_after_id)))
        order by p.last_seen_at desc, p.id desc limit v_limit)
      union all
      (select p.id, p.last_seen_at from public.profiles p
        where p.last_seen_at is null and (p_after_at is null and (p_after_id is null or p.id < p_after_id) or p_after_at is not null)
        order by p.id desc limit v_limit)
    ), top as (
      select pg.id, pg.last_seen_at from page pg order by pg.last_seen_at desc nulls last, pg.id desc limit v_limit
    )
    select p.id, p.username, p.display_name, p.created_at, p.last_seen_at, p.share_usage,
           coalesce(ut.chats_saved, 0), coalesce(ut.memory_sent, 0), coalesce(ut.tokens_sent, 0), coalesce(ut.tokens_saved, 0),
           coalesce(ut.requests, 0), coalesce(ut.input_tokens + ut.output_tokens, 0), coalesce(ut.cost_micros, 0)
      from top t join public.profiles p on p.id = t.id left join public.user_totals ut on ut.user_id = p.id
     order by p.last_seen_at desc nulls last, p.id desc;
  elsif p_sort in ('chats', 'tokens', 'spend') then
    return query
    with top as (
      select ut.user_id from public.user_totals ut
       where p_sort = 'chats' and (p_after_id is null or (ut.chats_saved, ut.user_id) < (p_after_num, p_after_id))
       order by ut.chats_saved desc, ut.user_id desc limit v_limit
    ), top_tokens as (
      select ut.user_id from public.user_totals ut
       where p_sort = 'tokens' and (p_after_id is null or (ut.tokens_sent, ut.user_id) < (p_after_num, p_after_id))
       order by ut.tokens_sent desc, ut.user_id desc limit v_limit
    ), top_spend as (
      select ut.user_id from public.user_totals ut
       where p_sort = 'spend' and (p_after_id is null or (ut.cost_micros, ut.user_id) < (p_after_num, p_after_id))
       order by ut.cost_micros desc, ut.user_id desc limit v_limit
    ), ids as (select * from top union all select * from top_tokens union all select * from top_spend)
    select p.id, p.username, p.display_name, p.created_at, p.last_seen_at, p.share_usage,
           ut.chats_saved, ut.memory_sent, ut.tokens_sent, ut.tokens_saved, ut.requests,
           ut.input_tokens + ut.output_tokens, ut.cost_micros
      from ids i join public.user_totals ut on ut.user_id = i.user_id join public.profiles p on p.id = i.user_id
     order by case p_sort when 'chats' then ut.chats_saved when 'tokens' then ut.tokens_sent else ut.cost_micros end desc, p.id desc;
  else
    raise exception 'unknown sort' using errcode = '22023';
  end if;
end;
$$;

-- One person's days over the range: their feature counts (while they share
-- usage statistics) and their metered AI use (always, as billing).
create or replace function public.admin_user_days(p_user uuid, p_from date, p_to date)
returns table (day date, chats_saved bigint, memory_sent bigint, tokens_sent bigint, tokens_saved bigint, uses bigint,
               ai_requests bigint, ai_tokens bigint, ai_cost_micros bigint)
language sql
stable
security invoker
set search_path = ''
as $$
  with r as (select * from public.activity_range(p_from, p_to)),
  days as (select g::date as day from r, generate_series(r.range_from, r.range_to, interval '1 day') g),
  acts as (
    select a.day,
           sum(a.uses) filter (where a.kind = 'extract_chat') as chats,
           sum(a.uses) filter (where a.kind in ('context_import', 'transfer')) as sent_count,
           sum(a.tokens_sent) as sent, sum(a.tokens_saved) as saved, sum(a.uses) as uses
      from public.activity_daily_user a, r
     where a.user_id = p_user and a.day between r.range_from and r.range_to group by a.day
  )
  select d.day, coalesce(a.chats, 0)::bigint, coalesce(a.sent_count, 0)::bigint, coalesce(a.sent, 0)::bigint,
         coalesce(a.saved, 0)::bigint, coalesce(a.uses, 0)::bigint, coalesce(u.requests, 0)::bigint,
         coalesce(u.input_tokens + u.output_tokens, 0)::bigint, coalesce(u.cost_micros, 0)::bigint
    from days d
    left join acts a on a.day = d.day
    left join public.usage_daily u on u.user_id = p_user and u.day = d.day
   order by d.day;
$$;

-- One person's feature counts by kind and AI over the range.
create or replace function public.admin_user_breakdown(p_user uuid, p_from date, p_to date)
returns table (direction text, kind text, ai text, uses bigint, tokens_sent bigint, tokens_saved bigint)
language sql
stable
security invoker
set search_path = ''
as $$
  select case when a.kind = 'extract_chat' then 'in' when a.kind in ('context_import', 'transfer') then 'out' else '' end,
         a.kind, a.ai, sum(a.uses)::bigint, sum(a.tokens_sent)::bigint, sum(a.tokens_saved)::bigint
    from public.activity_daily_user a, public.activity_range(p_from, p_to) r
   where a.user_id = p_user and a.day between r.range_from and r.range_to
   group by 1, 2, 3
   order by 4 desc, 2, 3;
$$;

-- One person's peak times. Kept as UTC hours per month, so the range is
-- widened to whole months, and the grid is shifted by p_tz's offset now,
-- rounded to whole hours: approximate across a change of clocks, and in
-- zones half an hour off UTC.
create or replace function public.admin_user_peak(p_user uuid, p_from date, p_to date, p_tz text)
returns table (dow smallint, hour smallint, uses bigint, chats_saved bigint, memory_sent bigint, tokens_sent bigint)
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_tz    text := public.activity_zone(p_tz);
  v_shift integer;
begin
  v_shift := round(extract(epoch from ((now() at time zone v_tz) - (now() at time zone 'UTC'))) / 3600)::integer;
  return query
  with cells as (
    select (((h.dow * 24 + h.hour + v_shift) % 168 + 168) % 168) as cell,
           h.uses, h.chats_saved, h.memory_sent, h.tokens_sent
      from public.activity_user_hours h, public.activity_range(p_from, p_to) r
     where h.user_id = p_user and h.month between date_trunc('month', r.range_from)::date and r.range_to
  )
  select (c.cell / 24)::smallint, (c.cell % 24)::smallint, sum(c.uses)::bigint, sum(c.chats_saved)::bigint,
         sum(c.memory_sent)::bigint, sum(c.tokens_sent)::bigint
    from cells c group by c.cell order by c.cell;
end;
$$;


-- Grants ------------------------------------------------------------------------
--
-- PostgREST grants EXECUTE on public functions to anon and authenticated by
-- default. Every function here writes totals, reads across accounts or is a
-- part of one that does, so only the server may call them.

revoke all on function public.share_usage_default() from public, anon, authenticated;
revoke all on function public.activity_ai(text) from public, anon, authenticated;
revoke all on function public.activity_hour(text) from public, anon, authenticated;
revoke all on function public.record_app_events(uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.record_app_events_capped(uuid, uuid, jsonb, integer, bigint) from public, anon, authenticated;
revoke all on function public.record_app_events_capped(uuid, uuid, jsonb, integer, bigint, bigint) from public, anon, authenticated;
revoke all on function public.count_ai_hour() from public, anon, authenticated;
revoke all on function public.count_active() from public, anon, authenticated;
revoke all on function public.trim_site_visit() from public, anon, authenticated;
revoke all on function public.purge_expired(integer) from public, anon, authenticated;
revoke all on function public.activity_range(date, date) from public, anon, authenticated;
revoke all on function public.activity_zone(text) from public, anon, authenticated;
revoke all on function public.admin_activity_totals(date, date) from public, anon, authenticated;
revoke all on function public.admin_activity_days(date, date) from public, anon, authenticated;
revoke all on function public.admin_activity_peak(date, date, text) from public, anon, authenticated;
revoke all on function public.admin_activity_breakdown(date, date, text) from public, anon, authenticated;
revoke all on function public.admin_user_activity(text, integer, bigint, timestamptz, uuid) from public, anon, authenticated;
revoke all on function public.admin_user_days(uuid, date, date) from public, anon, authenticated;
revoke all on function public.admin_user_breakdown(uuid, date, date) from public, anon, authenticated;
revoke all on function public.admin_user_peak(uuid, date, date, text) from public, anon, authenticated;

grant execute on function public.activity_ai(text) to service_role;
grant execute on function public.activity_hour(text) to service_role;
grant execute on function public.record_app_events(uuid, uuid, jsonb) to service_role;
grant execute on function public.record_app_events_capped(uuid, uuid, jsonb, integer, bigint) to service_role;
grant execute on function public.record_app_events_capped(uuid, uuid, jsonb, integer, bigint, bigint) to service_role;
grant execute on function public.count_ai_hour() to service_role;
grant execute on function public.trim_site_visit() to service_role;
grant execute on function public.purge_expired(integer) to service_role;
grant execute on function public.activity_range(date, date) to service_role;
grant execute on function public.activity_zone(text) to service_role;
grant execute on function public.admin_activity_totals(date, date) to service_role;
grant execute on function public.admin_activity_days(date, date) to service_role;
grant execute on function public.admin_activity_peak(date, date, text) to service_role;
grant execute on function public.admin_activity_breakdown(date, date, text) to service_role;
grant execute on function public.admin_user_activity(text, integer, bigint, timestamptz, uuid) to service_role;
grant execute on function public.admin_user_days(uuid, date, date) to service_role;
grant execute on function public.admin_user_breakdown(uuid, date, date) to service_role;
grant execute on function public.admin_user_peak(uuid, date, date, text) to service_role;

-- So the Data API sees the new columns and functions at once.
notify pgrst, 'reload schema';
