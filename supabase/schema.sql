-- Coere: the full schema of the coere.ai database.
--
-- The same statements as migrations/20261103000000_coere.sql, kept here so
-- the whole schema can be read in one place. When the schema changes, add a
-- new migration and bring this file up to date with it.
--
-- Paste into the Supabase SQL editor and run, or apply the migration with
-- the Supabase CLI. Safe to run again: every statement is idempotent (create
-- ... if not exists, create or replace, drop before add, on conflict do
-- nothing for seeds), so a second run changes nothing.
--
-- It has two parts, in this order:
--
--   1. Site analytics, everything behind /admin/analytics. These tables are
--      anonymous and written only by the server from POST /api/site/track.
--   2. Accounts (docs/accounts.md sections 10, 14, 15, 16 and Appendix A):
--      plans, profiles, devices, usage, the memory copy, synced settings,
--      organizations, the running totals behind the Statistics page, the
--      developer waitlist, who is interested in Coere Connect and Coere for
--      Teams, the site's settings (the launch countdowns), and the private
--      Storage bucket `memory`.
--
-- Part 1 is the Optagon landing page's four analytics migrations combined, in
-- their order:
--   20260905000000_site_analytics     site_visits and site_events
--   20260905000100_track_functions    record_heartbeat and record_conversion
--   20260906000000_section_views      site_section_views and record_sections
--   20261013000000_section_labels     label and position on sections
--
-- The order is changed in two places, the content in none, so it runs clean
-- in one pass on a fresh project. The label and position columns are created
-- with the table (and still added after it, for a table made before them).
-- record_sections is created once, in its final form, after every column it
-- writes: a `language sql` function is checked against the tables and columns
-- it names when it is created, so it can only come after them. Part 2 follows
-- the same rule.
--
-- The analytics are anonymous: nothing in part 1 identifies a person. The
-- visitor id is a random string the browser keeps in localStorage whose only
-- job is to tell a returning browser from a new one.
--
-- Every analytics table is written ONLY by the server, with the secret key,
-- from POST /api/site/track. Row Level Security is enabled with no policies at
-- all, which denies every anon and authenticated request by design: the
-- browser never talks to this database, so there is nothing to grant.

create extension if not exists pgcrypto;


-- Visits

-- One row per page load. Heartbeats update it in place (session_id is unique),
-- so a visit stays one row no matter how long it runs.
create table if not exists public.site_visits (
  id                uuid primary key default gen_random_uuid(),

  -- Per page-load id, minted client-side. UNIQUE so a heartbeat can upsert
  -- onto the view it belongs to instead of inserting a second row.
  session_id        text        not null unique,
  -- Stable per-browser id: the unique-visitor key.
  visitor_id        text        not null,

  path              text        not null default '/',
  -- Host only. The writer strips the rest: a query string can carry a person's
  -- search terms, and those are not ours to store.
  referrer          text,
  user_agent        text,

  -- Parsed from the user agent at WRITE time, so reads group on an indexed
  -- column instead of running a regex over every row.
  device            text,
  browser           text,
  os                text,

  -- Set by the edge, never by the client. Null in local development and for any
  -- address the edge could not place. That is "unknown", not zero.
  country           text,
  region            text,
  city              text,
  latitude          double precision,
  longitude         double precision,

  -- ACTIVE seconds (tab focused), grown by heartbeats.
  duration_seconds  integer     not null default 0,
  -- Deepest scroll reached, 0-100. Duration alone cannot separate a visit that
  -- read the page from one that sat on the hero with the tab open.
  max_scroll        integer     not null default 0,

  -- True when the user agent named a crawler or a link previewer. Classified on
  -- the write path so the dashboard can split people from machines by reading a
  -- column.
  is_bot            boolean     not null default false,
  bot_name          text,

  cta_clicks        integer     not null default 0,
  converted         boolean     not null default false,

  created_at        timestamptz not null default now(),
  last_seen_at      timestamptz not null default now(),

  constraint site_visits_duration_sane  check (duration_seconds >= 0 and duration_seconds <= 86400),
  constraint site_visits_scroll_sane    check (max_scroll between 0 and 100),
  constraint site_visits_cta_sane       check (cta_clicks >= 0),
  constraint site_visits_latitude_sane  check (latitude is null or latitude between -90 and 90),
  constraint site_visits_longitude_sane check (longitude is null or longitude between -180 and 180)
);

-- One row per tracked interaction. Separate from site_visits because the
-- cardinality differs in kind: a visit is one row with a handful of facts,
-- interactions are unbounded per visit. session_id joins an event back to its
-- visit, deliberately NOT as a foreign key, because events arrive by sendBeacon
-- during unload and can land before their visit row commits.
create table if not exists public.site_events (
  id          uuid primary key default gen_random_uuid(),
  session_id  text        not null,
  visitor_id  text        not null,
  path        text        not null,
  kind        text        not null,
  -- The element's own words, trimmed. Never markup.
  label       text,
  href        text,
  created_at  timestamptz not null default now(),

  constraint site_events_kind_known check (kind in ('click', 'cta', 'outbound', 'section'))
);

create index if not exists site_visits_created_idx  on public.site_visits (created_at desc);
create index if not exists site_visits_visitor_idx  on public.site_visits (visitor_id);
create index if not exists site_visits_bot_idx      on public.site_visits (is_bot, created_at desc);
create index if not exists site_visits_path_idx     on public.site_visits (created_at desc, path);
create index if not exists site_visits_country_idx  on public.site_visits (created_at desc, country);
create index if not exists site_visits_device_idx   on public.site_visits (created_at desc, device);

create index if not exists site_events_created_idx  on public.site_events (created_at desc);
create index if not exists site_events_kind_idx     on public.site_events (created_at desc, kind);
create index if not exists site_events_path_idx     on public.site_events (created_at desc, path);
create index if not exists site_events_session_idx  on public.site_events (session_id);

-- RLS on, no policies: anon and authenticated are denied everything. The
-- secret key bypasses RLS, and it is the only thing that ever connects.
alter table public.site_visits enable row level security;
alter table public.site_events enable row level security;

-- Belt and braces: even if a policy were added by accident later, the anon and
-- authenticated roles hold no table privileges to exercise it.
revoke all on public.site_visits from anon, authenticated;
revoke all on public.site_events from anon, authenticated;

-- And explicit rather than inherited: Supabase's default privileges grant
-- these on most projects, but stating them means the tables keep working on a
-- project where those defaults are off.
grant select, insert, update on public.site_visits to service_role;
grant select, insert on public.site_events to service_role;


-- Sections

-- One row per (visit, section): whether the reader ever got to that part of the
-- page, and how many ACTIVE seconds they spent with it filling the screen.
--
-- Kept apart from site_visits because the grain differs: a visit is one row, a
-- visit's sections are up to one row each. Kept apart from site_events because
-- an event is a moment and this is a duration that keeps growing.
--
-- `label` and `position` are what the browser reports for each section: its
-- name and its place down the page. Both are nullable, so a batch from a
-- browser tab that sends neither still lands.
create table if not exists public.site_section_views (
  id           uuid primary key default gen_random_uuid(),

  session_id   text        not null,
  visitor_id   text        not null,
  path         text        not null,
  -- The section element's DOM id, or a slug of its heading when it has none.
  section      text        not null,

  -- ACTIVE seconds during which this section filled more of the viewport than
  -- any other. Attributed to exactly one section per second, so the sections of
  -- a visit sum to no more than the visit itself.
  seconds      integer     not null default 0,

  label        text,
  position     smallint,

  created_at   timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),

  -- A section is recorded at most once per visit; later beacons grow the row.
  constraint site_section_views_unique unique (session_id, section),
  constraint site_section_views_seconds_sane check (seconds >= 0 and seconds <= 86400),
  constraint site_section_views_label_sane check (label is null or char_length(label) <= 80),
  constraint site_section_views_position_sane check (position is null or position between 0 and 199)
);

create index if not exists site_section_views_created_idx on public.site_section_views (created_at desc);
create index if not exists site_section_views_section_idx on public.site_section_views (section, created_at desc);
create index if not exists site_section_views_session_idx on public.site_section_views (session_id);
-- The dashboard reads one page's sections at a time.
create index if not exists site_section_views_path_idx    on public.site_section_views (path, created_at desc);

alter table public.site_section_views enable row level security;
revoke all on public.site_section_views from anon, authenticated;
grant select, insert, update on public.site_section_views to service_role;

-- The section labels migration, kept for a project that already has the table
-- from before it. On a fresh project the columns exist and these do nothing.
alter table public.site_section_views
  add column if not exists label    text,
  add column if not exists position smallint;

alter table public.site_section_views
  drop constraint if exists site_section_views_label_sane,
  add constraint site_section_views_label_sane
    check (label is null or char_length(label) <= 80);

alter table public.site_section_views
  drop constraint if exists site_section_views_position_sane,
  add constraint site_section_views_position_sane
    check (position is null or position between 0 and 199);


-- Write helpers
--
-- Each exists so that a read-then-write becomes ONE statement. Beacons for the
-- same session arrive concurrently and out of order (the unload beacon races
-- the last interval tick), and doing this in application code would mean a
-- lost update whenever two land together. All three are security invoker, so
-- they run with the caller's rights, and the caller is only ever the server.

-- Fold a heartbeat into the visit it belongs to.
--
-- Duration and scroll only ever move UP. A late, smaller reading is a stale
-- one, and greatest() means it cannot walk a visit's numbers backwards.
-- The inputs are clamped here as well as in the API layer, so a direct caller
-- cannot write a value the table's own constraints would reject.
create or replace function public.record_heartbeat(
  p_session_id       text,
  p_duration_seconds integer,
  p_max_scroll       integer
) returns void
language sql
security invoker
set search_path = ''
as $$
  update public.site_visits
     set duration_seconds = greatest(duration_seconds, least(greatest(p_duration_seconds, 0), 86400)),
         max_scroll       = greatest(max_scroll,       least(greatest(p_max_scroll, 0), 100)),
         last_seen_at     = now()
   where session_id = p_session_id;
$$;

-- Mark a visit converted and count the click.
--
-- The conversion lives on the visit rather than being counted from site_events
-- so that "views that converted" stays a property of the view, countable
-- alongside every other per-visit number.
create or replace function public.record_conversion(p_session_id text)
returns void
language sql
security invoker
set search_path = ''
as $$
  update public.site_visits
     set cta_clicks   = cta_clicks + 1,
         converted    = true,
         last_seen_at = now()
   where session_id = p_session_id;
$$;

-- Fold a batch of section readings into one visit.
--
-- One statement for the whole batch: a page reports every section it has seen
-- at once, and doing this row by row would mean a round trip each and a lost
-- update whenever two beacons landed together.
--
-- `seconds` only ever moves UP, for the same reason heartbeats do. Keys a
-- batch does not carry are simply null in jsonb_to_recordset, so a batch with
-- ids only still lands, and coalesce() stops it erasing a label already known.
create or replace function public.record_sections(
  p_session_id text,
  p_visitor_id text,
  p_path       text,
  p_sections   jsonb
) returns void
language sql
security invoker
set search_path = ''
as $$
  insert into public.site_section_views
    (session_id, visitor_id, path, section, seconds, label, position)
  select
    p_session_id,
    p_visitor_id,
    p_path,
    s.section,
    -- GROUP BY with max() so a batch naming one section twice cannot abort the
    -- whole statement with "ON CONFLICT DO UPDATE command cannot affect row a
    -- second time" (SQLSTATE 21000). The caller de-duplicates too, but a write
    -- path must not depend on its callers being careful.
    max(least(greatest(s.seconds, 0), 86400)),
    max(left(nullif(btrim(s.label), ''), 80)),
    max(least(greatest(s.position, 0), 199))::smallint
  from jsonb_to_recordset(p_sections)
    as s(section text, seconds integer, label text, position integer)
  where s.section is not null and s.section <> ''
  group by s.section
  on conflict (session_id, section) do update
    set seconds      = greatest(public.site_section_views.seconds, excluded.seconds),
        -- A later beacon without a label must not erase the one already known.
        label        = coalesce(excluded.label, public.site_section_views.label),
        position     = coalesce(excluded.position, public.site_section_views.position),
        last_seen_at = now();
$$;

-- PostgREST grants EXECUTE on public functions to anon and authenticated by
-- default, which would let anyone with the publishable key inflate the numbers.
-- Only the service role, which is the only thing that ever connects, may call
-- these.
revoke all on function public.record_heartbeat(text, integer, integer) from public, anon, authenticated;
revoke all on function public.record_conversion(text) from public, anon, authenticated;
revoke all on function public.record_sections(text, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.record_heartbeat(text, integer, integer) to service_role;
grant execute on function public.record_conversion(text) to service_role;
grant execute on function public.record_sections(text, text, text, jsonb) to service_role;



-- ===========================================================================
-- Part 2. Accounts
-- ===========================================================================
--
-- The contract is docs/accounts.md. Every table below has Row Level Security
-- on. A signed in person reads only their own rows (and their organization's)
-- through the site's session client; anon gets nothing at all. The server's
-- secret key bypasses Row Level Security and is the only thing that writes.
--
-- Policies call (select auth.uid()) rather than auth.uid(), so Postgres runs
-- it once per statement instead of once per row.
--
-- Tables come first, in the order their foreign keys need. Then the helpers
-- the policies use, then the policies and grants, then Storage, then the
-- functions, which are `language sql` or name the tables, so they come last.


-- Plans

-- What an account may spend. The site reads the limits through device_auth()
-- on every metered call, so a plan change takes effect on the next request.
create table if not exists public.plans (
  id                    text        primary key,
  name                  text        not null,
  -- Integer micro dollars: 1 USD is 1,000,000. Money is never a float here.
  monthly_limit_micros  bigint      not null,
  -- Null means the plan has no lifetime limit, which is true of every seed.
  lifetime_limit_micros bigint,
  -- The daily AI spend limit (section 8.10), per UTC day. Null means none,
  -- which is true of every seed, so the monthly limit governs. The operator
  -- may set one. Until the account's first memory build has finished, the
  -- first build allowance applies in place of the monthly and daily limits.
  -- None of the limits is shown to the person.
  daily_limit_micros       bigint,
  first_build_limit_micros bigint   not null default 10000000,
  storage_limit_bytes   bigint      not null,
  requests_per_minute   integer     not null,
  created_at            timestamptz not null default now(),

  constraint plans_limits_sane check (
    monthly_limit_micros >= 0 and storage_limit_bytes >= 0 and requests_per_minute > 0
    and (lifetime_limit_micros is null or lifetime_limit_micros >= 0)
    and (daily_limit_micros is null or daily_limit_micros >= 0) and first_build_limit_micros >= 0)
);

-- The three plans of section 10, each with a $10 first build, then its
-- monthly limit and no daily limit. do nothing, so an operator's later edit
-- of a plan's limits survives a second run of this file.
insert into public.plans (id, name, monthly_limit_micros, daily_limit_micros, first_build_limit_micros, storage_limit_bytes, requests_per_minute) values
  ('free', 'Free',   5000000, null, 10000000,  26214400,  60),
  ('plus', 'Plus',  20000000, null, 10000000, 104857600, 120),
  ('team', 'Team', 100000000, null, 10000000, 524288000, 300)
on conflict (id) do nothing;


-- Profiles

-- One row per account, made by the trigger on auth.users below. auth.users
-- belongs to Supabase Auth; everything Coere knows about a person hangs off
-- this row instead, so deleting the auth user cascades through all of it.
create table if not exists public.profiles (
  id                uuid        primary key references auth.users (id) on delete cascade,
  email             text,
  -- Stored lowercase. Sign in by username turns it into the email on the
  -- server, so it must be unique.
  username          text        unique,
  display_name      text,
  plan_id           text        not null default 'free' references public.plans (id),
  -- The operator's limits for this one person, set in the admin panel. Null
  -- means the plan's. device_auth() resolves them, so the site never does.
  monthly_limit_micros  bigint,
  lifetime_limit_micros bigint,
  daily_limit_micros       bigint,
  first_build_limit_micros bigint,
  -- When the first memory build finished: the first memory_built event, set
  -- by record_app_events(). Null until then, and the monthly and daily
  -- limits wait for it.
  first_build_at          timestamptz,
  -- user_totals.cost_micros at the last turn of the first build: when the
  -- free build began (0, or when the operator reset it) while first_build_at
  -- is null, and when it finished after. The first build allowance counts
  -- spend above it, and so do the month and the day the build finished in.
  first_build_mark_micros bigint      not null default 0,
  status            text        not null default 'active',
  -- The memory backup is on by default (section 13); sensitive memories are
  -- left out of it unless the person turns them on.
  memory_sync       boolean     not null default true,
  include_sensitive boolean     not null default false,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  last_seen_at      timestamptz,

  constraint profiles_status_known   check (status in ('active', 'suspended')),
  constraint profiles_username_shape check (username is null or username ~ '^[a-z0-9_]{3,24}$'),
  constraint profiles_display_sane   check (display_name is null or char_length(display_name) <= 80),
  constraint profiles_limits_sane    check (
    (monthly_limit_micros is null or monthly_limit_micros >= 0)
    and (lifetime_limit_micros is null or lifetime_limit_micros >= 0)
    and (daily_limit_micros is null or daily_limit_micros >= 0)
    and (first_build_limit_micros is null or first_build_limit_micros >= 0)
    and first_build_mark_micros >= 0)
);


-- Organizations (section 14)

-- Made here, before the tables that point at it. A company and its people
-- reading from one shared knowledge graph. Only the Coere operator makes one,
-- from the admin panel, through create_organization().
--
-- An access object says what a member may do:
--   { "read": "all" | [section keys], "contribute": boolean }
-- read picks the sections of the shared graph they see, contribute whether
-- their memory goes into it. The checks below hold every stored one to that
-- shape, so the site can read it without guarding against a stray value.
create table if not exists public.organizations (
  id              uuid        primary key default gen_random_uuid(),
  name            text        not null,
  slug            text        not null unique,
  plan_id         text        not null default 'team' references public.plans (id),
  -- The memory sections members share into the organization's graph.
  shared_sections text[]      not null default '{work}',
  -- What a member may do until an admin narrows it: everything.
  default_access  jsonb       not null default '{"read": "all", "contribute": true}'::jsonb,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),

  constraint organizations_name_sane check (char_length(btrim(name)) between 1 and 80),
  constraint organizations_slug_shape check (slug ~ '^[a-z0-9][a-z0-9-]{0,62}$'),
  constraint organizations_access_shape check (coalesce(
    jsonb_typeof(default_access) = 'object'
    and (default_access -> 'read' = '"all"'::jsonb or jsonb_typeof(default_access -> 'read') = 'array')
    and jsonb_typeof(default_access -> 'contribute') = 'boolean', false))
);

-- A person is in at most one organization: user_id is unique on its own, not
-- only with org_id. That is what lets device_auth() and the totals functions
-- find "the person's organization" with a plain lookup. There is no owner
-- role: admins run the organization, and the operator stands above them.
create table if not exists public.org_members (
  org_id       uuid        not null references public.organizations (id) on delete cascade,
  user_id      uuid        not null unique references public.profiles (id) on delete cascade,
  role         text        not null,
  -- Null means the organization's default_access. Admins always read everything.
  access       jsonb,
  share_memory boolean     not null default true,
  added_by     text        not null default 'invite',
  joined_at    timestamptz not null default now(),

  primary key (org_id, user_id),
  constraint org_members_role_known  check (role in ('admin', 'member')),
  constraint org_members_added_known check (added_by in ('operator', 'invite')),
  constraint org_members_access_shape check (access is null or coalesce(
    jsonb_typeof(access) = 'object'
    and (access -> 'read' = '"all"'::jsonb or jsonb_typeof(access -> 'read') = 'array')
    and jsonb_typeof(access -> 'contribute') = 'boolean', false))
);

-- An invite goes to an existing account, never to a bare email, so there is
-- no link to leak: the invited person sees it on their own dashboard and
-- accepts or declines it there.
create table if not exists public.org_invites (
  id          uuid        primary key default gen_random_uuid(),
  org_id      uuid        not null references public.organizations (id) on delete cascade,
  user_id     uuid        not null references public.profiles (id) on delete cascade,
  role        text        not null,
  invited_by  uuid        references public.profiles (id) on delete set null,
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null default now() + interval '7 days',
  accepted_at timestamptz,
  declined_at timestamptz,
  revoked_at  timestamptz,

  constraint org_invites_role_known check (role in ('admin', 'member'))
);

create index if not exists org_invites_org_idx  on public.org_invites (org_id);
-- The organization page lists the signed in person's pending invites.
create index if not exists org_invites_user_idx on public.org_invites (user_id);

-- The merged graph's place in Storage and its counts. The graph itself is
-- org/<org id>/index.json in the memory bucket, built by the server.
create table if not exists public.org_memory (
  org_id       uuid        primary key references public.organizations (id) on delete cascade,
  index_path   text,
  index_bytes  bigint      not null default 0,
  entities     integer     not null default 0,
  facts        integer     not null default 0,
  relations    integer     not null default 0,
  sources      integer     not null default 0,
  contributors integer     not null default 0,
  updated_at   timestamptz not null default now()
);


-- Devices

-- One row per connected browser. The token itself is never stored, only the
-- hex SHA-256 of it, so a leaked table connects nobody.
create table if not exists public.devices (
  id                uuid        primary key default gen_random_uuid(),
  user_id           uuid        not null references public.profiles (id) on delete cascade,
  name              text        not null,
  token_hash        text        not null unique,
  -- The last 4 characters, so the person can tell their browsers apart.
  token_hint        text        not null,
  extension_id      text,
  extension_version text,
  created_at        timestamptz not null default now(),
  last_used_at      timestamptz,
  revoked_at        timestamptz,
  revoked_reason    text,

  constraint devices_revoked_known check (
    revoked_reason is null or revoked_reason in ('signed_out', 'user', 'admin', 'account'))
);

create index if not exists devices_user_idx on public.devices (user_id);

-- A connect code (section 4): lives 5 minutes, works once, and is bound to
-- the PKCE challenge and the extension id that asked for it.
create table if not exists public.device_codes (
  code_hash    text        primary key,
  user_id      uuid        not null references public.profiles (id) on delete cascade,
  challenge    text        not null,
  extension_id text        not null,
  device_name  text,
  created_at   timestamptz not null default now(),
  expires_at   timestamptz not null,
  used_at      timestamptz
);


-- Usage

-- One row per metered call. user_id and device_id are set null when the
-- account goes, so the cost history stays whole and names nobody.
create table if not exists public.usage_events (
  id                 bigint      generated always as identity primary key,
  user_id            uuid        references public.profiles (id) on delete set null,
  device_id          uuid        references public.devices (id) on delete set null,
  kind               text        not null,
  model              text,
  input_tokens       bigint      not null default 0,
  output_tokens      bigint      not null default 0,
  cache_write_tokens bigint      not null default 0,
  cache_read_tokens  bigint      not null default 0,
  cost_micros        bigint      not null default 0,
  status             smallint,
  duration_ms        integer,
  request_id         text,
  created_at         timestamptz not null default now(),

  constraint usage_events_kind_known check (kind in ('message', 'count_tokens', 'batch_result', 'jev'))
);

create index if not exists usage_events_user_idx    on public.usage_events (user_id, created_at desc);
create index if not exists usage_events_created_idx on public.usage_events (created_at desc);

-- This month's spend per account, kept by record_usage() so the limit check
-- in device_auth() reads one row instead of adding up the month's events.
create table if not exists public.usage_monthly (
  user_id       uuid        not null references public.profiles (id) on delete cascade,
  -- The first day of the month in UTC.
  month         date        not null,
  requests      bigint      not null default 0,
  input_tokens  bigint      not null default 0,
  output_tokens bigint      not null default 0,
  cost_micros   bigint      not null default 0,
  updated_at    timestamptz not null default now(),

  primary key (user_id, month)
);

-- Each account's spend per UTC day, kept by record_usage() so the daily limit
-- reads one row, when the operator sets one. Server only.
create table if not exists public.usage_daily (
  user_id            uuid        not null references public.profiles (id) on delete cascade,
  day                date        not null,
  requests           bigint      not null default 0,
  input_tokens       bigint      not null default 0,
  output_tokens      bigint      not null default 0,
  cache_write_tokens bigint      not null default 0,
  cache_read_tokens  bigint      not null default 0,
  cost_micros        bigint      not null default 0,
  updated_at         timestamptz not null default now(),

  primary key (user_id, day)
);

-- The admin Cost page adds up a range of days across every account.
create index if not exists usage_daily_day_idx on public.usage_daily (day);

-- The whole product's use per UTC day and model, kept by record_usage(), so
-- the Cost page splits any range by model without reading usage_events. No
-- foreign key, so a deleted account's use stays. model is '' for a row that
-- names none (a batch charged its reservation).
create table if not exists public.usage_model_daily (
  day                date        not null,
  model              text        not null,
  requests           bigint      not null default 0,
  input_tokens       bigint      not null default 0,
  output_tokens      bigint      not null default 0,
  cache_write_tokens bigint      not null default 0,
  cache_read_tokens  bigint      not null default 0,
  cost_micros        bigint      not null default 0,
  updated_at         timestamptz not null default now(),

  primary key (day, model)
);

-- A batch id is stored as its caller's, so one account can never read or
-- cancel another's batch. metered_at makes reading the results twice count once.
-- reserved_micros is the batch's worst case cost, counted against the
-- account's limits by reserve_spend() until the batch is metered.
create table if not exists public.ai_batches (
  id              text        primary key,
  user_id         uuid        not null references public.profiles (id) on delete cascade,
  device_id       uuid        references public.devices (id) on delete set null,
  request_count   integer     not null default 0,
  reserved_micros bigint      not null default 0 check (reserved_micros >= 0),
  created_at      timestamptz not null default now(),
  metered_at      timestamptz
);

create index if not exists ai_batches_user_idx on public.ai_batches (user_id, created_at desc);

-- Batches not yet metered, which the first build budget counts as in flight
-- across the site (migration 20261125000000_proxy_settle).
create index if not exists ai_batches_unmetered_idx on public.ai_batches (user_id) where metered_at is null;

-- Spend promised to calls still in flight. Cost is recorded only once
-- Anthropic answers, so each metered call first holds its worst case here,
-- and reserve_spend() counts every live hold against the limits. A hold is
-- deleted when its call is metered, and simply runs out if the function dies.
create table if not exists public.spend_holds (
  id            uuid        primary key default gen_random_uuid(),
  user_id       uuid        not null references public.profiles (id) on delete cascade,
  amount_micros bigint      not null check (amount_micros >= 0),
  expires_at    timestamptz not null,
  created_at    timestamptz not null default now()
);

create index if not exists spend_holds_user_idx on public.spend_holds (user_id, expires_at);

-- What the call will most likely cost, which the seven argument
-- reserve_spend() weighs against the limits (migration
-- 20261124000000_build_lane_holds). Null on a hold the four argument one
-- made, which is read as its worst case.
alter table public.spend_holds add column if not exists expected_micros bigint check (expected_micros >= 0);

-- What an expired hold is charged when it was never let go (section 8.10,
-- migration 20261125000000_proxy_settle):
-- set by the proxy for a call that ended early, null for its worst case.
alter table public.spend_holds add column if not exists charge_micros bigint check (charge_micros >= 0);



-- The memory copy

-- The latest .coere file per account, with the counts read from its manifest.
-- The file is <user id>/memory.coere in the memory bucket; the index the
-- dashboard reads is <user id>/index.json.
create table if not exists public.memory_files (
  user_id            uuid        primary key references public.profiles (id) on delete cascade,
  object_path        text        not null,
  index_path         text,
  bytes              bigint      not null default 0,
  index_bytes        bigint      not null default 0,
  digest             text        not null,
  format_version     text,
  generator_version  text,
  memories           integer     not null default 0,
  entities           integer     not null default 0,
  links              integer     not null default 0,
  chats              integer     not null default 0,
  documents          integer     not null default 0,
  sections           integer     not null default 0,
  includes_quotes    boolean     not null default true,
  includes_sensitive boolean     not null default false,
  device_id          uuid        references public.devices (id) on delete set null,
  uploaded_at        timestamptz not null default now()
);


-- Synced settings

-- One JSON object per account, keyed by the extension's storage keys
-- (section 6.6). version grows on every write so the extension can tell a
-- newer record from its own.
create table if not exists public.user_settings (
  user_id    uuid        primary key references public.profiles (id) on delete cascade,
  settings   jsonb       not null default '{}'::jsonb,
  version    bigint      not null default 0,
  updated_at timestamptz not null default now(),
  updated_by text,

  constraint user_settings_object  check (jsonb_typeof(settings) = 'object'),
  constraint user_settings_size    check (octet_length(settings::text) <= 65536),
  constraint user_settings_by_known check (updated_by is null or updated_by in ('site', 'extension'))
);


-- Logs

-- Feature counts from the extension (section 6.7). Counts and token numbers
-- only, never text. tokens_saved is kept per row as well as in the totals, so
-- a person's imports and transfers can be listed later at no extra cost.
create table if not exists public.app_events (
  id           bigint      generated always as identity primary key,
  user_id      uuid        references public.profiles (id) on delete set null,
  device_id    uuid        references public.devices (id) on delete set null,
  kind         text        not null,
  count        integer     not null,
  tokens_saved bigint      not null default 0,
  created_at   timestamptz not null default now(),

  constraint app_events_kind_known check (kind in (
    'extract_chat', 'extract_all', 'transfer', 'context_import', 'memory_search', 'cori_chat',
    'action_run', 'rewrite', 'voice', 'file_upload', 'memory_built', 'onboarding_done')),
  constraint app_events_count_sane check (count between 1 and 100000),
  constraint app_events_saved_sane check (tokens_saved between 0 and 100000000)
);

create index if not exists app_events_user_idx    on public.app_events (user_id, created_at desc);
create index if not exists app_events_created_idx on public.app_events (created_at desc, kind);

-- Who signed in, failed, connected or was refused. ip_hash is the first 16
-- hex characters of HMAC-SHA256(address, SECURITY_SALT); the address itself
-- is never stored.
create table if not exists public.security_events (
  id         bigint      generated always as identity primary key,
  user_id    uuid        references public.profiles (id) on delete set null,
  org_id     uuid        references public.organizations (id) on delete set null,
  kind       text        not null,
  ip_hash    text,
  country    text,
  created_at timestamptz not null default now(),

  constraint security_events_kind_known check (kind in (
    'sign_in', 'sign_in_failed', 'code_sent', 'sign_up', 'password_set', 'username_set',
    'sign_out', 'device_connected', 'device_revoked', 'token_rejected', 'rate_limited',
    'usage_limited', 'connect_refused', 'memory_deleted', 'account_deleted', 'org_created',
    'org_deleted', 'org_invite_sent', 'org_joined', 'org_left', 'org_member_removed',
    'admin_sign_in', 'admin_sign_in_failed', 'admin_viewed_memory', 'memory_backup_on',
    'admin_set_password', 'admin_set_username'))
);

-- memory_backup_on, admin_set_password and admin_set_username came later, so
-- a project that already has the table takes the wider list here. On a fresh
-- project this changes nothing. Migration 20261203000000_security_core puts
-- the list in a table of its own and makes this constraint a foreign key to
-- it; a second run of this file leaves that key alone, so rows of the later
-- kinds never stop it.
do $$
begin
  if exists (select 1 from pg_catalog.pg_constraint c
              where c.conname = 'security_events_kind_known'
                and c.conrelid = 'public.security_events'::regclass and c.contype = 'f') then
    return;
  end if;
  alter table public.security_events
    drop constraint if exists security_events_kind_known,
    add constraint security_events_kind_known check (kind in (
      'sign_in', 'sign_in_failed', 'code_sent', 'sign_up', 'password_set', 'username_set',
      'sign_out', 'device_connected', 'device_revoked', 'token_rejected', 'rate_limited',
      'usage_limited', 'connect_refused', 'memory_deleted', 'account_deleted', 'org_created',
      'org_deleted', 'org_invite_sent', 'org_joined', 'org_left', 'org_member_removed',
      'admin_sign_in', 'admin_sign_in_failed', 'admin_viewed_memory', 'memory_backup_on',
      'admin_set_password', 'admin_set_username'));
end;
$$;

create index if not exists security_events_created_idx on public.security_events (created_at desc, kind);
create index if not exists security_events_user_idx    on public.security_events (user_id, created_at desc);


-- Running totals (section 15)
--
-- The Statistics page and the dashboards read these instead of adding up the
-- raw logs. They are written only by the functions at the end of this file,
-- in the same call as the event that changes them, so they never drift from
-- the logs by a lost update. The three tables share one set of counters.
--
-- tokens_saved is what the person would have pasted by hand minus what Coere
-- sent, summed over every context import and transfer.
-- memories, entities, links, chats and storage_bytes are set (not added) from
-- the latest memory file, by set_memory_totals().

create table if not exists public.user_totals (
  user_id            uuid        primary key references public.profiles (id) on delete cascade,
  requests           bigint      not null default 0,
  input_tokens       bigint      not null default 0,
  output_tokens      bigint      not null default 0,
  cache_read_tokens  bigint      not null default 0,
  cache_write_tokens bigint      not null default 0,
  cost_micros        bigint      not null default 0,
  tokens_saved       bigint      not null default 0,
  context_imports    bigint      not null default 0,
  transfers          bigint      not null default 0,
  extractions        bigint      not null default 0,
  cori_chats         bigint      not null default 0,
  action_runs        bigint      not null default 0,
  memories           integer     not null default 0,
  entities           integer     not null default 0,
  links              integer     not null default 0,
  chats              integer     not null default 0,
  storage_bytes      bigint      not null default 0,
  updated_at         timestamptz not null default now()
);

-- An organization's totals grow with each member's usage while they are a
-- member, and keep those numbers after the member leaves. Its memory counts
-- are the merged graph's.
create table if not exists public.org_totals (
  org_id             uuid        primary key references public.organizations (id) on delete cascade,
  members            integer     not null default 0,
  requests           bigint      not null default 0,
  input_tokens       bigint      not null default 0,
  output_tokens      bigint      not null default 0,
  cache_read_tokens  bigint      not null default 0,
  cache_write_tokens bigint      not null default 0,
  cost_micros        bigint      not null default 0,
  tokens_saved       bigint      not null default 0,
  context_imports    bigint      not null default 0,
  transfers          bigint      not null default 0,
  extractions        bigint      not null default 0,
  cori_chats         bigint      not null default 0,
  action_runs        bigint      not null default 0,
  memories           integer     not null default 0,
  entities           integer     not null default 0,
  links              integer     not null default 0,
  chats              integer     not null default 0,
  storage_bytes      bigint      not null default 0,
  updated_at         timestamptz not null default now()
);

-- The whole product, one row per UTC day. No foreign keys, so a deleted
-- account's numbers stay in the days they happened. The memory columns are
-- unused today (memory is a level, not a flow) and kept so all three tables
-- share one shape.
create table if not exists public.daily_totals (
  day                date        primary key,
  new_users          integer     not null default 0,
  new_orgs           integer     not null default 0,
  requests           bigint      not null default 0,
  input_tokens       bigint      not null default 0,
  output_tokens      bigint      not null default 0,
  cache_read_tokens  bigint      not null default 0,
  cache_write_tokens bigint      not null default 0,
  cost_micros        bigint      not null default 0,
  tokens_saved       bigint      not null default 0,
  context_imports    bigint      not null default 0,
  transfers          bigint      not null default 0,
  extractions        bigint      not null default 0,
  cori_chats         bigint      not null default 0,
  action_runs        bigint      not null default 0,
  memories           integer     not null default 0,
  entities           integer     not null default 0,
  links              integer     not null default 0,
  chats              integer     not null default 0,
  storage_bytes      bigint      not null default 0,
  updated_at         timestamptz not null default now()
);


-- The developer waitlist (section 16)

-- Written by the /developers/waitlist form's server action. The email is
-- unique and stored lowercase, so a repeat signup is a no-op, not a second row.
create table if not exists public.developer_waitlist (
  id         bigint      generated always as identity primary key,
  email      text        not null unique,
  source     text,
  ip_hash    text,
  created_at timestamptz not null default now(),

  constraint developer_waitlist_email_lower check (email = lower(email)),
  constraint developer_waitlist_email_sane  check (char_length(email) between 3 and 254),
  constraint developer_waitlist_source_sane check (source is null or char_length(source) <= 64)
);

create index if not exists developer_waitlist_created_idx on public.developer_waitlist (created_at desc);


-- Who is interested in a product that is not out yet (section 16)

-- Written by the I'm interested form on /install (connect) and /try-teams
-- (teams). One row per address and product, stored lowercase, so saying it
-- twice is a no-op, not a second row.
create table if not exists public.product_interest (
  id         bigint      generated always as identity primary key,
  email      text        not null,
  product    text        not null,
  source     text,
  ip_hash    text,
  created_at timestamptz not null default now(),

  constraint product_interest_email_product_key unique (email, product),
  constraint product_interest_email_lower check (email = lower(email)),
  constraint product_interest_email_format check (char_length(email) between 3 and 254 and email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'),
  constraint product_interest_product_known check (product in ('connect', 'teams')),
  constraint product_interest_source_sane check (source is null or char_length(source) <= 64)
);

create index if not exists product_interest_product_created_idx on public.product_interest (product, created_at desc);


-- The site's own settings (section 16)

-- Small values the operator changes in /admin without a deploy. Today the
-- launch countdowns: launch.connect for /install and launch.teams for
-- /try-teams, each {"at": "<ISO moment>", "show": true}.
create table if not exists public.site_settings (
  key        text        primary key,
  value      jsonb       not null,
  updated_at timestamptz not null default now(),

  constraint site_settings_key_sane check (key ~ '^[a-z0-9_.]{1,64}$'),
  constraint site_settings_value_object check (jsonb_typeof(value) = 'object' and pg_column_size(value) <= 8192)
);

-- do nothing, so a moment the operator set survives a rerun.
insert into public.site_settings (key, value) values
  ('launch.connect', '{"at": "2026-11-23T17:00:00.000Z", "show": true}'),
  ('launch.teams',   '{"at": "2026-11-23T17:00:00.000Z", "show": true}'),
  ('sign_up.device_accounts', '{"max": 3}')
on conflict (key) do nothing;


-- Organization helpers for the policies
--
-- A policy on org_members that asked org_members "which organization is the
-- caller in?" would run its own policy again and recurse. These two read
-- org_members as their owner (security definer), outside Row Level Security,
-- and return only the caller's own organization and role, so nothing leaks.

create or replace function public.my_org_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select m.org_id from public.org_members m where m.user_id = (select auth.uid());
$$;

create or replace function public.my_org_role()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select m.role from public.org_members m where m.user_id = (select auth.uid());
$$;

revoke all on function public.my_org_id() from public, anon;
revoke all on function public.my_org_role() from public, anon;
grant execute on function public.my_org_id() to authenticated, service_role;
grant execute on function public.my_org_role() to authenticated, service_role;


-- A new account
--
-- Supabase Auth inserts into auth.users on every sign up, by code, link or
-- password, before the address is proven. This makes the profile and the
-- totals row in the same transaction, so there is never an account without
-- them. The username and the count in today's sign ups wait until the email
-- is confirmed (public.welcome_user below), so an address nobody confirms
-- never holds a username or counts as a sign up. An account made already
-- confirmed (by the operator, or with confirmation off) is welcomed at once.

-- The confirmed half of a sign up. The username comes from the sign up form
-- (options.data.username). A username that is malformed or already taken is
-- dropped rather than failing the confirmation: the person can set one later.
create or replace function public.welcome_user(p_user uuid, p_meta jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_username text := lower(btrim(coalesce(p_meta ->> 'username', '')));
begin
  if v_username ~ '^[a-z0-9_]{3,24}$' then
    begin
      update public.profiles set username = v_username, updated_at = now()
      where id = p_user and username is null;
    exception when unique_violation then
      -- The username was taken between the form's check and now.
      null;
    end;
  end if;

  insert into public.daily_totals (day, new_users)
  values ((now() at time zone 'utc')::date, 1)
  on conflict (day) do update
    set new_users = public.daily_totals.new_users + 1, updated_at = now();
end;
$$;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, email, username)
  values (new.id, lower(new.email), null)
  on conflict (id) do nothing;

  insert into public.user_totals (user_id) values (new.id) on conflict (user_id) do nothing;

  if new.email_confirmed_at is not null then
    perform public.welcome_user(new.id, new.raw_user_meta_data);
  end if;

  return new;
end;
$$;

-- The first time an address is confirmed: by the emailed code, the link or
-- an accepted invite.
create or replace function public.handle_user_confirmed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.welcome_user(new.id, new.raw_user_meta_data);
  return new;
end;
$$;

-- Keeps profiles.email in step when a person changes their address, since
-- sign in by username reads the email from the profile.
create or replace function public.handle_user_email()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.profiles set email = lower(new.email), updated_at = now() where id = new.id;
  return new;
end;
$$;

revoke all on function public.welcome_user(uuid, jsonb) from public, anon, authenticated;
revoke all on function public.handle_new_user() from public, anon, authenticated;
revoke all on function public.handle_user_confirmed() from public, anon, authenticated;
revoke all on function public.handle_user_email() from public, anon, authenticated;

drop trigger if exists coere_on_auth_user_created on auth.users;
create trigger coere_on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

drop trigger if exists coere_on_auth_user_confirmed on auth.users;
create trigger coere_on_auth_user_confirmed
  after update of email_confirmed_at on auth.users
  for each row when (old.email_confirmed_at is null and new.email_confirmed_at is not null)
  execute function public.handle_user_confirmed();

drop trigger if exists coere_on_auth_user_email on auth.users;
create trigger coere_on_auth_user_email
  after update of email on auth.users
  for each row when (old.email is distinct from new.email)
  execute function public.handle_user_email();


-- Row Level Security and grants
--
-- Supabase's default privileges grant every new public table to anon and
-- authenticated. So each table first loses all of that, then gets back only
-- what section 10 allows. Privileges decide which columns and verbs a role
-- may use at all; the policies then decide which rows. Tables with no policy
-- (device_codes, usage_daily, usage_model_daily, ai_batches, spend_holds,
-- app_events, security_events, daily_totals, developer_waitlist,
-- product_interest, site_settings) are server only: Row Level Security on
-- with no policy denies every signed in request.

alter table public.plans              enable row level security;
alter table public.profiles           enable row level security;
alter table public.organizations      enable row level security;
alter table public.org_members        enable row level security;
alter table public.org_invites        enable row level security;
alter table public.org_memory         enable row level security;
alter table public.devices            enable row level security;
alter table public.device_codes       enable row level security;
alter table public.usage_events       enable row level security;
alter table public.usage_monthly      enable row level security;
alter table public.usage_daily        enable row level security;
alter table public.usage_model_daily  enable row level security;
alter table public.ai_batches         enable row level security;
alter table public.spend_holds        enable row level security;
alter table public.memory_files       enable row level security;
alter table public.user_settings      enable row level security;
alter table public.app_events         enable row level security;
alter table public.security_events    enable row level security;
alter table public.user_totals        enable row level security;
alter table public.org_totals         enable row level security;
alter table public.daily_totals       enable row level security;
alter table public.developer_waitlist enable row level security;
alter table public.product_interest   enable row level security;
alter table public.site_settings      enable row level security;

revoke all on
  public.plans, public.profiles, public.organizations, public.org_members, public.org_invites,
  public.org_memory, public.devices, public.device_codes, public.usage_events,
  public.usage_monthly, public.usage_daily, public.usage_model_daily, public.ai_batches, public.spend_holds,
  public.memory_files, public.user_settings,
  public.app_events, public.security_events, public.user_totals, public.org_totals,
  public.daily_totals, public.developer_waitlist, public.product_interest, public.site_settings
from anon, authenticated;

-- Stated rather than inherited, as in part 1, so the server keeps working on
-- a project where Supabase's default grants are off.
grant select, insert, update, delete on
  public.plans, public.profiles, public.organizations, public.org_members, public.org_invites,
  public.org_memory, public.devices, public.device_codes, public.usage_events,
  public.usage_monthly, public.usage_daily, public.usage_model_daily, public.ai_batches, public.spend_holds,
  public.memory_files, public.user_settings,
  public.app_events, public.security_events, public.user_totals, public.org_totals,
  public.daily_totals, public.developer_waitlist, public.product_interest, public.site_settings
to service_role;

-- What a signed in person may read. Rows are narrowed by the policies below.
grant select on
  public.organizations, public.org_members, public.org_invites,
  public.org_memory, public.usage_events, public.usage_monthly, public.memory_files,
  public.user_settings, public.user_totals, public.org_totals
to authenticated;

-- plans and profiles: every column but the spend limits and the first
-- build, which are never shown to the person (section 8.10). Column grants,
-- as for devices below, so the limits stay on the server: a select naming
-- one of them (or select *) is refused. The extension reads its own resolved
-- limits through GET /api/v1/account, which the server answers.
grant select (id, name, storage_limit_bytes, requests_per_minute, created_at)
  on public.plans to authenticated;
grant select (id, email, username, display_name, plan_id, status, memory_sync,
              include_sensitive, created_at, updated_at, last_seen_at)
  on public.profiles to authenticated;

-- devices: every column but token_hash. A column grant, not a policy,
-- because policies pick rows and cannot hide a column. A select naming
-- token_hash (or select *) is refused for a signed in person.
grant select (id, user_id, name, token_hint, extension_id, extension_version,
              created_at, last_used_at, revoked_at, revoked_reason)
  on public.devices to authenticated;

-- profiles: a person may change their display name and nothing else. Plan,
-- their limits, the first build, status, username and the memory switches go
-- through the server, which checks what each change is allowed to be.
grant update (display_name) on public.profiles to authenticated;


-- Policies. Each is dropped first so a second run replaces it.

-- Plans are public facts about prices.
drop policy if exists plans_read on public.plans;
create policy plans_read on public.plans
  for select to authenticated using (true);

drop policy if exists profiles_read_own on public.profiles;
create policy profiles_read_own on public.profiles
  for select to authenticated using (id = (select auth.uid()));

drop policy if exists profiles_update_own on public.profiles;
create policy profiles_update_own on public.profiles
  for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

drop policy if exists devices_read_own on public.devices;
create policy devices_read_own on public.devices
  for select to authenticated using (user_id = (select auth.uid()));

drop policy if exists usage_events_read_own on public.usage_events;
create policy usage_events_read_own on public.usage_events
  for select to authenticated using (user_id = (select auth.uid()));

drop policy if exists usage_monthly_read_own on public.usage_monthly;
create policy usage_monthly_read_own on public.usage_monthly
  for select to authenticated using (user_id = (select auth.uid()));

drop policy if exists memory_files_read_own on public.memory_files;
create policy memory_files_read_own on public.memory_files
  for select to authenticated using (user_id = (select auth.uid()));

drop policy if exists user_settings_read_own on public.user_settings;
create policy user_settings_read_own on public.user_settings
  for select to authenticated using (user_id = (select auth.uid()));

drop policy if exists user_totals_read_own on public.user_totals;
create policy user_totals_read_own on public.user_totals
  for select to authenticated using (user_id = (select auth.uid()));

-- Organization rows: members only. my_org_id() is null for a person in no
-- organization, and null equals nothing, so they see none.
drop policy if exists organizations_read_member on public.organizations;
create policy organizations_read_member on public.organizations
  for select to authenticated using (id = (select public.my_org_id()));

drop policy if exists org_members_read_member on public.org_members;
create policy org_members_read_member on public.org_members
  for select to authenticated using (org_id = (select public.my_org_id()));

drop policy if exists org_memory_read_member on public.org_memory;
create policy org_memory_read_member on public.org_memory
  for select to authenticated using (org_id = (select public.my_org_id()));

drop policy if exists org_totals_read_member on public.org_totals;
create policy org_totals_read_member on public.org_totals
  for select to authenticated using (org_id = (select public.my_org_id()));

-- Invites: the organization's admins, and the invited person, who is not a
-- member yet and reads only the invites made for their own account.
drop policy if exists org_invites_read_admin on public.org_invites;
create policy org_invites_read_admin on public.org_invites
  for select to authenticated using (
    org_id = (select public.my_org_id()) and (select public.my_org_role()) = 'admin');

drop policy if exists org_invites_read_own on public.org_invites;
create policy org_invites_read_own on public.org_invites
  for select to authenticated using (user_id = (select auth.uid()));


-- Storage
--
-- One private bucket. Each person's files sit under a folder named by their
-- user id; the organizations' merged graphs sit under org/. Uploads come only
-- through signed upload URLs the server makes, so no policy allows insert or
-- update. A signed in person may read and delete their own folder and
-- nothing else: org/ never matches a user id, so the shared graphs are read
-- through the server, which checks membership first.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('memory', 'memory', false, 52428800,
        array['application/vnd.coere.memory+zip', 'application/json'])
on conflict (id) do update
  set public             = false,
      file_size_limit    = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists coere_memory_read_own on storage.objects;
create policy coere_memory_read_own on storage.objects
  for select to authenticated using (
    bucket_id = 'memory' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists coere_memory_delete_own on storage.objects;
create policy coere_memory_delete_own on storage.objects
  for delete to authenticated using (
    bucket_id = 'memory' and (storage.foldername(name))[1] = (select auth.uid())::text);


-- Server functions (Appendix A)
--
-- Each turns a read then write into one database call, so concurrent
-- requests cannot lose an update, and so a counter and the event behind it
-- are written together or not at all. All are security invoker: the only
-- caller is the server's secret key (service_role), which bypasses Row Level
-- Security. They are revoked from everyone else at the end.
--
-- Months and days are UTC, so a total means the same thing wherever the
-- server runs.

-- One account's spend limits (section 8.10), each resolved (the person's
-- own when the operator set one, else the plan's) and beside the spend it is
-- checked against. Until the first memory build has finished, the first
-- build allowance applies in place of the monthly and daily limits, against
-- everything spent since the free build began, and the month and the day
-- count nothing. After, the monthly limit applies to this UTC month's spend
-- and the daily limit to this UTC day's, each less what the first build
-- spent, so the free build never counts against either: in the month or on
-- the day the build finished, only spend after it counts. A null daily limit
-- means none, which is true of every seeded plan. The lifetime limit (null
-- means none) applies always, against everything. first_build_cost_micros is
-- 0 once the build is done. No row for no account.
create or replace function public.spend_state(p_user uuid)
returns table (
  monthly_limit_micros bigint, month_cost_micros bigint,
  lifetime_limit_micros bigint, lifetime_cost_micros bigint,
  daily_limit_micros bigint, day_cost_micros bigint,
  first_build_done boolean, first_build_limit_micros bigint, first_build_cost_micros bigint)
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce(p.monthly_limit_micros, pl.monthly_limit_micros),
         (case when p.first_build_at is null then 0
               when p.first_build_at >= date_trunc('month', now() at time zone 'utc') at time zone 'utc'
               then greatest(coalesce(ut.cost_micros, 0) - p.first_build_mark_micros, 0)
               else coalesce(um.cost_micros, 0) end)::bigint,
         coalesce(p.lifetime_limit_micros, pl.lifetime_limit_micros),
         coalesce(ut.cost_micros, 0)::bigint,
         coalesce(p.daily_limit_micros, pl.daily_limit_micros),
         (case when p.first_build_at is null then 0
               when p.first_build_at >= date_trunc('day', now() at time zone 'utc') at time zone 'utc'
               then greatest(coalesce(ut.cost_micros, 0) - p.first_build_mark_micros, 0)
               else coalesce(ud.cost_micros, 0) end)::bigint,
         p.first_build_at is not null,
         coalesce(p.first_build_limit_micros, pl.first_build_limit_micros),
         (case when p.first_build_at is null
               then greatest(coalesce(ut.cost_micros, 0) - p.first_build_mark_micros, 0)
               else 0 end)::bigint
    from public.profiles p
    join public.plans pl on pl.id = p.plan_id
    left join public.user_totals ut on ut.user_id = p.id
    left join public.usage_monthly um
      on um.user_id = p.id and um.month = date_trunc('month', now() at time zone 'utc')::date
    left join public.usage_daily ud on ud.user_id = p.id and ud.day = (now() at time zone 'utc')::date
   where p.id = p_user;
$$;

-- Checks a device token and returns everything a metered call needs: the
-- account, the organization, and spend_state()'s limits and spend, so the
-- gate needs no second call. Each limit is already resolved: the person's
-- own when the operator set one, else the plan's. first_build_done says
-- whether the first build allowance or the monthly and daily limits apply.
-- No row means unknown or revoked, and the route answers signed_out.
-- last_used_at and last_seen_at are touched at most every 5 minutes, so a
-- busy extension does not write a row on every request.
create or replace function public.device_auth(p_token_hash text)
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
declare
  v_device public.devices%rowtype;
begin
  select d.* into v_device
    from public.devices d
   where d.token_hash = p_token_hash and d.revoked_at is null;
  if not found then
    return;
  end if;

  if v_device.last_used_at is null or v_device.last_used_at < now() - interval '5 minutes' then
    update public.devices d set last_used_at = now() where d.id = v_device.id;
    update public.profiles p set last_seen_at = now() where p.id = v_device.user_id;
  end if;

  return query
    select v_device.id, p.id, p.status, p.plan_id,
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
     where p.id = v_device.user_id;
end;
$$;

-- Logs one metered call and adds it to this month's and today's spend, the
-- person's totals, their organization's totals, today's totals and today's
-- row for its model. A call with no user (it should not happen) still counts
-- in the day, so cost is never lost.
create or replace function public.record_usage(
  p_user uuid, p_device uuid, p_kind text, p_model text,
  p_input bigint, p_output bigint, p_cache_write bigint, p_cache_read bigint,
  p_cost_micros bigint, p_status integer, p_duration_ms integer, p_request_id text
) returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_month  date   := date_trunc('month', now() at time zone 'utc')::date;
  v_day    date   := (now() at time zone 'utc')::date;
  v_in     bigint := greatest(coalesce(p_input, 0), 0);
  v_out    bigint := greatest(coalesce(p_output, 0), 0);
  v_cw     bigint := greatest(coalesce(p_cache_write, 0), 0);
  v_cr     bigint := greatest(coalesce(p_cache_read, 0), 0);
  v_cost   bigint := greatest(coalesce(p_cost_micros, 0), 0);
  v_org    uuid;
begin
  insert into public.usage_events
    (user_id, device_id, kind, model, input_tokens, output_tokens, cache_write_tokens,
     cache_read_tokens, cost_micros, status, duration_ms, request_id)
  values
    (p_user, p_device, p_kind, p_model, v_in, v_out, v_cw, v_cr, v_cost,
     p_status::smallint, p_duration_ms, p_request_id);

  if p_user is not null then
    insert into public.usage_monthly as t (user_id, month, requests, input_tokens, output_tokens, cost_micros)
    values (p_user, v_month, 1, v_in, v_out, v_cost)
    on conflict (user_id, month) do update
      set requests      = t.requests + 1,
          input_tokens  = t.input_tokens + excluded.input_tokens,
          output_tokens = t.output_tokens + excluded.output_tokens,
          cost_micros   = t.cost_micros + excluded.cost_micros,
          updated_at    = now();

    insert into public.usage_daily as t
      (user_id, day, requests, input_tokens, output_tokens, cache_write_tokens, cache_read_tokens, cost_micros)
    values (p_user, v_day, 1, v_in, v_out, v_cw, v_cr, v_cost)
    on conflict (user_id, day) do update
      set requests           = t.requests + 1,
          input_tokens       = t.input_tokens + excluded.input_tokens,
          output_tokens      = t.output_tokens + excluded.output_tokens,
          cache_write_tokens = t.cache_write_tokens + excluded.cache_write_tokens,
          cache_read_tokens  = t.cache_read_tokens + excluded.cache_read_tokens,
          cost_micros        = t.cost_micros + excluded.cost_micros,
          updated_at         = now();

    insert into public.user_totals as t
      (user_id, requests, input_tokens, output_tokens, cache_write_tokens, cache_read_tokens, cost_micros)
    values (p_user, 1, v_in, v_out, v_cw, v_cr, v_cost)
    on conflict (user_id) do update
      set requests           = t.requests + 1,
          input_tokens       = t.input_tokens + excluded.input_tokens,
          output_tokens      = t.output_tokens + excluded.output_tokens,
          cache_write_tokens = t.cache_write_tokens + excluded.cache_write_tokens,
          cache_read_tokens  = t.cache_read_tokens + excluded.cache_read_tokens,
          cost_micros        = t.cost_micros + excluded.cost_micros,
          updated_at         = now();

    select m.org_id into v_org from public.org_members m where m.user_id = p_user;
    if v_org is not null then
      insert into public.org_totals as t
        (org_id, requests, input_tokens, output_tokens, cache_write_tokens, cache_read_tokens, cost_micros)
      values (v_org, 1, v_in, v_out, v_cw, v_cr, v_cost)
      on conflict (org_id) do update
        set requests           = t.requests + 1,
            input_tokens       = t.input_tokens + excluded.input_tokens,
            output_tokens      = t.output_tokens + excluded.output_tokens,
            cache_write_tokens = t.cache_write_tokens + excluded.cache_write_tokens,
            cache_read_tokens  = t.cache_read_tokens + excluded.cache_read_tokens,
            cost_micros        = t.cost_micros + excluded.cost_micros,
            updated_at         = now();
    end if;
  end if;

  insert into public.daily_totals as t
    (day, requests, input_tokens, output_tokens, cache_write_tokens, cache_read_tokens, cost_micros)
  values (v_day, 1, v_in, v_out, v_cw, v_cr, v_cost)
  on conflict (day) do update
    set requests           = t.requests + 1,
        input_tokens       = t.input_tokens + excluded.input_tokens,
        output_tokens      = t.output_tokens + excluded.output_tokens,
        cache_write_tokens = t.cache_write_tokens + excluded.cache_write_tokens,
        cache_read_tokens  = t.cache_read_tokens + excluded.cache_read_tokens,
        cost_micros        = t.cost_micros + excluded.cost_micros,
        updated_at         = now();

  insert into public.usage_model_daily as t
    (day, model, requests, input_tokens, output_tokens, cache_write_tokens, cache_read_tokens, cost_micros)
  values (v_day, coalesce(left(p_model, 64), ''), 1, v_in, v_out, v_cw, v_cr, v_cost)
  on conflict (day, model) do update
    set requests           = t.requests + 1,
        input_tokens       = t.input_tokens + excluded.input_tokens,
        output_tokens      = t.output_tokens + excluded.output_tokens,
        cache_write_tokens = t.cache_write_tokens + excluded.cache_write_tokens,
        cache_read_tokens  = t.cache_read_tokens + excluded.cache_read_tokens,
        cost_micros        = t.cost_micros + excluded.cost_micros,
        updated_at         = now();
end;
$$;

-- Meters a batch's results once: marks the batch metered and writes one
-- usage row per model in the same transaction. If any write fails, the mark
-- rolls back with it, so the next full read of the results meters again
-- rather than the cost being lost. False when the batch is not the caller's
-- or was metered already. p_rows: [{"model", "input", "output",
-- "cacheWrite", "cacheRead", "costMicros"}], one per model.
create or replace function public.meter_batch(
  p_user uuid, p_device uuid, p_batch text, p_rows jsonb,
  p_status integer, p_duration_ms integer, p_request_id text
) returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  r record;
begin
  update public.ai_batches set metered_at = now()
   where id = p_batch and user_id = p_user and metered_at is null;
  if not found then
    return false;
  end if;

  for r in
    select * from jsonb_to_recordset(coalesce(p_rows, '[]'::jsonb)) as x(
      model text, input bigint, output bigint, "cacheWrite" bigint, "cacheRead" bigint, "costMicros" bigint)
  loop
    perform public.record_usage(p_user, p_device, 'batch_result', r.model,
      r.input, r.output, r."cacheWrite", r."cacheRead", r."costMicros",
      p_status, p_duration_ms, p_request_id);
  end loop;
  return true;
end;
$$;

-- Holds a metered call's worst case against the account's limits before it
-- is forwarded (docs/accounts.md 8.10). The profile row is locked, so two
-- calls of one account never both pass on the same headroom. Pending spend
-- is every live hold plus the reservation of each batch not yet metered. A
-- message must fit whole. A batch may start while nothing is over a limit:
-- its worst case is far above what it costs, so asking it to fit would
-- refuse every batch of a small plan; its reservation then holds everything
-- else back until its results are metered. A batch whose results were never
-- read in 30 days (they expire after 29) is charged its reservation here.
-- Each limit is spend_state()'s, checked against its spend plus every
-- pending hold and reservation: the lifetime limit always, the first build
-- allowance until the first build has finished, and after it the monthly
-- limit and the daily limit when there is one. So any of them can be passed
-- by one batch at most. Answers the hold's id, or which limit refused it:
-- lifetime, first_build, monthly or daily, the one that lasts longest first.
-- A message that would fit but for other messages still in flight is
-- refused as 'pending' instead: their holds go within seconds, so the
-- proxy answers it as a short per minute wait, never as a spent limit
-- that would hold the extension's queue for an hour.
create or replace function public.reserve_spend(
  p_user uuid, p_amount bigint, p_ttl_seconds integer, p_batch boolean
) returns table (hold_id uuid, refused text)
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_amount  bigint := greatest(coalesce(p_amount, 0), 0);
  v_need    bigint;
  v_held    bigint;
  v_alone   bigint;
  v_id      uuid;
  s         record;
  r         record;
begin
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

  delete from public.spend_holds h where h.user_id = p_user and h.expires_at <= now();

  -- What a limit must still hold above the spend already recorded: every
  -- pending hold and reservation, plus a message's whole worst case. For a
  -- batch it is 1 micro dollar, so in whole numbers "spend + need > limit"
  -- means the limit is already reached.
  select coalesce(sum(h.amount_micros), 0) into v_held from public.spend_holds h where h.user_id = p_user;
  -- What the call needs with no message hold beside it: batches not yet metered stay, since one
  -- may hold for hours, and a refusal they cause is a spent limit as before.
  v_alone := (select coalesce(sum(b.reserved_micros), 0) from public.ai_batches b where b.user_id = p_user and b.metered_at is null)
    + case when p_batch then 1 else v_amount end;
  v_need := v_held + v_alone;
  select * into s from public.spend_state(p_user);

  if s.lifetime_limit_micros is not null and s.lifetime_cost_micros + v_need > s.lifetime_limit_micros then
    return query select null::uuid,
      case when not p_batch and v_held > 0 and s.lifetime_cost_micros + v_alone <= s.lifetime_limit_micros
        then 'pending' else 'lifetime' end;
    return;
  end if;
  if not s.first_build_done and s.first_build_cost_micros + v_need > s.first_build_limit_micros then
    return query select null::uuid,
      case when not p_batch and v_held > 0 and s.first_build_cost_micros + v_alone <= s.first_build_limit_micros
        then 'pending' else 'first_build' end;
    return;
  end if;
  if s.first_build_done and s.month_cost_micros + v_need > s.monthly_limit_micros then
    return query select null::uuid,
      case when not p_batch and v_held > 0 and s.month_cost_micros + v_alone <= s.monthly_limit_micros
        then 'pending' else 'monthly' end;
    return;
  end if;
  if s.first_build_done and s.daily_limit_micros is not null and s.day_cost_micros + v_need > s.daily_limit_micros then
    return query select null::uuid,
      case when not p_batch and v_held > 0 and s.day_cost_micros + v_alone <= s.daily_limit_micros
        then 'pending' else 'daily' end;
    return;
  end if;

  insert into public.spend_holds (user_id, amount_micros, expires_at)
  values (p_user, v_amount, now() + make_interval(secs => greatest(coalesce(p_ttl_seconds, 0), 1)))
  returning id into v_id;
  return query select v_id, null::text;
end;
$$;

-- The seven argument reserve_spend (migration 20261124000000_build_lane_holds),
-- which the site calls from 2026-11-24 so a memory build can run more calls
-- at once. Each hold keeps its expected cost beside its worst case: a
-- message waits as `pending` when spend plus every hold's expected cost would
-- pass a limit, and as `concurrency` when the account has p_max_live holds
-- or every worst case in flight would pass a limit by more than p_overrun.
-- The four argument one above stays as it was for a site not yet updated.
-- Migration 20261125000000_proxy_settle adds two rules: while the account is
-- in its first build, the call is refused as `site_budget` once today's first
-- build spend across the site, with every first build batch not yet
-- metered and the call's own cost (a batch's worst case), passes
-- budget.first_build_daily; and a batch that only the message holds in
-- flight keep from fitting is `pending`.
-- Holds a call's spend before it is forwarded, as the four argument
-- reserve_spend does, with the rules above. p_expected is the call's
-- expected cost, never read above p_amount, its worst case. Answers the
-- hold's id, or why not: the spent limit (lifetime, first_build, monthly or
-- daily, the one that lasts longest first), then `pending`, then
-- `concurrency`. A spent limit comes first so the extension waits for it as
-- it should, and `pending` before `concurrency` since near a limit the
-- longer wait is the right one.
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

-- From migration 20261125000000_proxy_settle (docs/accounts.md 8.4, 8.9,
-- 8.10, 16): the site wide first build budget, one settle call per metered
-- answer, one call to store a new batch, a durable sign up limit and a daily
-- bound on feature counts per account.

-- The site wide first build budget ------------------------------------------

-- First build spend across every account, per UTC day: what accounts still
-- in their first build were charged. Kept by the trigger below, so reading
-- it is one row. No foreign key, so a deleted account's spend stays.
create table if not exists public.first_build_daily (
  day         date        primary key,
  cost_micros bigint      not null default 0,
  updated_at  timestamptz not null default now()
);

alter table public.first_build_daily enable row level security;
revoke all on public.first_build_daily from anon, authenticated;
grant select, insert, update, delete on public.first_build_daily to service_role;

-- Adds each usage row of an account still in its first build to today's row.
create or replace function public.count_first_build_spend()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if new.user_id is not null and new.cost_micros > 0
     and exists (select 1 from public.profiles p where p.id = new.user_id and p.first_build_at is null) then
    insert into public.first_build_daily as t (day, cost_micros)
    values ((new.created_at at time zone 'utc')::date, new.cost_micros)
    on conflict (day) do update
      set cost_micros = t.cost_micros + excluded.cost_micros,
          updated_at  = now();
  end if;
  return new;
end;
$$;

drop trigger if exists coere_count_first_build_spend on public.usage_events;
create trigger coere_count_first_build_spend
  after insert on public.usage_events
  for each row execute function public.count_first_build_spend();

-- $1,000 a day across every first build: a hundred whole first builds. The
-- operator changes it in the SQL editor, or deletes the row for no ceiling.
-- do nothing, so a value the operator set survives a rerun.
insert into public.site_settings (key, value) values
  ('budget.first_build_daily', '{"micros": 1000000000}')
on conflict (key) do nothing;


-- One settle call per metered answer -----------------------------------------

-- Records a call's usage rows, one per model that ran, then lets its hold go,
-- in one transaction. A failed write rolls the delete back with it, so the
-- hold keeps counting until it runs out instead of vanishing with the cost
-- unrecorded. p_rows: [{"model", "input", "output", "cacheWrite",
-- "cacheRead", "costMicros"}], as meter_batch takes them. A null p_hold
-- only records.
create or replace function public.settle_call(
  p_hold uuid, p_user uuid, p_device uuid, p_kind text, p_rows jsonb,
  p_status integer, p_duration_ms integer, p_request_id text
) returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  r record;
begin
  for r in
    select * from jsonb_to_recordset(coalesce(p_rows, '[]'::jsonb)) as x(
      model text, input bigint, output bigint, "cacheWrite" bigint, "cacheRead" bigint, "costMicros" bigint)
  loop
    perform public.record_usage(p_user, p_device, p_kind, r.model,
      r.input, r.output, r."cacheWrite", r."cacheRead", r."costMicros",
      p_status, p_duration_ms, p_request_id);
  end loop;
  if p_hold is not null then
    delete from public.spend_holds h where h.id = p_hold and h.user_id = p_user;
  end if;
  return true;
end;
$$;

revoke all on function public.settle_call(uuid, uuid, uuid, text, jsonb, integer, integer, text) from public, anon, authenticated;
grant execute on function public.settle_call(uuid, uuid, uuid, text, jsonb, integer, integer, text) to service_role;


-- One call to store a new batch ----------------------------------------------

-- Stores a new batch as its caller's, with its worst case as its
-- reservation, and lets the create's hold go in the same transaction, so
-- the cost is never held twice: a hold left behind is charged its worst
-- case when it runs out, beside the batch's own reservation. Answers false,
-- and keeps the hold, when the id is already another account's.
create or replace function public.store_batch(
  p_hold uuid, p_id text, p_user uuid, p_device uuid, p_request_count integer, p_reserved bigint
) returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
begin
  insert into public.ai_batches (id, user_id, device_id, request_count, reserved_micros)
  values (p_id, p_user, p_device, greatest(coalesce(p_request_count, 0), 0), greatest(coalesce(p_reserved, 0), 0))
  on conflict (id) do nothing;
  if not exists (select 1 from public.ai_batches b where b.id = p_id and b.user_id = p_user) then
    return false;
  end if;
  if p_hold is not null then
    delete from public.spend_holds h where h.id = p_hold and h.user_id = p_user;
  end if;
  return true;
end;
$$;

revoke all on function public.store_batch(uuid, text, uuid, uuid, integer, bigint) from public, anon, authenticated;
grant execute on function public.store_batch(uuid, text, uuid, uuid, integer, bigint) to service_role;


-- A durable sign up limit -----------------------------------------------------

-- Sign up attempts per address, as the keyed hash security_events uses, in a
-- fixed window. Server only. A row is reused when its window has ended.
create table if not exists public.sign_up_attempts (
  ip_hash      text        primary key,
  window_start timestamptz not null default now(),
  attempts     integer     not null default 0,

  constraint sign_up_attempts_hash_sane check (ip_hash ~ '^[0-9a-f]{1,64}$')
);

alter table public.sign_up_attempts enable row level security;
revoke all on public.sign_up_attempts from anon, authenticated;
grant select, insert, update, delete on public.sign_up_attempts to service_role;

-- Counts one attempt for the address and answers true when it is past
-- p_max in the window of p_window_seconds. Old rows are cleared now and then.
create or replace function public.hit_sign_up_limit(p_hash text, p_max integer, p_window_seconds integer)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_window interval := make_interval(secs => greatest(coalesce(p_window_seconds, 0), 1));
  v_count  integer;
begin
  insert into public.sign_up_attempts as t (ip_hash, window_start, attempts)
  values (p_hash, now(), 1)
  on conflict (ip_hash) do update
    set attempts     = case when t.window_start <= now() - v_window then 1 else t.attempts + 1 end,
        window_start = case when t.window_start <= now() - v_window then now() else t.window_start end
  returning attempts into v_count;
  if random() < 0.01 then
    delete from public.sign_up_attempts a where a.window_start < now() - interval '1 day';
  end if;
  return v_count > greatest(coalesce(p_max, 1), 1);
end;
$$;

revoke all on function public.hit_sign_up_limit(text, integer, integer) from public, anon, authenticated;
grant execute on function public.hit_sign_up_limit(text, integer, integer) to service_role;


-- A daily bound on feature counts --------------------------------------------

-- record_app_events, with each entry clamped to what the account has left
-- today across all its devices: p_day_count per kind, and p_day_saved tokens
-- saved in all. A device token costs nothing to mint, so a bound per device
-- would bound nothing. An entry with nothing left is dropped. Calls of one
-- account take turns, so two at once cannot both spend the same room. A call
-- with no account is not bounded; the events route always names one.
create or replace function public.record_app_events_capped(
  p_user uuid, p_device uuid, p_events jsonb, p_day_count integer, p_day_saved bigint
) returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_since  timestamptz := date_trunc('day', now() at time zone 'utc') at time zone 'utc';
  v_saved  bigint;
  v_out    jsonb := '[]'::jsonb;
  v_count  integer;
  v_keep   bigint;
  e        record;
begin
  if p_events is null or jsonb_typeof(p_events) <> 'array' or jsonb_array_length(p_events) = 0 then
    return;
  end if;
  if p_user is not null then
    perform pg_advisory_xact_lock(hashtextextended('app_events:' || p_user::text, 0));
  end if;
  v_saved := greatest(coalesce(p_day_saved, 0) - coalesce((select sum(a.tokens_saved) from public.app_events a
    where p_user is not null and a.user_id = p_user and a.created_at >= v_since), 0), 0);

  for e in
    select x.kind, x.count, x."tokensSaved" as saved
      from jsonb_to_recordset(p_events) as x(kind text, count integer, "tokensSaved" bigint)
  loop
    v_count := least(greatest(coalesce(e.count, 0), 0), greatest(coalesce(p_day_count, 0) - coalesce((select sum(a.count) from public.app_events a
      where p_user is not null and a.user_id = p_user and a.created_at >= v_since and a.kind = e.kind), 0), 0))::integer;
    continue when v_count < 1;
    if e.saved is null then
      v_out := v_out || jsonb_build_array(jsonb_build_object('kind', e.kind, 'count', v_count));
    else
      v_keep := least(greatest(e.saved, 0), v_saved);
      v_saved := v_saved - v_keep;
      v_out := v_out || jsonb_build_array(jsonb_build_object('kind', e.kind, 'count', v_count, 'tokensSaved', v_keep));
    end if;
  end loop;

  perform public.record_app_events(p_user, p_device, v_out);
end;
$$;

revoke all on function public.record_app_events_capped(uuid, uuid, jsonb, integer, bigint) from public, anon, authenticated;
grant execute on function public.record_app_events_capped(uuid, uuid, jsonb, integer, bigint) to service_role;


-- A batch deleted before its results were metered can never be read again,
-- so it is charged its reservation, its worst case. The extension deletes a
-- batch only after reading its results through the proxy, which meters it
-- first, so this charges only a batch someone chose not to read.
create or replace function public.charge_unmetered_batch(p_user uuid, p_batch text)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_device   uuid;
  v_reserved bigint;
begin
  update public.ai_batches b set metered_at = now()
   where b.id = p_batch and b.user_id = p_user and b.metered_at is null
  returning b.device_id, b.reserved_micros into v_device, v_reserved;
  if found and v_reserved > 0 then
    perform public.record_usage(p_user, v_device, 'batch_result', null, 0, 0, 0, 0,
      v_reserved, 200, 0, left(p_batch, 120));
  end if;
end;
$$;

-- Stores one batch of feature counts from the extension and adds it to the
-- person's, their organization's and today's totals. tokensSaved counts only
-- on context_import and transfer; the route already refuses it elsewhere,
-- and this ignores it elsewhere too, so a direct caller cannot inflate it.
-- The first memory_built marks the free first build done (first_build_at),
-- which ends the first build allowance and starts the monthly limit (and
-- the daily one, when set); a later one changes nothing.
create or replace function public.record_app_events(p_user uuid, p_device uuid, p_events jsonb)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_day         date := (now() at time zone 'utc')::date;
  v_org         uuid;
  v_imports     bigint;
  v_transfers   bigint;
  v_extractions bigint;
  v_cori        bigint;
  v_actions     bigint;
  v_saved       bigint;
  v_builds      bigint;
begin
  if p_events is null or jsonb_typeof(p_events) <> 'array' or jsonb_array_length(p_events) = 0 then
    return;
  end if;

  -- One statement: the CTE stores the rows and the select adds them up, so
  -- the batch is parsed once.
  with batch as (
    select e.kind, e.count,
           case when e.kind in ('context_import', 'transfer')
                then greatest(coalesce(e."tokensSaved", 0), 0) else 0 end as saved
      from jsonb_to_recordset(p_events) as e(kind text, count integer, "tokensSaved" bigint)
  ), stored as (
    insert into public.app_events (user_id, device_id, kind, count, tokens_saved)
    select p_user, p_device, b.kind, b.count, b.saved from batch b
  )
  select coalesce(sum(b.count) filter (where b.kind = 'context_import'), 0),
         coalesce(sum(b.count) filter (where b.kind = 'transfer'), 0),
         coalesce(sum(b.count) filter (where b.kind in ('extract_chat', 'extract_all')), 0),
         coalesce(sum(b.count) filter (where b.kind = 'cori_chat'), 0),
         coalesce(sum(b.count) filter (where b.kind in ('action_run', 'rewrite', 'voice')), 0),
         coalesce(sum(b.saved), 0),
         coalesce(sum(b.count) filter (where b.kind = 'memory_built'), 0)
    into v_imports, v_transfers, v_extractions, v_cori, v_actions, v_saved, v_builds
    from batch b;

  if p_user is not null and v_builds > 0 then
    update public.profiles p
       set first_build_at = now(),
           first_build_mark_micros = coalesce((select ut.cost_micros from public.user_totals ut where ut.user_id = p_user), 0)
     where p.id = p_user and p.first_build_at is null;
  end if;

  if p_user is not null then
    insert into public.user_totals as t
      (user_id, context_imports, transfers, extractions, cori_chats, action_runs, tokens_saved)
    values (p_user, v_imports, v_transfers, v_extractions, v_cori, v_actions, v_saved)
    on conflict (user_id) do update
      set context_imports = t.context_imports + excluded.context_imports,
          transfers       = t.transfers + excluded.transfers,
          extractions     = t.extractions + excluded.extractions,
          cori_chats      = t.cori_chats + excluded.cori_chats,
          action_runs     = t.action_runs + excluded.action_runs,
          tokens_saved    = t.tokens_saved + excluded.tokens_saved,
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

-- Sets an organization's member count and memory columns from its rows.
-- Memory counts are the merged graph's (org_memory): facts are its memories,
-- relations its links, sources its chats. storage_bytes is the merged
-- index's size. The server calls it after merging the graph, and after a
-- member joins, leaves or is removed.
create or replace function public.set_org_memory_totals(p_org uuid)
returns void
language sql
security invoker
set search_path = ''
as $$
  insert into public.org_totals as t (org_id, members, memories, entities, links, chats, storage_bytes)
  select o.id,
         (select count(*)::integer from public.org_members m where m.org_id = o.id),
         coalesce(om.facts, 0), coalesce(om.entities, 0), coalesce(om.relations, 0),
         coalesce(om.sources, 0), coalesce(om.index_bytes, 0)
    from public.organizations o
    left join public.org_memory om on om.org_id = o.id
   where o.id = p_org
  on conflict (org_id) do update
    set members       = excluded.members,
        memories      = excluded.memories,
        entities      = excluded.entities,
        links         = excluded.links,
        chats         = excluded.chats,
        storage_bytes = excluded.storage_bytes,
        updated_at    = now();
$$;

-- Sets a person's memory columns from their latest memory file (zero when
-- they have none), then their organization's. Called after a commit and
-- after the file is deleted. A person with no profile (a deleted account)
-- is skipped.
create or replace function public.set_memory_totals(p_user uuid)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_org uuid;
begin
  insert into public.user_totals as t (user_id, memories, entities, links, chats, storage_bytes)
  select p.id, coalesce(f.memories, 0), coalesce(f.entities, 0), coalesce(f.links, 0),
         coalesce(f.chats, 0), coalesce(f.bytes, 0)
    from public.profiles p
    left join public.memory_files f on f.user_id = p.id
   where p.id = p_user
  on conflict (user_id) do update
    set memories      = excluded.memories,
        entities      = excluded.entities,
        links         = excluded.links,
        chats         = excluded.chats,
        storage_bytes = excluded.storage_bytes,
        updated_at    = now();

  select m.org_id into v_org from public.org_members m where m.user_id = p_user;
  if v_org is not null then
    perform public.set_org_memory_totals(v_org);
  end if;
end;
$$;

-- The operator's call from the admin panel: makes an organization, its
-- graph and totals rows, and its first admin, all or nothing, and counts it
-- in today's totals. p_plan null means 'team'. An admin already in an
-- organization is refused with the message 'already_in_org'. A slug in use
-- fails with unique_violation (23505) on organizations_slug_key, so the
-- caller can try another. The unique user_id on org_members also stops two
-- creates racing for the same person.
create or replace function public.create_organization(p_name text, p_slug text, p_admin uuid, p_plan text)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_org uuid;
begin
  if exists (select 1 from public.org_members m where m.user_id = p_admin) then
    raise exception 'already_in_org' using errcode = 'P0001';
  end if;

  insert into public.organizations (name, slug, plan_id)
  values (btrim(p_name), lower(btrim(p_slug)), coalesce(p_plan, 'team'))
  returning id into v_org;

  insert into public.org_members (org_id, user_id, role, added_by)
  values (v_org, p_admin, 'admin', 'operator');
  insert into public.org_memory (org_id) values (v_org) on conflict (org_id) do nothing;
  insert into public.org_totals (org_id, members) values (v_org, 1)
  on conflict (org_id) do update set members = 1, updated_at = now();

  insert into public.daily_totals as t (day, new_orgs)
  values ((now() at time zone 'utc')::date, 1)
  on conflict (day) do update set new_orgs = t.new_orgs + 1, updated_at = now();

  return v_org;
end;
$$;

-- Demotes or removes a member while keeping the rule that an organization
-- always has an admin (section 14.1). The organization row is locked, so
-- two admins demoting each other, or leaving, at the same moment are
-- counted one after the other instead of both seeing two admins. Answers
-- 'ok', 'last_admin' or 'not_member'. The operator's own actions do not go
-- through here.
create or replace function public.org_drop_member(p_org uuid, p_user uuid, p_action text)
returns text
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_role   text;
  v_admins integer;
begin
  if p_action not in ('demote', 'remove') then
    raise exception 'unknown action %', p_action;
  end if;
  perform 1 from public.organizations o where o.id = p_org for update;
  select m.role into v_role from public.org_members m where m.org_id = p_org and m.user_id = p_user;
  if not found then
    return 'not_member';
  end if;
  if v_role = 'admin' then
    select count(*) into v_admins from public.org_members m where m.org_id = p_org and m.role = 'admin';
    if v_admins <= 1 then
      return 'last_admin';
    end if;
  end if;
  if p_action = 'demote' then
    update public.org_members m set role = 'member' where m.org_id = p_org and m.user_id = p_user;
  else
    delete from public.org_members m where m.org_id = p_org and m.user_id = p_user;
  end if;
  return 'ok';
end;
$$;

-- Accepts an invite for the signed in person and returns the organization's
-- id. The invite row is locked first, so two presses cannot both join.
-- Refusals, by message:
--   invite_not_found  no such invite, made for another account, or already
--                     accepted, declined or revoked (someone else's invite
--                     looks absent, so ids cannot be probed)
--   invite_expired    past its 7 days
--   already_in_org    the person is already in an organization
create or replace function public.accept_org_invite(p_user uuid, p_invite uuid)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_invite public.org_invites%rowtype;
begin
  select i.* into v_invite
    from public.org_invites i
   where i.id = p_invite
     for update;

  if not found or v_invite.user_id <> p_user or v_invite.accepted_at is not null
     or v_invite.declined_at is not null or v_invite.revoked_at is not null then
    raise exception 'invite_not_found' using errcode = 'P0001';
  end if;
  if v_invite.expires_at <= now() then
    raise exception 'invite_expired' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.org_members m where m.user_id = p_user) then
    raise exception 'already_in_org' using errcode = 'P0001';
  end if;

  insert into public.org_members (org_id, user_id, role, added_by)
  values (v_invite.org_id, p_user, v_invite.role, 'invite');

  update public.org_invites i set accepted_at = now() where i.id = v_invite.id;

  perform public.set_org_memory_totals(v_invite.org_id);

  return v_invite.org_id;
end;
$$;

-- Each table in public and storage, for /admin/database. row_estimate is the
-- planner's count, so it costs nothing on a big table; a table never
-- analyzed reads 0 rather than Postgres's -1.
create or replace function public.admin_table_stats()
returns table (schema_name text, table_name text, row_estimate bigint, total_bytes bigint,
               rls_enabled boolean, policy_count integer)
language sql
stable
security invoker
set search_path = ''
as $$
  select n.nspname::text,
         c.relname::text,
         greatest(c.reltuples, 0)::bigint,
         pg_catalog.pg_total_relation_size(c.oid)::bigint,
         c.relrowsecurity,
         (select count(*)::integer from pg_catalog.pg_policy p where p.polrelid = c.oid)
    from pg_catalog.pg_class c
    join pg_catalog.pg_namespace n on n.oid = c.relnamespace
   where n.nspname in ('public', 'storage') and c.relkind in ('r', 'p')
   order by 1, 2;
$$;

-- Storage use for /admin/database and /admin/cost: one row per bucket with
-- folder null, then one row per first folder in memory (a user id, or org
-- for every organization's graphs together).
create or replace function public.admin_storage_usage()
returns table (bucket_id text, folder text, objects bigint, bytes bigint)
language sql
stable
security invoker
set search_path = ''
as $$
  select b.id::text, null::text, count(o.id)::bigint,
         coalesce(sum((o.metadata ->> 'size')::bigint), 0)::bigint
    from storage.buckets b
    left join storage.objects o on o.bucket_id = b.id
   group by b.id
  union all
  select o.bucket_id::text, (storage.foldername(o.name))[1], count(*)::bigint,
         coalesce(sum((o.metadata ->> 'size')::bigint), 0)::bigint
    from storage.objects o
   where o.bucket_id = 'memory'
   group by o.bucket_id, (storage.foldername(o.name))[1]
   order by 1, 2 nulls first;
$$;

-- The operator gives an account its free first build again: the monthly and
-- daily limits wait for the next memory_built, and the first build allowance
-- counts from what the account has spent so far, so spend before the reset
-- never uses it up. False when there is no such account.
create or replace function public.reset_first_build(p_user uuid)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
begin
  update public.profiles p
     set first_build_at = null,
         first_build_mark_micros = coalesce((select ut.cost_micros from public.user_totals ut where ut.user_id = p_user), 0),
         updated_at = now()
   where p.id = p_user;
  return found;
end;
$$;

-- /admin/cost by model: requests, the four token counts and cost per model,
-- from the days on or after p_from (every day when null). It reads
-- usage_model_daily, a row per day and model, so any range costs the same
-- few rows however busy the product is. model is '' for a charged
-- reservation that names none.
create or replace function public.admin_usage_by_model(p_from date)
returns table (model text, requests bigint, input_tokens bigint, output_tokens bigint,
               cache_write_tokens bigint, cache_read_tokens bigint, cost_micros bigint)
language sql
stable
security invoker
set search_path = ''
as $$
  select u.model, sum(u.requests)::bigint, sum(u.input_tokens)::bigint, sum(u.output_tokens)::bigint,
         sum(u.cache_write_tokens)::bigint, sum(u.cache_read_tokens)::bigint, sum(u.cost_micros)::bigint
    from public.usage_model_daily u
   where p_from is null or u.day >= p_from
   group by u.model
   order by 7 desc, 2 desc, 1;
$$;

-- /admin/cost's top accounts over the days on or after p_from (all time from
-- user_totals when null): the p_limit largest by cost, by tokens (input plus
-- output) and by requests, together, so the page can sort by any of the three
-- and still show the true top of each. Each comes with spend_state()'s
-- limits and spend, so the page shows the limit in force the way the gate
-- reads it. A deleted account's use is left out.
create or replace function public.admin_top_accounts(p_from date, p_limit integer)
returns table (user_id uuid, email text, requests bigint, input_tokens bigint, output_tokens bigint,
               cache_write_tokens bigint, cache_read_tokens bigint, cost_micros bigint,
               monthly_limit_micros bigint, month_cost_micros bigint,
               lifetime_limit_micros bigint, lifetime_cost_micros bigint,
               daily_limit_micros bigint, day_cost_micros bigint,
               first_build_done boolean, first_build_limit_micros bigint, first_build_cost_micros bigint)
language sql
stable
security invoker
set search_path = ''
as $$
  with sums as (
    select ud.user_id, sum(ud.requests)::bigint as requests, sum(ud.input_tokens)::bigint as input_tokens,
           sum(ud.output_tokens)::bigint as output_tokens, sum(ud.cache_write_tokens)::bigint as cache_write_tokens,
           sum(ud.cache_read_tokens)::bigint as cache_read_tokens, sum(ud.cost_micros)::bigint as cost_micros
      from public.usage_daily ud
     where p_from is not null and ud.day >= p_from
     group by ud.user_id
    union all
    select ut.user_id, ut.requests, ut.input_tokens, ut.output_tokens, ut.cache_write_tokens,
           ut.cache_read_tokens, ut.cost_micros
      from public.user_totals ut
     where p_from is null and ut.requests > 0
  ), ranked as (
    select s.*,
           row_number() over (order by s.cost_micros desc, s.requests desc, s.user_id) as by_cost,
           row_number() over (order by s.input_tokens + s.output_tokens desc, s.user_id) as by_tokens,
           row_number() over (order by s.requests desc, s.user_id) as by_requests
      from sums s
  )
  select r.user_id, p.email, r.requests, r.input_tokens, r.output_tokens, r.cache_write_tokens,
         r.cache_read_tokens, r.cost_micros, s.monthly_limit_micros, s.month_cost_micros,
         s.lifetime_limit_micros, s.lifetime_cost_micros, s.daily_limit_micros, s.day_cost_micros,
         s.first_build_done, s.first_build_limit_micros, s.first_build_cost_micros
    from ranked r
    join public.profiles p on p.id = r.user_id
    cross join lateral public.spend_state(r.user_id) s
   where least(r.by_cost, r.by_tokens, r.by_requests) <= least(greatest(coalesce(p_limit, 50), 1), 500)
   order by r.cost_micros desc, r.requests desc, r.user_id;
$$;

-- PostgREST grants EXECUTE on public functions to anon and authenticated by
-- default. These change totals and read across accounts, so only the server
-- may call them.
revoke all on function public.device_auth(text) from public, anon, authenticated;
revoke all on function public.record_usage(uuid, uuid, text, text, bigint, bigint, bigint, bigint, bigint, integer, integer, text) from public, anon, authenticated;
revoke all on function public.meter_batch(uuid, uuid, text, jsonb, integer, integer, text) from public, anon, authenticated;
revoke all on function public.reserve_spend(uuid, bigint, integer, boolean) from public, anon, authenticated;
revoke all on function public.reserve_spend(uuid, bigint, integer, boolean, bigint, bigint, integer) from public, anon, authenticated;
revoke all on function public.charge_unmetered_batch(uuid, text) from public, anon, authenticated;
revoke all on function public.record_app_events(uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.set_memory_totals(uuid) from public, anon, authenticated;
revoke all on function public.set_org_memory_totals(uuid) from public, anon, authenticated;
revoke all on function public.create_organization(text, text, uuid, text) from public, anon, authenticated;
revoke all on function public.org_drop_member(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.accept_org_invite(uuid, uuid) from public, anon, authenticated;
revoke all on function public.admin_table_stats() from public, anon, authenticated;
revoke all on function public.admin_storage_usage() from public, anon, authenticated;
revoke all on function public.spend_state(uuid) from public, anon, authenticated;
revoke all on function public.reset_first_build(uuid) from public, anon, authenticated;
revoke all on function public.admin_usage_by_model(date) from public, anon, authenticated;
revoke all on function public.admin_top_accounts(date, integer) from public, anon, authenticated;
grant execute on function public.device_auth(text) to service_role;
grant execute on function public.record_usage(uuid, uuid, text, text, bigint, bigint, bigint, bigint, bigint, integer, integer, text) to service_role;
grant execute on function public.meter_batch(uuid, uuid, text, jsonb, integer, integer, text) to service_role;
grant execute on function public.reserve_spend(uuid, bigint, integer, boolean) to service_role;
grant execute on function public.reserve_spend(uuid, bigint, integer, boolean, bigint, bigint, integer) to service_role;
grant execute on function public.charge_unmetered_batch(uuid, text) to service_role;
grant execute on function public.record_app_events(uuid, uuid, jsonb) to service_role;
grant execute on function public.set_memory_totals(uuid) to service_role;
grant execute on function public.set_org_memory_totals(uuid) to service_role;
grant execute on function public.create_organization(text, text, uuid, text) to service_role;
grant execute on function public.org_drop_member(uuid, uuid, text) to service_role;
grant execute on function public.accept_org_invite(uuid, uuid) to service_role;
grant execute on function public.admin_table_stats() to service_role;
grant execute on function public.admin_storage_usage() to service_role;
grant execute on function public.spend_state(uuid) to service_role;
grant execute on function public.reset_first_build(uuid) to service_role;
grant execute on function public.admin_usage_by_model(date) to service_role;
grant execute on function public.admin_top_accounts(date, integer) to service_role;

-- Keyed message calls (docs/accounts.md 8.4, migration 20261126000000_call_replay) --------
--
-- A keyed call is seen through when its caller goes, and its answer is kept
-- 24 hours sealed under a key only the device holds, so a rerun after Chrome
-- closed, sleep or a dropped network is answered with no second charge.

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


-- ===========================================================================
-- BEGIN migration 20261126100000_activity (W2-USAGE-DATA)
-- The same statements as migrations/20261126100000_activity.sql: the usage
-- statistics choice, the activity rollups, the admin readers and retention.
-- ===========================================================================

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
-- A person with usage statistics off has objected to their feature counts
-- being used: here they read 0, and the chats and tokens sorts leave the
-- person out, so neither a row, a rank nor a page cursor carries them.
-- Spend is billing and is always shown.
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
           case when p.share_usage then coalesce(ut.chats_saved, 0) else 0 end::bigint,
           case when p.share_usage then coalesce(ut.memory_sent, 0) else 0 end::bigint,
           case when p.share_usage then coalesce(ut.tokens_sent, 0) else 0 end::bigint,
           case when p.share_usage then coalesce(ut.tokens_saved, 0) else 0 end::bigint,
           coalesce(ut.requests, 0), coalesce(ut.input_tokens + ut.output_tokens, 0), coalesce(ut.cost_micros, 0)
      from top t join public.profiles p on p.id = t.id left join public.user_totals ut on ut.user_id = p.id
     order by p.last_seen_at desc nulls last, p.id desc;
  elsif p_sort in ('chats', 'tokens', 'spend') then
    return query
    with top as (
      select ut.user_id from public.user_totals ut
       where p_sort = 'chats' and (p_after_id is null or (ut.chats_saved, ut.user_id) < (p_after_num, p_after_id))
         and not exists (select 1 from public.profiles np where np.id = ut.user_id and not np.share_usage)
       order by ut.chats_saved desc, ut.user_id desc limit v_limit
    ), top_tokens as (
      select ut.user_id from public.user_totals ut
       where p_sort = 'tokens' and (p_after_id is null or (ut.tokens_sent, ut.user_id) < (p_after_num, p_after_id))
         and not exists (select 1 from public.profiles np where np.id = ut.user_id and not np.share_usage)
       order by ut.tokens_sent desc, ut.user_id desc limit v_limit
    ), top_spend as (
      select ut.user_id from public.user_totals ut
       where p_sort = 'spend' and (p_after_id is null or (ut.cost_micros, ut.user_id) < (p_after_num, p_after_id))
       order by ut.cost_micros desc, ut.user_id desc limit v_limit
    ), ids as (select * from top union all select * from top_tokens union all select * from top_spend)
    select p.id, p.username, p.display_name, p.created_at, p.last_seen_at, p.share_usage,
           case when p.share_usage then ut.chats_saved else 0 end::bigint,
           case when p.share_usage then ut.memory_sent else 0 end::bigint,
           case when p.share_usage then ut.tokens_sent else 0 end::bigint,
           case when p.share_usage then ut.tokens_saved else 0 end::bigint,
           ut.requests, ut.input_tokens + ut.output_tokens, ut.cost_micros
      from ids i join public.user_totals ut on ut.user_id = i.user_id join public.profiles p on p.id = i.user_id
     order by case p_sort when 'chats' then ut.chats_saved when 'tokens' then ut.tokens_sent else ut.cost_micros end desc, p.id desc;
  else
    raise exception 'unknown sort' using errcode = '22023';
  end if;
end;
$$;

-- One person's days over the range: their feature counts while they share
-- usage statistics (0 while they do not, even the days kept from before),
-- and their metered AI use always, as billing.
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
     where a.user_id = p_user and a.day between r.range_from and r.range_to
       and exists (select 1 from public.profiles p where p.id = p_user and p.share_usage)
     group by a.day
  )
  select d.day, coalesce(a.chats, 0)::bigint, coalesce(a.sent_count, 0)::bigint, coalesce(a.sent, 0)::bigint,
         coalesce(a.saved, 0)::bigint, coalesce(a.uses, 0)::bigint, coalesce(u.requests, 0)::bigint,
         coalesce(u.input_tokens + u.output_tokens, 0)::bigint, coalesce(u.cost_micros, 0)::bigint
    from days d
    left join acts a on a.day = d.day
    left join public.usage_daily u on u.user_id = p_user and u.day = d.day
   order by d.day;
$$;

-- One person's feature counts by kind and AI over the range; no rows while
-- they do not share usage statistics.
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
     and exists (select 1 from public.profiles p where p.id = p_user and p.share_usage)
   group by 1, 2, 3
   order by 4 desc, 2, 3;
$$;

-- One person's peak times. Kept as UTC hours per month, so the range is
-- widened to whole months, and the grid is shifted by p_tz's offset now,
-- rounded to whole hours: approximate across a change of clocks, and in
-- zones half an hour off UTC. No cells while they do not share usage
-- statistics.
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
       and exists (select 1 from public.profiles p where p.id = p_user and p.share_usage)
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

-- ===========================================================================
-- END migration 20261126100000_activity
-- ===========================================================================

-- ===========================================================================
-- BEGIN migration 20261126300000_admin_people (W2-ADMIN-USAGE)
-- The same statements as migrations/20261126300000_admin_people.sql: the
-- Statistics levels and storage totals, the Users table a page at a time,
-- and the faster peak times, with the last hour fix from
-- migrations/20261202000000_admin_peak_last_hour.sql.
-- ===========================================================================

-- Joined, newest first, a page at a time; and a username prefix search.
create index if not exists profiles_created_idx on public.profiles (created_at desc, id desc);
create index if not exists profiles_username_search_idx on public.profiles (lower(username) text_pattern_ops);

-- A sort by the last 30 days adds up a month of one kind's rows for
-- everyone. These carry every column it reads, so it walks the index alone
-- and never jumps around the table.
create index if not exists activity_daily_user_recent_idx on public.activity_daily_user (kind, day) include (user_id, uses, tokens_sent);
create index if not exists usage_daily_recent_idx on public.usage_daily (day, user_id) include (cost_micros, input_tokens, output_tokens);

-- The few people with usage statistics off, so a feature count sort leaves
-- them out with one small index probe a row.
create index if not exists profiles_not_sharing_idx on public.profiles (id) where not share_usage;

create or replace function public.admin_levels()
returns table (accounts bigint, organizations bigint, suspended bigint, live_devices bigint, memories bigint, chats bigint)
language sql
stable
security invoker
set search_path = ''
as $$
  select (select count(*) from public.profiles)::bigint,
         (select count(*) from public.organizations)::bigint,
         (select count(*) from public.profiles p where p.status = 'suspended')::bigint,
         (select count(*) from public.devices d where d.revoked_at is null)::bigint,
         (select coalesce(sum(t.memories), 0) from public.user_totals t)::bigint,
         (select coalesce(sum(t.chats), 0) from public.user_totals t)::bigint;
$$;

-- The Users table, a page of p_limit (at most 200) at a time, newest value
-- first. p_sort is 'chats' (chats saved), 'tokens' (tokens sent into chats),
-- 'spend' (AI cost), 'last_active' or 'joined'. p_window is 'all' or '30d':
-- the numbers are all time, or the last 30 UTC days (today included). A sort
-- by a number over 30 days lists only the people with some of it in those
-- days. p_query keeps the usernames that start with it, any case.
--
-- The next page starts after the last row: its number in p_after_num for
-- the three numbers, its time in p_after_at for joined and last active
-- (null once the page is past everyone ever seen), and its id.
--
-- A person who turned usage statistics off has objected to their feature
-- counts being used. Their counts from before stay stored until they delete
-- them, so here they read 0 and the chats and tokens sorts leave them out:
-- neither a row, a rank nor a page cursor can carry them. Spend is billing
-- and is always shown.
create or replace function public.admin_people(
  p_sort text, p_window text, p_query text, p_limit integer,
  p_after_num bigint, p_after_at timestamptz, p_after_id uuid
) returns table (user_id uuid, username text, display_name text, created_at timestamptz, last_seen_at timestamptz,
                 share_usage boolean, chats_saved bigint, memory_sent bigint, tokens_sent bigint,
                 ai_tokens bigint, cost_micros bigint)
language plpgsql
stable
security invoker
set search_path = ''
-- Each branch is planned for the sort and window it runs with: a plan made
-- for any sort would add up every kind and window it might need.
set plan_cache_mode = force_custom_plan
as $$
declare
  v_limit  integer := least(greatest(coalesce(p_limit, 50), 1), 200);
  v_window text    := coalesce(nullif(p_window, ''), 'all');
  v_query  text    := lower(left(coalesce(p_query, ''), 64));
  v_since  date    := (now() at time zone 'utc')::date - 29;
  v_like   text;
  v_ids    uuid[];
begin
  if p_sort is null or p_sort not in ('chats', 'tokens', 'spend', 'last_active', 'joined') then
    raise exception 'unknown sort' using errcode = '22023';
  end if;
  if v_window not in ('all', '30d') then
    raise exception 'unknown window' using errcode = '22023';
  end if;
  v_like := replace(replace(replace(v_query, '\', '\\'), '%', '\%'), '_', '\_') || '%';

  if v_query <> '' and (v_window = 'all' or p_sort in ('joined', 'last_active')) then
    -- A search: the matching people, each with its sort value, sorted here.
    with c as (
      select p.id, p.created_at, p.last_seen_at from public.profiles p
       where lower(p.username) like v_like and (p_sort not in ('chats', 'tokens') or p.share_usage)
    ), w as (
      select c.id, c.created_at, c.last_seen_at,
             case p_sort when 'chats' then coalesce(t.chats_saved, 0) when 'tokens' then coalesce(t.tokens_sent, 0) else coalesce(t.cost_micros, 0) end as n
        from c left join public.user_totals t on t.user_id = c.id
    )
    select array_agg(x.id order by x.rn) into v_ids from (
      select w.id, row_number() over (order by
               case when p_sort in ('chats', 'tokens', 'spend') then w.n end desc,
               case when p_sort = 'joined' then w.created_at end desc,
               case when p_sort = 'last_active' then w.last_seen_at end desc nulls last,
               w.id desc) as rn
        from w
       where p_after_id is null
          or (p_sort in ('chats', 'tokens', 'spend') and (w.n, w.id) < (p_after_num, p_after_id))
          or (p_sort = 'joined' and (w.created_at, w.id) < (p_after_at, p_after_id))
          or (p_sort = 'last_active' and (
                (p_after_at is not null and (w.last_seen_at is null or (w.last_seen_at, w.id) < (p_after_at, p_after_id)))
             or (p_after_at is null and w.last_seen_at is null and w.id < p_after_id)))
       order by rn limit v_limit
    ) x;

  elsif p_sort = 'joined' then
    -- From here a search is only a filter on the 30 day sums.
    select array_agg(x.id order by x.created_at desc, x.id desc) into v_ids from (
      select p.id, p.created_at from public.profiles p
       where p_after_id is null or (p.created_at, p.id) < (p_after_at, p_after_id)
       order by p.created_at desc, p.id desc limit v_limit
    ) x;

  elsif v_window = 'all' and p_sort = 'chats' then
    -- The running totals' own index, highest first, the people who share alone.
    select array_agg(x.user_id order by x.n desc, x.user_id desc) into v_ids from (
      select t.user_id, t.chats_saved as n from public.user_totals t
       where (p_after_id is null or (t.chats_saved, t.user_id) < (p_after_num, p_after_id))
         and not exists (select 1 from public.profiles p where p.id = t.user_id and not p.share_usage)
       order by t.chats_saved desc, t.user_id desc limit v_limit
    ) x;

  elsif v_window = 'all' and p_sort = 'tokens' then
    select array_agg(x.user_id order by x.n desc, x.user_id desc) into v_ids from (
      select t.user_id, t.tokens_sent as n from public.user_totals t
       where (p_after_id is null or (t.tokens_sent, t.user_id) < (p_after_num, p_after_id))
         and not exists (select 1 from public.profiles p where p.id = t.user_id and not p.share_usage)
       order by t.tokens_sent desc, t.user_id desc limit v_limit
    ) x;

  elsif v_window = 'all' or p_sort = 'last_active' then
    -- The indexed walks admin_user_activity already makes, for spend and last active.
    select array_agg(a.user_id order by a.ord) into v_ids
      from public.admin_user_activity(p_sort, v_limit, p_after_num, p_after_at, p_after_id) with ordinality as a(user_id, username, display_name,
             created_at, last_seen_at, share_usage, chats_saved, memory_sent, tokens_sent, tokens_saved, requests, ai_tokens, cost_micros, ord);

  elsif p_sort = 'spend' then
    select array_agg(x.user_id order by x.n desc, x.user_id desc) into v_ids from (
      select y.user_id, y.n from (
        select u.user_id, sum(u.cost_micros)::bigint as n from public.usage_daily u where u.day >= v_since group by u.user_id
      ) y
       where y.n > 0 and (p_after_id is null or (y.n, y.user_id) < (p_after_num, p_after_id))
         and (v_query = '' or y.user_id in (select p.id from public.profiles p where lower(p.username) like v_like))
       order by y.n desc, y.user_id desc limit v_limit
    ) x;

  else
    select array_agg(x.user_id order by x.n desc, x.user_id desc) into v_ids from (
      select y.user_id, y.n from (
        select a.user_id, sum(case when p_sort = 'chats' then a.uses else a.tokens_sent end)::bigint as n
          from public.activity_daily_user a
         where a.day >= v_since and a.kind = any (case when p_sort = 'chats' then array['extract_chat'] else array['context_import', 'transfer'] end)
         group by a.user_id
      ) y
       where y.n > 0 and (p_after_id is null or (y.n, y.user_id) < (p_after_num, p_after_id))
         and (v_query = '' or y.user_id in (select p.id from public.profiles p where lower(p.username) like v_like))
         and not exists (select 1 from public.profiles p where p.id = y.user_id and not p.share_usage)
       order by y.n desc, y.user_id desc limit v_limit
    ) x;
  end if;

  if v_ids is null then
    return;
  end if;

  return query
  with page as (select i.id, i.ord from unnest(v_ids) with ordinality as i(id, ord)),
  acts as (
    select a.user_id,
           sum(a.uses) filter (where a.kind = 'extract_chat') as chats,
           sum(a.uses) filter (where a.kind in ('context_import', 'transfer')) as sent_count,
           sum(a.tokens_sent) as sent
      from public.activity_daily_user a
     where v_window = '30d' and a.user_id = any (v_ids) and a.day >= v_since
     group by a.user_id
  ), spend as (
    select u.user_id, sum(u.input_tokens + u.output_tokens) as tokens, sum(u.cost_micros) as cost
      from public.usage_daily u
     where v_window = '30d' and u.user_id = any (v_ids) and u.day >= v_since
     group by u.user_id
  )
  select p.id, p.username, p.display_name, p.created_at, p.last_seen_at, p.share_usage,
         case when not p.share_usage then 0 when v_window = 'all' then coalesce(t.chats_saved, 0) else coalesce(a.chats, 0) end::bigint,
         case when not p.share_usage then 0 when v_window = 'all' then coalesce(t.memory_sent, 0) else coalesce(a.sent_count, 0) end::bigint,
         case when not p.share_usage then 0 when v_window = 'all' then coalesce(t.tokens_sent, 0) else coalesce(a.sent, 0) end::bigint,
         case when v_window = 'all' then coalesce(t.input_tokens + t.output_tokens, 0) else coalesce(s.tokens, 0) end::bigint,
         case when v_window = 'all' then coalesce(t.cost_micros, 0) else coalesce(s.cost, 0) end::bigint
    from page g
    join public.profiles p on p.id = g.id
    left join public.user_totals t on t.user_id = p.id
    left join acts a on a.user_id = p.id
    left join spend s on s.user_id = p.id
   order by g.ord;
end;
$$;

-- Each bucket's objects and bytes, one row a bucket. The Statistics page
-- polls it each minute for the memory bucket's size; admin_storage_usage,
-- with a row for every account's folder, stays for the Database and Cost
-- pages, which list the folders.
create or replace function public.admin_storage_totals()
returns table (bucket_id text, objects bigint, bytes bigint)
language sql
stable
security invoker
set search_path = ''
as $$
  select b.id::text, count(o.id)::bigint, coalesce(sum((o.metadata ->> 'size')::bigint), 0)::bigint
    from storage.buckets b
    left join storage.objects o on o.bucket_id = b.id
   group by b.id
   order by 1;
$$;

-- Peak times, as 20261126100000_activity made them: the range's hours by day
-- of week (0 is Sunday) and hour in time zone p_tz, with how many hours of
-- the range fall in each cell. The same answer, read faster: each rollup is
-- added up by UTC hour first and joined on the hour, so a year moves about
-- nine thousand hours into the zone, not every kind and AI row of every hour.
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
    select extract(dow from z.t)::smallint as dow, extract(hour from z.t)::smallint as hour, count(*)::bigint as hours
      from generate_series(v_from, v_to - interval '1 hour', interval '1 hour') g, lateral (select g at time zone v_tz as t) z
     group by 1, 2
  ), hours as (
    -- Every whole UTC hour of the range, as the rollups key them. In a zone
    -- half an hour off UTC the range starts mid hour, so the first is after it.
    select g as at from generate_series(date_trunc('hour', v_from), v_to, interval '1 hour') g where g >= v_from and g < v_to
  ), acts as (
    select a.hour as at,
           sum(a.uses) filter (where a.kind = 'extract_chat') as chats,
           sum(a.uses) filter (where a.kind in ('context_import', 'transfer')) as sent_count,
           sum(a.tokens_sent) as sent, sum(a.uses) as uses
      from public.activity_hourly a where a.hour >= v_from and a.hour < v_to group by a.hour
  ), ai as (
    select h.hour as at, sum(h.requests) as requests, sum(h.input_tokens + h.output_tokens) as tokens
      from public.ai_hourly h where h.hour >= v_from and h.hour < v_to group by h.hour
  ), zoned as (
    select extract(dow from z.t)::smallint as dow, extract(hour from z.t)::smallint as hour,
           sum(a.chats) as chats, sum(a.sent_count) as sent_count, sum(a.sent) as sent, sum(a.uses) as uses,
           sum(v.accounts) as accounts, sum(i.requests) as requests, sum(i.tokens) as tokens
      from hours x
      left join acts a on a.at = x.at
      left join public.active_counts v on v.grain = 'hour' and v.at = x.at
      left join ai i on i.at = x.at,
      lateral (select x.at at time zone v_tz as t) z
     group by 1, 2
  )
  select c.dow, c.hour, c.hours, coalesce(s.chats, 0)::bigint, coalesce(s.sent_count, 0)::bigint, coalesce(s.sent, 0)::bigint,
         coalesce(s.uses, 0)::bigint, coalesce(s.accounts, 0)::bigint, coalesce(s.requests, 0)::bigint, coalesce(s.tokens, 0)::bigint
    from cells c
    left join zoned s on s.dow = c.dow and s.hour = c.hour
   order by c.dow, c.hour;
end;
$$;

-- Grants ------------------------------------------------------------------------

revoke all on function public.admin_levels() from public, anon, authenticated;
revoke all on function public.admin_people(text, text, text, integer, bigint, timestamptz, uuid) from public, anon, authenticated;
revoke all on function public.admin_storage_totals() from public, anon, authenticated;
revoke all on function public.admin_activity_peak(date, date, text) from public, anon, authenticated;
grant execute on function public.admin_levels() to service_role;
grant execute on function public.admin_storage_totals() to service_role;
grant execute on function public.admin_activity_peak(date, date, text) to service_role;
grant execute on function public.admin_people(text, text, text, integer, bigint, timestamptz, uuid) to service_role;

-- So the Data API sees the new functions at once.
notify pgrst, 'reload schema';

-- ===========================================================================
-- END migration 20261126300000_admin_people
-- ===========================================================================

-- ===========================================================================
-- BEGIN migration 20261203000000_security_core (SEC-CORE)
-- The same statements as migrations/20261203000000_security_core.sql: the
-- shared limiter, the security event kinds, blocks, lifts and the writer.
-- ===========================================================================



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

-- Every live block, for the proxy's cache: every manual block, then the
-- newest 10000 automatic ones. Only the automatic ones are capped, so a
-- flood of automatic blocks can never push an operator's block off the
-- list the proxy enforces.
create or replace function public.active_ip_blocks()
returns table (target text, expires_at timestamptz)
language sql
stable
set search_path = ''
as $$
  (select b.target::text, b.expires_at from public.ip_blocks b
    where b.source = 'manual' and b.lifted_at is null and (b.expires_at is null or b.expires_at > now()))
  union all
  (select b.target::text, b.expires_at from public.ip_blocks b
    where b.source = 'auto' and b.lifted_at is null and (b.expires_at is null or b.expires_at > now())
    order by b.created_at desc
    limit 10000);
$$;

-- The secret behind the automatic rules' counter keys, made once here from
-- Postgres's strong random source and never shown anywhere. The counters
-- live in rate_limits like every limit, and their key must not be
-- something a reader can turn back into an address (md5 of an IPv4
-- address is undone in seconds).
create table if not exists public.security_secret (
  id   boolean primary key default true,
  salt text    not null,

  constraint security_secret_one check (id),
  constraint security_secret_long check (char_length(salt) >= 32)
);

alter table public.security_secret enable row level security;
revoke all on public.security_secret from anon, authenticated, service_role;

insert into public.security_secret (id, salt)
values (true, replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''))
on conflict (id) do nothing;

-- The unit an automatic rule counts and blocks: the IPv4 address, or the
-- IPv6 /64 it sits in (one IPv6 machine is handed a whole /64, so counting
-- its addresses apart would let it rotate past every rule).
create or replace function public.security_auto_unit(p_ip inet)
returns cidr
language sql
immutable
set search_path = ''
as $$
  select network(set_masklen(p_ip, case when family(p_ip) = 4 then 32 else 64 end));
$$;

-- The automatic counter's key for one unit: SHA-256 of the secret and the unit.
create or replace function public.security_auto_key(p_unit cidr)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select encode(sha256(convert_to(s.salt || '|' || p_unit::text, 'UTF8')), 'hex')
    from public.security_secret s where s.id;
$$;

-- Clears every automatic counter of the unit that holds p_ip, after an
-- operator's unblock or lift, so the next event does not block it again.
create or replace function public.security_clear_auto(p_ip inet)
returns void
language sql
set search_path = ''
as $$
  delete from public.rate_limits r
   where r.bucket like 'auto.%' and r.key = public.security_auto_key(public.security_auto_unit(p_ip));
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

-- Lifts one block. True when it was live. For a block of one address or one
-- IPv6 /64 it also clears that unit's automatic counters, so its next event
-- does not block it again at once.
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
  -- One address or one /64: its automatic counters start again from zero.
  if (family(v_target) = 4 and masklen(v_target) = 32) or (family(v_target) = 6 and masklen(v_target) >= 64) then
    perform public.security_clear_auto(host(v_target)::inet);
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

-- auto_key is the automatic counter key of a lifted address's unit
-- (security_auto_key): while the lift lasts, no automatic rule blocks it.
alter table public.security_lifts
  add column if not exists auto_key text;
alter table public.security_lifts
  drop constraint if exists security_lifts_auto_key_hashed,
  add constraint security_lifts_auto_key_hashed check (auto_key is null or auto_key ~ '^[0-9a-f]{64}$');

create index if not exists security_lifts_key_idx on public.security_lifts (kind, key_hash) where revoked_at is null;
create index if not exists security_lifts_auto_idx on public.security_lifts (auto_key) where revoked_at is null and auto_key is not null;

alter table public.security_lifts enable row level security;
revoke all on public.security_lifts from anon, authenticated;
grant select, insert, update, delete on public.security_lifts to service_role;

-- Lifts a device or address for p_hours (1 hour to 90 days), clears every
-- limiter window of its key, and for an address (p_ip) lifts a live block of
-- exactly that address or its IPv6 /64, clears its automatic counters, and
-- keeps the automatic rules off it while the lift lasts. Answers the lift's
-- id.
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
  -- A device lift starts the browser again from zero (20261216000000_device_accounts).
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
-- days ago. It also clears limiter windows that ended more than 8 days
-- ago, and the proxy's own rows (probes and blocked requests) once they
-- are older than the console's longest view, 90 days. Answers how many rows
-- it changed.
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
  v_total := v_total + v_n;
  delete from public.rate_limits r
   where r.ctid = any(array(select t.ctid from public.rate_limits t
                             where t.window_start < now() - interval '8 days' limit v_limit));
  get diagnostics v_n = row_count;
  v_total := v_total + v_n;
  delete from public.security_events e
   where e.ctid = any(array(select t.ctid from public.security_events t
                             where t.kind in ('scanner_probe', 'suspicious_request', 'blocked_request')
                               and t.created_at < now() - interval '90 days' limit v_limit));
  get diagnostics v_n = row_count;
  return v_total + v_n;
end;
$$;

-- When security_forget_old_ips last ran from security_upkeep. One row.
create table if not exists public.security_upkeep (
  id        boolean     primary key default true,
  forgot_at timestamptz not null default '-infinity',

  constraint security_upkeep_one check (id)
);

alter table public.security_upkeep enable row level security;
revoke all on public.security_upkeep from anon, authenticated;
grant select, update on public.security_upkeep to service_role;

insert into public.security_upkeep (id) values (true) on conflict (id) do nothing;

-- Runs security_forget_old_ips at most once an hour, whoever asks: every
-- security event, and each server instance's proxy once an hour. Answers
-- how many rows it changed, or -1 when it was not due. Two callers at once
-- cannot both run it: the second waits on the row and then finds it fresh.
-- With pg_cron installed it also runs on its own every hour (below), so the
-- promise holds on a site nobody visits.
create or replace function public.security_upkeep()
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
begin
  update public.security_upkeep u set forgot_at = now()
   where u.id and u.forgot_at < now() - interval '1 hour';
  if not found then
    return -1;
  end if;
  return public.security_forget_old_ips(50000);
end;
$$;

do $$
begin
  if exists (select 1 from pg_catalog.pg_extension where extname = 'pg_cron') then
    execute $cron$select cron.schedule('coere-security-upkeep', '17 * * * *', 'select public.security_forget_old_ips(50000)')$cron$;
  end if;
exception when others then
  raise notice 'security upkeep not scheduled: %', sqlerrm;
end;
$$;

-- The automatic block rules: an address (an IPv6 /64 counts as one) that
-- goes past max_hits of one kind inside window_seconds is blocked from the
-- whole site for an hour, or a day once it has been blocked automatically
-- twice in the last 7 days. Kept here, next to the writer, so every server
-- instance applies the same rule.
--
-- Only clear abuse blocks: scanner paths and attack patterns, and the admin
-- form, which only the operator has any reason to use. Failed sign ins,
-- refused tokens, connect refusals and rate limit hits have no rule: the
-- site's own limits already throttle those at the step itself, and a block
-- would shut a whole school or office behind one address out of the site,
-- the extension's AI path included.
create or replace function public.security_auto_rule(p_kind text)
returns table (max_hits integer, window_seconds integer)
language sql
immutable
set search_path = ''
as $$
  select r.max_hits, r.window_seconds from (values
    ('scanner_probe', 20, 600),
    ('suspicious_request', 20, 600),
    ('admin_sign_in_failed', 8, 900)
  ) as r(kind, max_hits, window_seconds)
  where r.kind = p_kind;
$$;

-- Writes one security event and applies the automatic rules. p_ip is the
-- caller's address as text; one that does not parse, or a range, is stored
-- as null. p_weight is how many requests the row stands for (1 to 10000).
-- p_auto false skips the rules, for an address the owner never blocks
-- (SECURITY_ALLOW_IPS) and for a probe another site made a browser send.
-- An address under a live lift is never blocked automatically. Answers
-- {"blocked": true} when this event started a block.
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
  v_unit    cidr;
  v_key     text;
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

  perform public.security_upkeep();

  if not coalesce(p_auto, true) or v_ip is null then
    return jsonb_build_object('blocked', false);
  end if;
  select * into v_rule from public.security_auto_rule(p_kind);
  if not found then
    return jsonb_build_object('blocked', false);
  end if;
  v_unit := public.security_auto_unit(v_ip);
  v_key := public.security_auto_key(v_unit);
  if exists (select 1 from public.security_lifts l
              where l.auto_key = v_key and l.revoked_at is null and l.expires_at > now()) then
    return jsonb_build_object('blocked', false);
  end if;
  v_hit := public.rate_limit_hit('auto.' || p_kind, v_key, v_rule.max_hits, v_rule.window_seconds, v_weight);
  if (v_hit ->> 'allowed')::boolean or public.ip_is_blocked(v_ip) then
    return jsonb_build_object('blocked', false);
  end if;

  -- An automatic block the operator lifted does not count toward the day long one.
  select count(*) into v_recent from public.ip_blocks b
   where b.source = 'auto' and b.target = v_unit and b.lifted_at is null and b.created_at > now() - interval '7 days';
  v_minutes := case when v_recent >= 2 then 1440 else 60 end;
  insert into public.ip_blocks (target, source, reason, expires_at)
  values (v_unit, 'auto', left('Automatic: ' || replace(p_kind, '_', ' '), 200), now() + make_interval(mins => v_minutes));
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
revoke all on function public.security_auto_unit(inet) from public, anon, authenticated;
revoke all on function public.security_auto_key(cidr) from public, anon, authenticated;
revoke all on function public.security_clear_auto(inet) from public, anon, authenticated;
revoke all on function public.security_upkeep() from public, anon, authenticated;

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
grant execute on function public.security_auto_unit(inet) to service_role;
grant execute on function public.security_auto_key(cidr) to service_role;
grant execute on function public.security_clear_auto(inet) to service_role;
grant execute on function public.security_upkeep() to service_role;

-- ===========================================================================
-- END migration 20261203000000_security_core
-- ===========================================================================


-- ===========================================================================
-- BEGIN migration 20261203100000_email_auth (SEC-AUTH)
-- The same statements as migrations/20261203100000_email_auth.sql: email
-- codes kept as a keyed hash, one account per device, trusted devices and
-- the email log behind the admin Email page.
-- ===========================================================================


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
-- security_lifted() answers for it. accounts counts the device's live
-- accounts (device_sign_up_accounts); up to device_sign_up_limit() of them,
-- 3 unless site_settings sign_up.device_accounts says otherwise.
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
revoke all on function public.device_sign_up_limit() from public, anon, authenticated;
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
grant execute on function public.device_sign_up_limit() to service_role;
grant execute on function public.device_sign_up_taken(text) to service_role;
grant execute on function public.device_sign_up_claim(text, uuid, boolean) to service_role;
grant execute on function public.device_trusted(uuid, text) to service_role;
grant execute on function public.device_trust(uuid, text) to service_role;
grant execute on function public.device_trust_clear(uuid) to service_role;
grant execute on function public.email_status_rank(text) to service_role;
grant execute on function public.email_log_status(text, text, text) to service_role;
grant execute on function public.admin_email_counts(timestamptz) to service_role;
grant execute on function public.email_auth_upkeep() to service_role;

-- ===========================================================================
-- END migration 20261203100000_email_auth
-- ===========================================================================


-- ===========================================================================
-- BEGIN migration 20261203200000_spend_cap (SEC-GATE)
-- The same statements as migrations/20261203200000_spend_cap.sql: the
-- monthly spend ceiling every account has, the hard rule that holds every
-- AI call to it, reserve_spend asking that rule, and the trigger that runs
-- it before any hold is written.
-- ===========================================================================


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

-- ===========================================================================
-- END migration 20261203200000_spend_cap
-- ===========================================================================


-- ===========================================================================
-- BEGIN migration 20261203300000_admin_readers (ADMIN-UI)
-- The same statements as migrations/20261203300000_admin_readers.sql: the
-- Spending page's split of AI cost by kind of call.
-- ===========================================================================

-- /admin/spending by kind of call: requests, input and output tokens and
-- cost per usage_events kind (message, batch_result, count_tokens, jev),
-- from the UTC day p_from on (every day when null). Each metered call is
-- one row, so requests is the row count, the same way record_usage counts
-- them into usage_model_daily. It reads usage_events by its created_at
-- index. A null p_from reads the whole table, so the page never sends one:
-- for all time it asks for the last 90 days (kindStart in
-- src/lib/admin/cost.ts).
create or replace function public.admin_usage_by_kind(p_from date)
returns table (kind text, requests bigint, input_tokens bigint, output_tokens bigint, cost_micros bigint)
language sql
stable
security invoker
set search_path = ''
as $$
  select e.kind, count(*)::bigint, coalesce(sum(e.input_tokens), 0)::bigint, coalesce(sum(e.output_tokens), 0)::bigint,
         coalesce(sum(e.cost_micros), 0)::bigint
    from public.usage_events e
   where p_from is null or e.created_at >= (p_from::timestamp at time zone 'UTC')
   group by e.kind
   order by 5 desc, 2 desc, 1;
$$;

-- The server's key alone, as every admin reader.

revoke all on function public.admin_usage_by_kind(date) from public, anon, authenticated;
grant execute on function public.admin_usage_by_kind(date) to service_role;

notify pgrst, 'reload schema';

-- ===========================================================================
-- END migration 20261203300000_admin_readers
-- ===========================================================================

-- ===========================================================================
-- BEGIN migration 20261204000000_audit_fixes (security audit)
-- The same statements as migrations/20261204000000_audit_fixes.sql: the
-- site's first build budget counts the calls in flight under one lock, a
-- batch only in its first 24 hours and each account's batches at most its
-- own allowance; and admin_security_counts for the Security console. The
-- reserve_spend here replaces the one of the spend cap section above.
-- ===========================================================================

-- 1. The seven argument reserve_spend ------------------------------------------------
--
-- As in 20261203200000_spend_cap, with the site budget block of 1 above.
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
  v_site      bigint;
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
    if v_budget is not null then
      -- One reservation at a time weighs the budget, so calls made at once cannot all fit on the same room.
      -- Taken after the account's own row lock, as every caller does, so the order never crosses.
      perform pg_advisory_xact_lock(hashtextextended('coere.first_build_budget', 0));
      v_site :=
        -- What first builds spent today.
        coalesce((select f.cost_micros from public.first_build_daily f where f.day = (now() at time zone 'utc')::date), 0)
        -- Every first build call in flight, at its expected cost. An expired hold still counts until it is charged.
        + (select coalesce(sum(coalesce(h.expected_micros, h.amount_micros)), 0)
             from public.spend_holds h
             join public.profiles p on p.id = h.user_id
            where p.first_build_at is null)
        -- First build batches not yet metered, for the 24 hours Anthropic can run one, each account's
        -- at most its own first build allowance.
        + (select coalesce(sum(least(x.reserved, coalesce(x.allowance, x.reserved))), 0)
             from (select sum(b.reserved_micros) as reserved,
                          max(coalesce(p.first_build_limit_micros, pl.first_build_limit_micros)) as allowance
                     from public.ai_batches b
                     join public.profiles p on p.id = b.user_id
                     left join public.plans pl on pl.id = p.plan_id
                    where b.metered_at is null and p.first_build_at is null
                      and b.created_at > now() - interval '24 hours'
                    group by b.user_id) x);
      if v_site + v_expected > v_budget then
        return query select null::uuid, 'site_budget'::text;
        return;
      end if;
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


-- 2. The security log by kind and day ---------------------------------------------
--
-- How many requests of each kind the security log holds for each UTC day
-- since p_since (each row stands for `hits` requests). The Security page's
-- chart and totals read this instead of the rows themselves.
create or replace function public.admin_security_counts(p_since timestamptz)
returns table (kind text, day date, hits bigint)
language sql
stable
security invoker
set search_path = ''
as $$
  select s.kind, (s.created_at at time zone 'utc')::date, sum(s.hits)::bigint
    from public.security_events s
   where s.created_at >= p_since
   group by 1, 2
   order by 2, 1;
$$;

revoke all on function public.admin_security_counts(timestamptz) from public, anon, authenticated;
grant execute on function public.admin_security_counts(timestamptz) to service_role;

notify pgrst, 'reload schema';

-- ===========================================================================
-- END migration 20261204000000_audit_fixes
-- ===========================================================================

-- ===========================================================================
-- BEGIN migration 20261210000000_growth (growth round)
-- The same statements as migrations/20261210000000_growth.sql: Coere
-- Premium, invites and their grants, referrals and the credit ledger,
-- installs, sign up sources, growth events, active days and the DAU, WAU
-- and MAU rollup, timings from the extension, the per account ceiling
-- (spend_cap_refusal here replaces the one of the spend cap section above),
-- the Growth and Retention readers and the growth upkeep.
-- ===========================================================================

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

-- ===========================================================================
-- END migration 20261210000000_growth
-- ===========================================================================


-- ===========================================================================
-- BEGIN migration 20261211000000_admin_round (admin round)
-- The same statements as migrations/20261211000000_admin_round.sql, one
-- marked section for each part of the admin round. Section A: email
-- campaigns. The email log learns campaigns, opens and clicks; templates,
-- campaigns with their recipients sent a batch at a time, suppressions,
-- and their functions. Section R: contact, access and hiring requests, the
-- private resume bucket and their upkeep. Section I: the invite use a sign
-- up holds while invite only is on and its account is made. Section D: the
-- security kinds a row write from the Database page's table browser logs.
-- ===========================================================================

-- ===========================================================================
-- A. Email campaigns
-- ===========================================================================


-- A1. The email log learns campaigns, opens and clicks ---------------------------

-- Every kind an email_log row may have. Each section of this file that
-- sends a new kind of email adds its kind to this one list.
alter table public.email_log drop constraint if exists email_log_kind_known;
alter table public.email_log add constraint email_log_kind_known check (kind in (
  'sign_up_code', 'sign_in_code', 'reset_code', 'add_email_code', 'already_registered', 'admin_check',
  -- Section A: a campaign email, and the copy an admin sends themselves to check a template.
  'campaign', 'campaign_check',
  -- Section R: the thank you for an access request, the approval and the
  -- optional decline, the careers thank you, and the notice to the admin.
  'access_received', 'access_approved', 'access_declined', 'application_received', 'admin_notice'
));

alter table public.email_log drop constraint if exists email_log_status_known;
alter table public.email_log add constraint email_log_status_known check (status in (
  'queued', 'sent', 'delayed', 'delivered', 'opened', 'clicked', 'bounced', 'complained', 'failed'
));

-- When each event came, so the Outbound view shows the time of each. Opens
-- and clicks are counted, since a person may open an email many times.
alter table public.email_log add column if not exists subject       text;
alter table public.email_log add column if not exists campaign_id   uuid;
alter table public.email_log add column if not exists sent_at       timestamptz;
alter table public.email_log add column if not exists delayed_at    timestamptz;
alter table public.email_log add column if not exists delivered_at  timestamptz;
alter table public.email_log add column if not exists opened_at     timestamptz;
alter table public.email_log add column if not exists clicked_at    timestamptz;
alter table public.email_log add column if not exists bounced_at    timestamptz;
alter table public.email_log add column if not exists complained_at timestamptz;
alter table public.email_log add column if not exists failed_at     timestamptz;
alter table public.email_log add column if not exists opens         integer not null default 0;
alter table public.email_log add column if not exists clicks        integer not null default 0;

alter table public.email_log drop constraint if exists email_log_subject_sane;
alter table public.email_log add constraint email_log_subject_sane check (subject is null or char_length(subject) <= 200);
alter table public.email_log drop constraint if exists email_log_counts_sane;
alter table public.email_log add constraint email_log_counts_sane check (opens >= 0 and clicks >= 0);

create index if not exists email_log_campaign_idx on public.email_log (campaign_id) where campaign_id is not null;
create index if not exists email_log_status_idx on public.email_log (status, created_at desc);

-- The order a message's status moves in, with opens and clicks. A later
-- event never moves it back: a late "delayed" after "delivered" is ignored,
-- and so is an open after a bounce. Opened and clicked sit between
-- delivered and the endings, so a spam report after an open still shows.
-- email_status_rank (file 10) keeps its own order for email_log_status,
-- which this file leaves as it is.
create or replace function public.email_event_rank(p_status text)
returns integer
language sql
immutable
set search_path = ''
as $$
  select case p_status
    when 'queued' then 0 when 'sent' then 1 when 'delayed' then 2 when 'delivered' then 3
    when 'opened' then 4 when 'clicked' then 5
    when 'bounced' then 6 when 'complained' then 6 when 'failed' then 6 else -1 end;
$$;


-- A2. Templates ---------------------------------------------------------------------

-- The admin's HTML templates. The HTML is cleaned on the server before it is
-- stored (src/lib/email/campaign/sanitize.ts), and again before each send.
-- text_body is the plain text part; null means it is made from the HTML.
create table if not exists public.email_templates (
  id          uuid        primary key default gen_random_uuid(),
  name        text        not null,
  subject     text        not null,
  preheader   text,
  html        text        not null,
  text_body   text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),

  constraint email_templates_name_sane check (char_length(btrim(name)) between 1 and 80),
  constraint email_templates_subject_sane check (char_length(btrim(subject)) between 1 and 200),
  constraint email_templates_preheader_sane check (preheader is null or char_length(preheader) <= 200),
  constraint email_templates_html_sane check (char_length(html) between 1 and 200000),
  constraint email_templates_text_sane check (text_body is null or char_length(text_body) <= 100000)
);

create index if not exists email_templates_updated_idx on public.email_templates (updated_at desc);

alter table public.email_templates enable row level security;
revoke all on public.email_templates from anon, authenticated;
grant select, insert, update, delete on public.email_templates to service_role;


-- A3. Campaigns and their recipients ------------------------------------------------

-- One send of a template to an audience. The subject, preheader, HTML and
-- text are copied in when the send starts, so editing the template later
-- never changes mail already on its way. status: sending while batches go
-- out, paused when the admin stops it, done when no address is left,
-- cancelled when stopped for good (the addresses not sent stay queued).
create table if not exists public.email_campaigns (
  id             uuid        primary key default gen_random_uuid(),
  template_id    uuid        references public.email_templates (id) on delete set null,
  name           text        not null,
  subject        text        not null,
  preheader      text,
  html           text        not null,
  text_body      text        not null,
  audience       jsonb       not null default '{}'::jsonb,
  audience_label text        not null,
  from_address   text        not null,
  status         text        not null default 'sending',
  recipients     integer     not null default 0,
  excluded       integer     not null default 0,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  finished_at    timestamptz,

  constraint email_campaigns_status_known check (status in ('sending', 'paused', 'done', 'cancelled')),
  constraint email_campaigns_name_sane check (char_length(btrim(name)) between 1 and 80),
  constraint email_campaigns_subject_sane check (char_length(btrim(subject)) between 1 and 200),
  constraint email_campaigns_preheader_sane check (preheader is null or char_length(preheader) <= 200),
  constraint email_campaigns_html_sane check (char_length(html) between 1 and 200000),
  constraint email_campaigns_text_sane check (char_length(text_body) <= 100000),
  constraint email_campaigns_audience_shape check (jsonb_typeof(audience) = 'object' and pg_column_size(audience) <= 8192),
  constraint email_campaigns_label_sane check (char_length(audience_label) between 1 and 200),
  constraint email_campaigns_from_sane check (char_length(from_address) between 3 and 254),
  constraint email_campaigns_counts_sane check (recipients between 0 and 1000000 and excluded between 0 and 1000000)
);

create index if not exists email_campaigns_created_idx on public.email_campaigns (created_at desc);

-- email_log.campaign_id (A1) points here; a deleted campaign leaves its log rows.
alter table public.email_log drop constraint if exists email_log_campaign_fk;
alter table public.email_log add constraint email_log_campaign_fk foreign key (campaign_id) references public.email_campaigns (id) on delete set null;

alter table public.email_campaigns enable row level security;
revoke all on public.email_campaigns from anon, authenticated;
grant select, insert, update, delete on public.email_campaigns to service_role;

-- One row per address of a campaign. state moves queued, then sending (in a
-- batch, with batch_key), then sent or failed. A batch that died half way
-- keeps its key and its rows, and goes again exactly as it was, under the
-- same Idempotency-Key, so Resend never sends it twice. The event times are
-- copied from Resend's events for the campaign's totals, which outlive the
-- 90 days of email_log. Kept 400 days after the campaign (email_round_upkeep).
create table if not exists public.email_campaign_recipients (
  id            bigint      generated always as identity primary key,
  campaign_id   uuid        not null references public.email_campaigns (id) on delete cascade,
  email         text        not null,
  user_id       uuid        references auth.users (id) on delete set null,
  first_name    text,
  username      text,
  state         text        not null default 'queued',
  batch_key     text,
  claimed_at    timestamptz,
  attempts      integer     not null default 0,
  provider_id   text,
  error         text,
  sent_at       timestamptz,
  delivered_at  timestamptz,
  opened_at     timestamptz,
  clicked_at    timestamptz,
  bounced_at    timestamptz,
  complained_at timestamptz,
  failed_at     timestamptz,

  constraint email_campaign_recipients_one unique (campaign_id, email),
  constraint email_campaign_recipients_state_known check (state in ('queued', 'sending', 'sent', 'failed')),
  constraint email_campaign_recipients_email_sane check (email = lower(email) and char_length(email) between 3 and 254),
  constraint email_campaign_recipients_name_sane check (first_name is null or char_length(first_name) <= 80),
  constraint email_campaign_recipients_username_sane check (username is null or char_length(username) <= 40),
  constraint email_campaign_recipients_batch_sane check (batch_key is null or batch_key ~ '^b[0-9]{1,19}$'),
  constraint email_campaign_recipients_attempts_sane check (attempts between 0 and 100),
  constraint email_campaign_recipients_provider_sane check (provider_id is null or provider_id ~ '^[A-Za-z0-9_-]{1,100}$'),
  constraint email_campaign_recipients_error_sane check (error is null or char_length(error) <= 200)
);

create index if not exists email_campaign_recipients_state_idx on public.email_campaign_recipients (campaign_id, state, id);
create unique index if not exists email_campaign_recipients_provider_idx on public.email_campaign_recipients (provider_id) where provider_id is not null;

alter table public.email_campaign_recipients enable row level security;
revoke all on public.email_campaign_recipients from anon, authenticated;
grant select, insert, update, delete on public.email_campaign_recipients to service_role;


-- A4. Suppressions ------------------------------------------------------------------

-- Addresses that never get campaign mail again: the person unsubscribed, a
-- campaign email to it bounced for good, or it was marked as spam. Sign in
-- codes and other account email still go. Stored lowercase, one row per
-- address; the first reason stays.
create table if not exists public.email_suppressions (
  email       text        primary key,
  reason      text        not null,
  campaign_id uuid        references public.email_campaigns (id) on delete set null,
  created_at  timestamptz not null default now(),

  constraint email_suppressions_email_sane check (email = lower(email) and char_length(email) between 3 and 254),
  constraint email_suppressions_reason_known check (reason in ('unsubscribed', 'bounced', 'complained'))
);

create index if not exists email_suppressions_campaign_idx on public.email_suppressions (campaign_id) where campaign_id is not null;

alter table public.email_suppressions enable row level security;
revoke all on public.email_suppressions from anon, authenticated;
grant select, insert, update, delete on public.email_suppressions to service_role;


-- A5. Functions ---------------------------------------------------------------------

-- Takes the next batch of a sending campaign, for one request to send. Under
-- a lock per campaign, so two requests never take the same rows. Answers
-- jsonb {state, batch_key, rows}:
--   state 'batch': rows to send now, each {id, email, first_name, username,
--     user_id}, in id order, with their batch_key. A queued row whose
--     address is in email_suppressions fails first, never sent (reason
--     suppressed), so an unsubscribe during a paused campaign holds when it
--     resumes. A batch given out more
--     than p_stale_seconds ago and never marked (its request died), or one
--     given back (email_campaign_release), comes back first, with the same
--     key and the same rows.
--   state 'busy': another request holds a batch that is not stale yet.
--   state 'done': nothing is left; the campaign is marked done.
--   state 'paused', 'cancelled' or 'missing': the campaign is not sending.
create or replace function public.email_campaign_claim(p_campaign uuid, p_limit integer, p_stale_seconds integer)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_status text;
  v_key    text;
  v_gone   integer;
  v_limit  integer := least(greatest(coalesce(p_limit, 100), 1), 100);
  v_stale  interval := make_interval(secs => least(greatest(coalesce(p_stale_seconds, 120), 10), 3600));
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('email_campaign:' || p_campaign::text));
  select c.status into v_status from public.email_campaigns c where c.id = p_campaign for update;
  if not found then
    return jsonb_build_object('state', 'missing');
  elsif v_status <> 'sending' then
    return jsonb_build_object('state', v_status);
  end if;

  -- A batch out with a live request: wait for it.
  if exists (select 1 from public.email_campaign_recipients r
              where r.campaign_id = p_campaign and r.state = 'sending'
                and r.claimed_at is not null and r.claimed_at > now() - v_stale) then
    return jsonb_build_object('state', 'busy');
  end if;

  -- A batch given back or left by a request that died: the same rows again.
  select r.batch_key into v_key from public.email_campaign_recipients r
   where r.campaign_id = p_campaign and r.state = 'sending'
   order by r.id limit 1;

  if v_key is null then
    -- An address suppressed since the campaign started (an unsubscribe
    -- while it was paused, a bounce or spam report from an earlier batch)
    -- is never sent: its queued row fails now, with the reason suppressed,
    -- and gets its email_log row. Checked a batch's worth at a time, until
    -- the next batch holds no suppressed address. A batch already out keeps
    -- its rows, since it goes again under the same Idempotency-Key.
    loop
      with gone as (
        update public.email_campaign_recipients r
           set state = 'failed', error = 'suppressed', failed_at = now(), claimed_at = null
         where r.id in (select r2.id from public.email_campaign_recipients r2
                         where r2.campaign_id = p_campaign and r2.state = 'queued'
                         order by r2.id limit v_limit)
           and exists (select 1 from public.email_suppressions s where s.email = r.email)
        returning r.email, r.user_id
      ), logged as (
        insert into public.email_log (kind, to_address, user_id, status, error, subject, campaign_id, failed_at)
        select 'campaign', g.email, g.user_id, 'failed', 'suppressed', left(c.subject, 200), p_campaign, now()
          from gone g join public.email_campaigns c on c.id = p_campaign
        returning 1
      )
      select count(*)::integer into v_gone from gone;
      exit when v_gone = 0;
    end loop;

    select 'b' || min(q.id)::text into v_key
      from (select r.id from public.email_campaign_recipients r
             where r.campaign_id = p_campaign and r.state = 'queued'
             order by r.id limit v_limit) q;
    if v_key is null then
      update public.email_campaigns c set status = 'done', finished_at = coalesce(c.finished_at, now()), updated_at = now()
       where c.id = p_campaign;
      return jsonb_build_object('state', 'done');
    end if;
    update public.email_campaign_recipients r set state = 'sending', batch_key = v_key
     where r.id in (select r2.id from public.email_campaign_recipients r2
                     where r2.campaign_id = p_campaign and r2.state = 'queued'
                     order by r2.id limit v_limit);
  end if;

  update public.email_campaign_recipients r set claimed_at = now()
   where r.campaign_id = p_campaign and r.state = 'sending' and r.batch_key = v_key;

  if random() < 0.02 then
    perform public.email_round_upkeep();
  end if;

  return jsonb_build_object('state', 'batch', 'batch_key', v_key, 'rows', coalesce((
    select jsonb_agg(jsonb_build_object('id', r.id, 'email', r.email, 'first_name', r.first_name, 'username', r.username, 'user_id', r.user_id) order by r.id)
      from public.email_campaign_recipients r
     where r.campaign_id = p_campaign and r.state = 'sending' and r.batch_key = v_key), '[]'::jsonb));
end;
$$;

-- Marks a batch's rows as Resend answered them: p_results is an array of
-- {id, provider_id} for the rows Resend took, and {id, error} for a row it
-- refused for good. Only rows still in this batch move, so a second call
-- for the same batch changes nothing. Each sent or failed row gets its
-- email_log row, so the Outbound view lists it. Answers how many moved.
create or replace function public.email_campaign_mark(p_campaign uuid, p_batch_key text, p_results jsonb)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_subject text;
  v_n       integer;
begin
  if jsonb_typeof(p_results) <> 'array' then
    return 0;
  end if;
  select c.subject into v_subject from public.email_campaigns c where c.id = p_campaign;

  with input as (
    select (e ->> 'id')::bigint as id,
           nullif(e ->> 'provider_id', '') as provider_id,
           left(nullif(e ->> 'error', ''), 200) as error
      from jsonb_array_elements(p_results) e
     where e ->> 'id' ~ '^[0-9]{1,19}$'
  ), moved as (
    update public.email_campaign_recipients r
       set state = case when i.provider_id is not null or i.error is null then 'sent' else 'failed' end,
           provider_id = case when i.provider_id ~ '^[A-Za-z0-9_-]{1,100}$' then i.provider_id end,
           error = case when i.provider_id is null then i.error end,
           sent_at = case when i.provider_id is not null or i.error is null then now() end,
           failed_at = case when i.provider_id is null and i.error is not null then now() end,
           claimed_at = null,
           attempts = least(r.attempts + 1, 100)
      from input i
     where r.id = i.id and r.campaign_id = p_campaign and r.state = 'sending' and r.batch_key = p_batch_key
    returning r.email, r.user_id, r.state, r.provider_id, r.error
  ), logged as (
    insert into public.email_log (kind, to_address, user_id, status, provider_id, error, subject, campaign_id, sent_at, failed_at)
    select 'campaign', m.email, m.user_id, m.state, m.provider_id, m.error, left(v_subject, 200), p_campaign,
           case when m.state = 'sent' then now() end, case when m.state = 'failed' then now() end
      from moved m
    on conflict do nothing
    returning 1
  )
  select count(*)::integer into v_n from moved;

  update public.email_campaigns c set updated_at = now() where c.id = p_campaign;
  return v_n;
end;
$$;

-- Gives a batch back after a failure that may pass (Resend busy, a network
-- error, a timeout), so the next request sends the same rows under the same
-- key. After p_max_attempts tries the rows fail for good, with the error.
-- Answers 'retry' or 'failed'.
create or replace function public.email_campaign_release(p_campaign uuid, p_batch_key text, p_error text, p_max_attempts integer)
returns text
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_attempts integer;
  v_subject  text;
begin
  update public.email_campaign_recipients r
     set attempts = least(r.attempts + 1, 100), claimed_at = null, error = left(p_error, 200)
   where r.campaign_id = p_campaign and r.state = 'sending' and r.batch_key = p_batch_key;
  select max(r.attempts) into v_attempts from public.email_campaign_recipients r
   where r.campaign_id = p_campaign and r.state = 'sending' and r.batch_key = p_batch_key;
  if v_attempts is null or v_attempts < least(greatest(coalesce(p_max_attempts, 5), 1), 20) then
    return 'retry';
  end if;
  select c.subject into v_subject from public.email_campaigns c where c.id = p_campaign;
  with failed as (
    update public.email_campaign_recipients r set state = 'failed', failed_at = now()
     where r.campaign_id = p_campaign and r.state = 'sending' and r.batch_key = p_batch_key
    returning r.email, r.user_id, r.error
  )
  insert into public.email_log (kind, to_address, user_id, status, error, subject, campaign_id, failed_at)
  select 'campaign', f.email, f.user_id, 'failed', f.error, left(v_subject, 200), p_campaign, now() from failed f;
  return 'failed';
end;
$$;

-- Records one Resend event for a message, found by Resend's id: its time,
-- the open and click counts, and the status when it moves forward. The
-- campaign recipient row gets the same time. A hard bounce (p_suppress) or a
-- spam report on a campaign email adds the address to email_suppressions.
-- p_type is the status: sent, delayed, delivered, opened, clicked, bounced,
-- complained or failed. Answers the row's kind, user, address, campaign and
-- whether its status moved, or nothing when no row has that id.
create or replace function public.email_log_event(p_provider_id text, p_type text, p_detail text, p_suppress boolean)
returns table (kind text, user_id uuid, to_address text, campaign_id uuid, moved boolean)
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_row public.email_log%rowtype;
  v_move boolean;
begin
  if public.email_event_rank(p_type) < 1 or p_provider_id is null then
    return;
  end if;
  select * into v_row from public.email_log e where e.provider_id = p_provider_id for update;
  if not found then
    return;
  end if;
  v_move := public.email_event_rank(p_type) > public.email_event_rank(v_row.status);

  update public.email_log e set
    status        = case when v_move then p_type else e.status end,
    error         = case when p_type in ('bounced', 'complained', 'failed', 'delayed') then coalesce(left(p_detail, 200), e.error) else e.error end,
    updated_at    = now(),
    sent_at       = case when p_type = 'sent' then coalesce(e.sent_at, now()) else e.sent_at end,
    delayed_at    = case when p_type = 'delayed' then coalesce(e.delayed_at, now()) else e.delayed_at end,
    delivered_at  = case when p_type = 'delivered' then coalesce(e.delivered_at, now()) else e.delivered_at end,
    opened_at     = case when p_type in ('opened', 'clicked') then coalesce(e.opened_at, now()) else e.opened_at end,
    clicked_at    = case when p_type = 'clicked' then coalesce(e.clicked_at, now()) else e.clicked_at end,
    bounced_at    = case when p_type = 'bounced' then coalesce(e.bounced_at, now()) else e.bounced_at end,
    complained_at = case when p_type = 'complained' then coalesce(e.complained_at, now()) else e.complained_at end,
    failed_at     = case when p_type = 'failed' then coalesce(e.failed_at, now()) else e.failed_at end,
    opens         = case when p_type = 'opened' then least(e.opens + 1, 1000000) else e.opens end,
    clicks        = case when p_type = 'clicked' then least(e.clicks + 1, 1000000) else e.clicks end
   where e.id = v_row.id;

  update public.email_campaign_recipients r set
    delivered_at  = case when p_type = 'delivered' then coalesce(r.delivered_at, now()) else r.delivered_at end,
    opened_at     = case when p_type in ('opened', 'clicked') then coalesce(r.opened_at, now()) else r.opened_at end,
    clicked_at    = case when p_type = 'clicked' then coalesce(r.clicked_at, now()) else r.clicked_at end,
    bounced_at    = case when p_type = 'bounced' then coalesce(r.bounced_at, now()) else r.bounced_at end,
    complained_at = case when p_type = 'complained' then coalesce(r.complained_at, now()) else r.complained_at end,
    failed_at     = case when p_type = 'failed' then coalesce(r.failed_at, now()) else r.failed_at end
   where r.provider_id = p_provider_id;

  if v_row.kind = 'campaign' and ((p_type = 'bounced' and coalesce(p_suppress, false)) or p_type = 'complained') then
    insert into public.email_suppressions (email, reason, campaign_id)
    values (lower(v_row.to_address), p_type, v_row.campaign_id)
    on conflict (email) do nothing;
  end if;

  return query select v_row.kind, v_row.user_id, v_row.to_address, v_row.campaign_id, v_move;
end;
$$;

-- Unsubscribes an address from campaign mail, from the signed link in a
-- campaign email. Answers true when it was new, false when it was already
-- suppressed.
create or replace function public.email_unsubscribe(p_email text, p_campaign uuid)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if p_email is null or char_length(p_email) not between 3 and 254 then
    return false;
  end if;
  insert into public.email_suppressions (email, reason, campaign_id)
  values (lower(btrim(p_email)), 'unsubscribed',
          case when exists (select 1 from public.email_campaigns c where c.id = p_campaign) then p_campaign end)
  on conflict (email) do nothing;
  return found;
end;
$$;

-- Each campaign's totals, newest first, for the Outbound view: addresses,
-- sent, failed, still queued, and how many were delivered, opened, clicked,
-- bounced, marked as spam and unsubscribed from it. p_campaign null answers
-- the newest p_limit campaigns.
create or replace function public.email_campaign_totals(p_campaign uuid, p_limit integer)
returns table (
  id uuid, name text, subject text, audience_label text, status text, created_at timestamptz, finished_at timestamptz,
  recipients integer, excluded integer, queued integer, sending integer, sent integer, failed integer,
  delivered integer, opened integer, clicked integer, bounced integer, complained integer, unsubscribed integer
)
language sql
stable
set search_path = ''
as $$
  select c.id, c.name, c.subject, c.audience_label, c.status, c.created_at, c.finished_at,
         c.recipients, c.excluded,
         count(*) filter (where r.state = 'queued')::integer,
         count(*) filter (where r.state = 'sending')::integer,
         count(*) filter (where r.state = 'sent')::integer,
         count(*) filter (where r.state = 'failed')::integer,
         count(r.delivered_at)::integer,
         count(r.opened_at)::integer,
         count(r.clicked_at)::integer,
         count(r.bounced_at)::integer,
         count(r.complained_at)::integer,
         (select count(*)::integer from public.email_suppressions s where s.campaign_id = c.id and s.reason = 'unsubscribed')
    from (select * from public.email_campaigns c0
           where p_campaign is null or c0.id = p_campaign
           order by c0.created_at desc
           limit least(greatest(coalesce(p_limit, 20), 1), 200)) c
    left join public.email_campaign_recipients r on r.campaign_id = c.id
   group by c.id, c.name, c.subject, c.audience_label, c.status, c.created_at, c.finished_at, c.recipients, c.excluded
   order by c.created_at desc;
$$;

-- Deletes the recipient rows of campaigns made more than 400 days ago, as
-- the privacy policy promises; the campaign row and its copy stay. Run now
-- and then by email_campaign_claim, and every day by pg_cron where it is
-- installed. Answers how many rows went.
create or replace function public.email_round_upkeep()
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_n integer;
begin
  delete from public.email_campaign_recipients r
   using public.email_campaigns c
   where r.campaign_id = c.id and c.created_at < now() - interval '400 days';
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

do $$
begin
  if exists (select 1 from pg_catalog.pg_extension where extname = 'pg_cron') then
    execute $cron$select cron.schedule('coere-email-round-upkeep', '41 4 * * *', 'select public.email_round_upkeep()')$cron$;
  end if;
exception when others then
  raise notice 'email round upkeep not scheduled: %', sqlerrm;
end;
$$;


-- A6. Security kinds ----------------------------------------------------------------

insert into public.security_event_kinds (kind, suspicious) values
  ('email_campaign_sent', false), ('email_unsubscribed', false)
on conflict (kind) do update set suspicious = excluded.suspicious;


-- A. Who may run what ---------------------------------------------------------------

revoke all on function public.email_campaign_claim(uuid, integer, integer) from public, anon, authenticated;
revoke all on function public.email_campaign_mark(uuid, text, jsonb) from public, anon, authenticated;
revoke all on function public.email_campaign_release(uuid, text, text, integer) from public, anon, authenticated;
revoke all on function public.email_log_event(text, text, text, boolean) from public, anon, authenticated;
revoke all on function public.email_unsubscribe(text, uuid) from public, anon, authenticated;
revoke all on function public.email_campaign_totals(uuid, integer) from public, anon, authenticated;
revoke all on function public.email_round_upkeep() from public, anon, authenticated;
revoke all on function public.email_event_rank(text) from public, anon, authenticated;

grant execute on function public.email_campaign_claim(uuid, integer, integer) to service_role;
grant execute on function public.email_campaign_mark(uuid, text, jsonb) to service_role;
grant execute on function public.email_campaign_release(uuid, text, text, integer) to service_role;
grant execute on function public.email_log_event(text, text, text, boolean) to service_role;
grant execute on function public.email_unsubscribe(text, uuid) to service_role;
grant execute on function public.email_campaign_totals(uuid, integer) to service_role;
grant execute on function public.email_round_upkeep() to service_role;
grant execute on function public.email_event_rank(text) to service_role;

-- ===========================================================================
-- END of section A
-- ===========================================================================


-- ===========================================================================
-- R. Requests: contact, access and hiring
-- ===========================================================================
--
-- Three public forms and the admin tabs that read them (docs/admin.md,
-- Requests; docs/security.md 13):
--
--   R1. contact_requests: the Contact form. Status New, Read, Replied or
--       Archived. Kept 12 months after it arrives.
--   R2. access_requests: Request access. Status Pending, Approved or
--       Declined, who decided and when, and the personal invite an
--       approval made (growth_invites). Kept 12 months after the decision,
--       or after it arrives while it waits.
--   R3. job_applications: the careers form, with the resume's path in the
--       private bucket `resumes`. Status New, Reviewing, Interview, Offer
--       or Rejected, and the team's notes. Deleted with its resume 12
--       months after it arrives (delete_after).
--   R4. The private bucket `resumes`: PDF, DOC or DOCX, at most 4 MB, no
--       policy, so only the server's secret key reads or writes it. Admins
--       download through short lived signed addresses.
--   R5. The functions: add an access request once per address, the counts
--       for the tabs, and the upkeep that keeps the promises on how long
--       each is kept and lists resume files no row points to, for the
--       server to remove through the Storage API.
--
-- Every table has Row Level Security on and no policy. Every function runs
-- for service_role only.


-- R1. Contact requests --------------------------------------------------------------

create table if not exists public.contact_requests (
  id          bigint      generated always as identity primary key,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  name        text        not null,
  email       text        not null,
  company     text,
  topic       text        not null default 'general',
  message     text        not null,
  status      text        not null default 'new',
  read_at     timestamptz,
  replied_at  timestamptz,
  ip_hash     text,

  constraint contact_requests_name_sane check (char_length(btrim(name)) between 1 and 100),
  constraint contact_requests_email_sane check (char_length(email) between 3 and 254 and email = lower(email) and email like '%_@_%'),
  constraint contact_requests_company_sane check (company is null or char_length(company) <= 120),
  constraint contact_requests_topic_known check (topic in ('general', 'sales', 'press', 'support', 'partnership')),
  constraint contact_requests_message_sane check (char_length(btrim(message)) between 1 and 5000),
  constraint contact_requests_status_known check (status in ('new', 'read', 'replied', 'archived')),
  constraint contact_requests_ip_sane check (ip_hash is null or ip_hash ~ '^[0-9a-f]{16}$')
);

create index if not exists contact_requests_created_idx on public.contact_requests (created_at desc);
create index if not exists contact_requests_status_idx on public.contact_requests (status, created_at desc);


-- R2. Access requests ---------------------------------------------------------------

-- One request per address: email is stored lowercase and unique, so a second
-- try from the same address is answered the same thanks and stores nothing
-- (access_request_add). name fits an invite's name (60), since an approval
-- makes the invite with it.
create table if not exists public.access_requests (
  id              bigint      generated always as identity primary key,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  name            text        not null,
  email           text        not null unique,
  company         text,
  use_case        text,
  status          text        not null default 'pending',
  decided_at      timestamptz,
  decided_by      text,
  decided_ip_hash text,
  invite_id       bigint      references public.growth_invites (id) on delete set null,
  emailed_at      timestamptz,
  ip_hash         text,

  constraint access_requests_name_sane check (char_length(btrim(name)) between 1 and 60),
  constraint access_requests_email_sane check (char_length(email) between 3 and 254 and email = lower(email) and email like '%_@_%'),
  constraint access_requests_company_sane check (company is null or char_length(company) <= 120),
  constraint access_requests_use_sane check (use_case is null or char_length(use_case) <= 1000),
  constraint access_requests_status_known check (status in ('pending', 'approved', 'declined')),
  constraint access_requests_decided check ((status = 'pending') = (decided_at is null)),
  constraint access_requests_by_known check (decided_by is null or decided_by in ('panel', 'terminal', 'assistant')),
  constraint access_requests_ip_sane check (ip_hash is null or ip_hash ~ '^[0-9a-f]{16}$'),
  constraint access_requests_decided_ip_sane check (decided_ip_hash is null or decided_ip_hash ~ '^[0-9a-f]{16}$')
);

create index if not exists access_requests_created_idx on public.access_requests (created_at desc);
create index if not exists access_requests_status_idx on public.access_requests (status, created_at desc);
create index if not exists access_requests_invite_idx on public.access_requests (invite_id) where invite_id is not null;


-- R3. Job applications --------------------------------------------------------------

-- resume_path is the object's name in the bucket `resumes`: a random id the
-- server made and the type it found in the file's first bytes, never the
-- name the person's computer gave it.
create table if not exists public.job_applications (
  id            bigint      generated always as identity primary key,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  role          text        not null,
  name          text        not null,
  email         text        not null,
  link          text,
  why           text,
  resume_path   text        not null unique,
  resume_type   text        not null,
  resume_bytes  integer     not null,
  consent_at    timestamptz not null,
  status        text        not null default 'new',
  notes         text,
  delete_after  timestamptz not null default now() + interval '12 months',
  ip_hash       text,

  constraint job_applications_role_known check (role in ('software-engineer-intern', 'marketing-officer')),
  constraint job_applications_name_sane check (char_length(btrim(name)) between 1 and 100),
  constraint job_applications_email_sane check (char_length(email) between 3 and 254 and email = lower(email) and email like '%_@_%'),
  constraint job_applications_link_sane check (link is null or (char_length(link) <= 300 and link ~ '^https?://')),
  constraint job_applications_why_sane check (why is null or char_length(why) <= 2000),
  constraint job_applications_path_shape check (resume_path ~ '^[0-9a-f]{32}\.(pdf|doc|docx)$'),
  constraint job_applications_type_known check (resume_type in ('application/pdf', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document')),
  constraint job_applications_bytes_sane check (resume_bytes between 1 and 4194304),
  constraint job_applications_status_known check (status in ('new', 'reviewing', 'interview', 'offer', 'rejected')),
  constraint job_applications_notes_sane check (notes is null or char_length(notes) <= 4000),
  constraint job_applications_kept check (delete_after <= created_at + interval '12 months 1 day'),
  constraint job_applications_ip_sane check (ip_hash is null or ip_hash ~ '^[0-9a-f]{16}$')
);

create index if not exists job_applications_created_idx on public.job_applications (created_at desc);
create index if not exists job_applications_role_idx on public.job_applications (role, status, created_at desc);
create index if not exists job_applications_delete_idx on public.job_applications (delete_after);

-- When the upkeep last ran, so it runs at most once an hour across every server.
create table if not exists public.requests_upkeep_state (
  id     boolean     primary key default true,
  ran_at timestamptz not null default '-infinity',

  constraint requests_upkeep_state_one check (id)
);

insert into public.requests_upkeep_state (id) values (true) on conflict (id) do nothing;

alter table public.contact_requests      enable row level security;
alter table public.access_requests       enable row level security;
alter table public.job_applications      enable row level security;
alter table public.requests_upkeep_state enable row level security;

revoke all on public.contact_requests, public.access_requests, public.job_applications, public.requests_upkeep_state from anon, authenticated;
grant select, insert, update, delete on public.contact_requests, public.access_requests, public.job_applications, public.requests_upkeep_state to service_role;


-- R4. The resume bucket -------------------------------------------------------------

-- Private, 4 MB, three types. No policy on storage.objects names it, so
-- only the secret key reaches it. A bucket that already exists is left as
-- it is; db:check and the admin Database page show whether it is private.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('resumes', 'resumes', false, 4194304,
        array['application/pdf', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'])
on conflict (id) do nothing;


-- R5. Functions ---------------------------------------------------------------------

-- Adds a request for an address that has none. Answers 'added', or 'exists'
-- when the address already asked, whatever came of it, so the form can
-- answer the same thanks either way and send the thank you email once.
create or replace function public.access_request_add(p_name text, p_email text, p_company text, p_use_case text, p_ip_hash text)
returns text
language plpgsql
security invoker
set search_path = ''
as $$
begin
  insert into public.access_requests (name, email, company, use_case, ip_hash)
  values (btrim(p_name), lower(btrim(p_email)), nullif(btrim(p_company), ''), nullif(btrim(p_use_case), ''), p_ip_hash)
  on conflict (email) do nothing;
  return case when found then 'added' else 'exists' end;
end;
$$;

-- Each tab's rows by status, for the filters.
create or replace function public.admin_request_counts()
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select jsonb_build_object(
    'contact', coalesce((select jsonb_object_agg(status, n) from (select status, count(*)::int as n from public.contact_requests group by status) c), '{}'::jsonb),
    'access',  coalesce((select jsonb_object_agg(status, n) from (select status, count(*)::int as n from public.access_requests group by status) a), '{}'::jsonb),
    'hiring',  coalesce((select jsonb_object_agg(role || ':' || status, n) from (select role, status, count(*)::int as n from public.job_applications group by role, status) h), '{}'::jsonb)
  );
$$;

-- Keeps the promises the privacy policy makes, a few thousand rows a run:
-- a contact request goes 12 months after it arrives, an access request 12
-- months after its decision (or after it arrives while it waits), and an
-- application on its delete_after. Then it lists, up to 200, the files in
-- `resumes` that no application points to and that are older than an hour:
-- the resumes of the applications it just deleted, and any upload whose row
-- was never written. The server removes those through the Storage API,
-- since Storage keeps the file itself, and the next run lists any it missed.
create or replace function public.requests_upkeep_run()
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_contact      integer;
  v_access       integer;
  v_applications integer;
  v_orphans      text[];
begin
  delete from public.contact_requests c where c.ctid = any(array(
    select x.ctid from public.contact_requests x where x.created_at < now() - interval '12 months' limit 5000));
  get diagnostics v_contact = row_count;
  delete from public.access_requests a where a.ctid = any(array(
    select x.ctid from public.access_requests x where coalesce(x.decided_at, x.created_at) < now() - interval '12 months' limit 5000));
  get diagnostics v_access = row_count;
  delete from public.job_applications j where j.ctid = any(array(
    select x.ctid from public.job_applications x where x.delete_after < now() limit 5000));
  get diagnostics v_applications = row_count;
  select coalesce(array_agg(o.name order by o.name), '{}') into v_orphans
    from (select s.name from storage.objects s
           where s.bucket_id = 'resumes' and s.created_at < now() - interval '1 hour'
             and not exists (select 1 from public.job_applications j where j.resume_path = s.name)
           order by s.created_at limit 200) o;
  return jsonb_build_object('due', true, 'contact', v_contact, 'access', v_access,
                            'applications', v_applications, 'orphans', to_jsonb(v_orphans));
end;
$$;

-- Runs the upkeep at most once an hour, whoever asks (the proxy's hourly
-- turn on each server instance). Two callers at once cannot both run it.
create or replace function public.requests_upkeep()
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
begin
  update public.requests_upkeep_state u set ran_at = now()
   where u.id and u.ran_at < now() - interval '1 hour';
  if not found then
    return jsonb_build_object('due', false);
  end if;
  return public.requests_upkeep_run();
end;
$$;


-- R6. Who may run what -------------------------------------------------------------

revoke all on function public.access_request_add(text, text, text, text, text) from public, anon, authenticated;
revoke all on function public.admin_request_counts() from public, anon, authenticated;
revoke all on function public.requests_upkeep_run() from public, anon, authenticated;
revoke all on function public.requests_upkeep() from public, anon, authenticated;

grant execute on function public.access_request_add(text, text, text, text, text) to service_role;
grant execute on function public.admin_request_counts() to service_role;
grant execute on function public.requests_upkeep_run() to service_role;
grant execute on function public.requests_upkeep() to service_role;

-- ===========================================================================
-- END of section R
-- ===========================================================================


-- ===========================================================================
-- I. Invite only: the seat a sign up holds while its account is made
-- ===========================================================================
--
-- While invite only is on (docs/accounts.md 3.1.5), a sign up takes one use
-- of its invite before the account is made (growth_invite_claim), so people
-- who share a one use link cannot all get an account. The use is counted on
-- the invite at once, under the same `uses < max_uses` rule
-- growth_redeem_invite (file 14) keeps, and a row in growth_invite_holds
-- says whose it is. If the account is not made, the sign up gives the use
-- back (growth_invite_release). Once it is made, growth_sign_up_settle turns
-- the hold into the redemption in one transaction: it gives the use back
-- and growth_on_sign_up (file 14) takes it again at once, with the invite
-- row locked from the one to the other, so the use is counted once and
-- nobody else can take it in between. A hold left by a sign up that died
-- gives its use back after 30 minutes, at the next claim on that invite.
-- With invite only off, nothing here runs.


-- I1. Holds ------------------------------------------------------------------------

create table if not exists public.growth_invite_holds (
  hold_key   uuid        primary key,
  invite_id  bigint      not null references public.growth_invites (id) on delete cascade,
  created_at timestamptz not null default now()
);

create index if not exists growth_invite_holds_invite_idx on public.growth_invite_holds (invite_id, created_at);

alter table public.growth_invite_holds enable row level security;
revoke all on public.growth_invite_holds from anon, authenticated;
grant select, insert, update, delete on public.growth_invite_holds to service_role;


-- I2. Functions ---------------------------------------------------------------------

-- Takes one use of the invite with this code for the sign up p_hold names.
-- Answers 'claimed' (again for the same hold, so a retry is safe), or why
-- not: unknown, revoked, used_up or expired. Two sign ups at once on a one
-- use invite: the update's `uses < max_uses` lets one through.
create or replace function public.growth_invite_claim(p_code text, p_hold uuid)
returns text
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_id    bigint;
  v_stale integer;
  v_state text;
begin
  if p_code is null or p_hold is null then
    return 'unknown';
  end if;
  select i.id into v_id from public.growth_invites i where i.code = p_code;
  if not found then
    return 'unknown';
  end if;
  if exists (select 1 from public.growth_invite_holds h where h.hold_key = p_hold and h.invite_id = v_id) then
    return 'claimed';
  end if;

  -- Holds of sign ups that died give their uses back.
  with stale as (
    delete from public.growth_invite_holds h
     where h.invite_id = v_id and h.created_at < now() - interval '30 minutes'
    returning 1
  )
  select count(*)::integer into v_stale from stale;
  if v_stale > 0 then
    update public.growth_invites i set uses = greatest(i.uses - v_stale, 0), updated_at = now() where i.id = v_id;
  end if;

  update public.growth_invites i set uses = i.uses + 1, updated_at = now()
   where i.id = v_id and i.revoked_at is null and i.expires_at > now() and i.uses < i.max_uses;
  if not found then
    select public.growth_invite_state(i.revoked_at, i.uses, i.max_uses, i.expires_at) into v_state
      from public.growth_invites i where i.id = v_id;
    return coalesce(v_state, 'unknown');
  end if;
  insert into public.growth_invite_holds (hold_key, invite_id) values (p_hold, v_id);
  return 'claimed';
end;
$$;

-- Gives a held use back: the account was not made. Answers true when there
-- was a hold to give back, false when it was settled or given back already.
create or replace function public.growth_invite_release(p_hold uuid)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_id bigint;
begin
  delete from public.growth_invite_holds h where h.hold_key = p_hold returning h.invite_id into v_id;
  if v_id is null then
    return false;
  end if;
  update public.growth_invites i set uses = greatest(i.uses - 1, 0), updated_at = now() where i.id = v_id;
  return true;
end;
$$;

-- growth_on_sign_up for a sign up that holds a use (p_hold), in one
-- transaction: the hold goes and its use is given back, with the invite
-- row locked until the end, then growth_on_sign_up redeems the invite,
-- which counts the use again. So the invite counts one use for the
-- account, as an invite redeemed without a hold does. With no hold left
-- (settled already, or given back after 30 minutes), it is
-- growth_on_sign_up alone, and a retry answers the first result.
create or replace function public.growth_sign_up_settle(
  p_hold uuid, p_user uuid, p_install uuid, p_invite text, p_referral text, p_device_key text, p_ip text, p_utm jsonb
) returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_id bigint;
begin
  if p_hold is not null then
    delete from public.growth_invite_holds h where h.hold_key = p_hold returning h.invite_id into v_id;
    if v_id is not null then
      update public.growth_invites i set uses = greatest(i.uses - 1, 0), updated_at = now() where i.id = v_id;
    end if;
  end if;
  return public.growth_on_sign_up(p_user, p_install, p_invite, p_referral, p_device_key, p_ip, p_utm);
end;
$$;


-- I3. Who may run what -------------------------------------------------------------

revoke all on function public.growth_invite_claim(text, uuid) from public, anon, authenticated;
revoke all on function public.growth_invite_release(uuid) from public, anon, authenticated;
revoke all on function public.growth_sign_up_settle(uuid, uuid, uuid, text, text, text, text, jsonb) from public, anon, authenticated;

grant execute on function public.growth_invite_claim(text, uuid) to service_role;
grant execute on function public.growth_invite_release(uuid) to service_role;
grant execute on function public.growth_sign_up_settle(uuid, uuid, uuid, text, text, text, text, jsonb) to service_role;

-- ===========================================================================
-- END of section I
-- ===========================================================================


-- ===========================================================================
-- D. Database browser: the security kinds of a row write
-- ===========================================================================

-- The Database page's table browser (docs/admin.md 13; docs/security.md 16)
-- edits, adds and deletes rows through supabase-js with the server key. It
-- reads the schema from PostgREST's own API description, so it needs no
-- function here. Each write is logged first, with the table, the row's key
-- and the column names, and a write whose log row is refused never runs.
-- These are the three kinds that log takes. Nothing else changes.

insert into public.security_event_kinds (kind, suspicious) values
  ('admin_row_updated', false), ('admin_row_inserted', false), ('admin_row_deleted', false)
on conflict (kind) do update set suspicious = excluded.suspicious;

-- ===========================================================================
-- END of section D
-- ===========================================================================


notify pgrst, 'reload schema';

-- ===========================================================================
-- END migration 20261211000000_admin_round
-- ===========================================================================


-- ===========================================================================
-- BEGIN migration 20261212000000_dev_round (dev round)
-- The same statements as migrations/20261212000000_dev_round.sql, one
-- marked section for each part of the dev round. Section E: browser
-- errors, rejections and warnings from the site and Coere's own extension
-- pages, grouped by fingerprint, resolved and reopened, kept 30 days.
-- Section V: developer accounts. profiles.developer, written only by the
-- server, and the security kind the admin's change writes.
-- Section M: reset memory. The reset stamp and when the extension applied
-- it, its security kind, reset_account_memory() and memory_reset_applied().
-- ===========================================================================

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
  -- 'site' with the page's path, 'extension' with the extension page's name,
  -- or 'server' with the route (20261217300000_dev_errors_server).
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
  constraint dev_error_events_source_known check (source in ('site', 'extension', 'server')),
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

-- ===========================================================================
-- END migration 20261212000000_dev_round
-- ===========================================================================


-- ===========================================================================
-- BEGIN migration 20261213000000_thin_v4 (thin v4)
-- The same statements as migrations/20261213000000_thin_v4.sql, one marked
-- section for each part (coere-v2 docs/design/v4-thin.md 8.2, 9, 10, 3.3).
-- The cloud's tables: the live memory file of each account and its lease,
-- build runs, steps and events, saved chats with their chunks, projects,
-- tombstones and change counter, and the one time tickets and frame
-- sessions. The private chats bucket, SQLite in the memory bucket, the
-- server functions and the pg_cron tick and upkeep. pgvector, pg_net and
-- pg_cron are used only where the project offers them.
-- ===========================================================================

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


-- ===========================================================================
-- BEGIN migration 20261214000000_full_reset (Reset everything)
-- The same statements as migrations/20261214000000_full_reset.sql. The
-- admin's full reset of one account: the stamp and when the extension
-- applied it, its security kind, reset_account_everything(), which does what
-- reset_account_memory() does and deletes the thin v4 chat, memory and build
-- rows where those tables exist, and full_reset_applied().
-- ===========================================================================

-- ===========================================================================
-- F1. The stamp and when the extension applied it
-- ===========================================================================

-- full_reset_at: when an admin last reset everything of this account. Null
-- when never. GET /api/v1/account answers it as fullResetAt, and the
-- extension wipes its saved chats, memory and first run when it sees a
-- newer one than it applied. full_reset_applied_at: when the extension
-- said it applied that reset; null while it waits. Neither is readable by
-- a signed in session: the profiles grants name their columns one by one.
alter table public.profiles add column if not exists full_reset_at timestamptz;
alter table public.profiles add column if not exists full_reset_applied_at timestamptz;


-- ===========================================================================
-- F2. The security kind
-- ===========================================================================

insert into public.security_event_kinds (kind, suspicious) values
  ('admin_reset_everything', false)
on conflict (kind) do update set suspicious = excluded.suspicious;


-- ===========================================================================
-- F3. The reset
-- ===========================================================================

-- Resets everything of one account on the server. The account row is
-- locked, so two resets at once take turns. Answers:
--   'ok'         done;
--   'not_found'  no such account;
--   'too_soon'   the last full reset was under a minute ago (a double click).
--
-- What reset_account_memory does: the memory_files row (the site removes
-- the Storage files and the organization part after it), the call_replay
-- rows, the free first build again as reset_first_build does, and the
-- memory totals. Then, for each thin v4 table that exists (file 17):
-- memory_page_calls (page writes that waited for a build step, so none
-- lands in the fresh memory), cloud_context_sends and
-- cloud_context_receipts (importing's sends that waited for a build step,
-- and what each answer offered, so no old line lands either), memory_stores, build_runs (with their
-- steps, events and live rows), chat_chunks,
-- chats, chat_projects, chat_tombstones (so a chat deleted before can be
-- saved again) and cloud_call_replay go. chat_libraries keeps its row with
-- its counts at zero and its change counter moved on, so a reader of
-- "what changed since" never sees a counter go back. account_leases moves
-- its fence on and ends the lease, so a build step that holds it writes
-- nothing more. The site removes the account's folder in the `chats`
-- bucket and its live memory files after this.
--
-- Spend, usage, holds and batches stay: they are money already spent or
-- held. The account, its sign in, plan, grants, devices, frame sessions,
-- settings, security log and every other account stay too. The memory
-- reset's own stamp is left as it is: the extension counts a memory reset
-- older than this one as done by it.
create or replace function public.reset_account_everything(p_user uuid)
returns text
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_last timestamptz;
  v_table text;
begin
  select p.full_reset_at into v_last from public.profiles p where p.id = p_user for update;
  if not found then
    return 'not_found';
  end if;
  if v_last is not null and v_last > now() - interval '1 minute' then
    return 'too_soon';
  end if;

  delete from public.memory_files where user_id = p_user;
  delete from public.call_replay where user_id = p_user;
  perform public.reset_first_build(p_user);

  -- Thin v4 (file 17), each only where its table exists. Children before parents.
  foreach v_table in array array['memory_page_calls', 'cloud_context_sends', 'cloud_context_receipts', 'memory_stores', 'build_live_events', 'build_events', 'build_steps', 'build_runs', 'chat_chunks', 'chats', 'chat_projects', 'chat_tombstones', 'cloud_call_replay'] loop
    if to_regclass('public.' || v_table) is not null then
      execute format('delete from public.%I where user_id = $1', v_table) using p_user;
    end if;
  end loop;
  if to_regclass('public.chat_libraries') is not null then
    execute 'update public.chat_libraries set seq = seq + 1, chats = 0, bytes = 0, updated_at = now() where user_id = $1' using p_user;
  end if;
  if to_regclass('public.account_leases') is not null then
    execute 'update public.account_leases set fence = fence + 1, until = least(until, now()) where user_id = $1' using p_user;
  end if;

  update public.profiles
     set full_reset_at = now(),
         full_reset_applied_at = null,
         updated_at = now()
   where id = p_user;
  perform public.set_memory_totals(p_user);
  return 'ok';
end;
$$;

revoke all on function public.reset_account_everything(uuid) from public, anon, authenticated;
grant execute on function public.reset_account_everything(uuid) to service_role;


-- ===========================================================================
-- F4. The extension applied it
-- ===========================================================================

-- The extension sends the stamp it applied. It is recorded only when it is
-- the account's newest full reset, compared to the millisecond since the
-- site answers the stamp as a JavaScript ISO time, so an old one never
-- marks a newer reset applied. True when recorded, or recorded already.
create or replace function public.full_reset_applied(p_user uuid, p_at timestamptz)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
begin
  update public.profiles p
     set full_reset_applied_at = coalesce(p.full_reset_applied_at, now())
   where p.id = p_user
     and p.full_reset_at is not null
     and date_trunc('milliseconds', p.full_reset_at) = date_trunc('milliseconds', p_at);
  return found;
end;
$$;

revoke all on function public.full_reset_applied(uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.full_reset_applied(uuid, timestamptz) to service_role;

-- PostgREST reads the new columns and functions at once.
notify pgrst, 'reload schema';

-- ===========================================================================
-- END migration 20261214000000_full_reset
-- ===========================================================================


-- ===========================================================================
-- BEGIN migration 20261215000000_google_avatar (profile pictures)
-- The same statements as migrations/20261215000000_google_avatar.sql:
-- profiles.avatar_url, the picture Google gave at a Google sign in, kept
-- only from Google's picture host and written only by the server.
-- ===========================================================================

alter table public.profiles add column if not exists avatar_url text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'profiles_avatar_sane' and conrelid = 'public.profiles'::regclass) then
    alter table public.profiles add constraint profiles_avatar_sane
      check (avatar_url is null or (char_length(avatar_url) <= 1000 and avatar_url like 'https://lh3.googleusercontent.com/%'));
  end if;
end;
$$;

grant select (avatar_url) on public.profiles to authenticated;

-- PostgREST reads the new column at once.
notify pgrst, 'reload schema';

-- ===========================================================================
-- END migration 20261215000000_google_avatar
-- ===========================================================================


-- ===========================================================================
-- BEGIN migration 20261217000000_google_sign_up_hook (Google sign up hook)
-- The same statements as migrations/20261217000000_google_sign_up_hook.sql:
-- the Before User Created hook that refuses a Google user the site did not
-- let in, and the short sign up passes the site writes before Google.
-- ===========================================================================

-- G2. Sign up passes ----------------------------------------------------------------

create table if not exists public.google_sign_up_passes (
  id            bigint      generated always as identity primary key,
  address_hash  text        not null check (address_hash ~ '^[0-9a-f]{64}$'),
  created_at    timestamptz not null default now(),
  expires_at    timestamptz not null default now() + interval '10 minutes',
  used_at       timestamptz
);

create index if not exists google_sign_up_passes_address_idx on public.google_sign_up_passes (address_hash, expires_at);

alter table public.google_sign_up_passes enable row level security;
revoke all on public.google_sign_up_passes from anon, authenticated, public;

-- The site writes a pass for an address hash and clears passes past their
-- time. True when written.
create or replace function public.google_sign_up_pass_issue(p_address_hash text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_address_hash is null or p_address_hash !~ '^[0-9a-f]{64}$' then
    return false;
  end if;
  delete from public.google_sign_up_passes where expires_at < now() - interval '1 day';
  insert into public.google_sign_up_passes (address_hash) values (p_address_hash);
  return true;
end;
$$;

revoke execute on function public.google_sign_up_pass_issue(text) from public, anon, authenticated;
grant execute on function public.google_sign_up_pass_issue(text) to service_role;


-- The hook ----------------------------------------------------------------------------

-- Supabase's documented shape: {} lets the user be made, and
-- {"error": {"http_code": 403, "message": "..."}} refuses it.
create or replace function public.hook_before_user_created(event jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_provider text := coalesce(event -> 'user' -> 'app_metadata' ->> 'provider', '');
  v_email    text := lower(btrim(coalesce(event -> 'user' ->> 'email', '')));
  v_address  text := btrim(coalesce(event -> 'metadata' ->> 'ip_address', ''));
  v_pass     bigint;
  v_refusal  jsonb := jsonb_build_object('error', jsonb_build_object(
    'http_code', 403,
    'message', 'Sign up on coere.ai to make a Coere account.'));
begin
  if v_provider = 'email' then
    return '{}'::jsonb;
  end if;
  if v_provider <> 'google' then
    return v_refusal;
  end if;

  -- G1. An approved access request for this email.
  if v_email <> '' and exists (
    select 1 from public.access_requests r where r.email = v_email and r.status = 'approved'
  ) then
    return '{}'::jsonb;
  end if;

  -- G2. A waiting pass for this address, used up here.
  if v_address <> '' then
    select p.id into v_pass
      from public.google_sign_up_passes p
     where p.address_hash = encode(sha256(convert_to(v_address, 'UTF8')), 'hex')
       and p.used_at is null
       and p.expires_at > now()
     order by p.created_at
     limit 1
     for update skip locked;
    if v_pass is not null then
      update public.google_sign_up_passes set used_at = now() where id = v_pass;
      return '{}'::jsonb;
    end if;
  end if;

  return v_refusal;
end;
$$;

revoke execute on function public.hook_before_user_created(jsonb) from public, anon, authenticated;
grant execute on function public.hook_before_user_created(jsonb) to supabase_auth_admin;

-- ===========================================================================
-- END migration 20261217000000_google_sign_up_hook
-- ===========================================================================


-- ===========================================================================
-- BEGIN migration 20261217100000_billing (what each account pays)
-- The same statements as migrations/20261217100000_billing.sql: plans'
-- list price, subscriptions and payments, both server only, and the
-- operator's reads of what each account paid and the totals.
-- ===========================================================================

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

-- ===========================================================================
-- END migration 20261217100000_billing
-- ===========================================================================


-- ===========================================================================
-- BEGIN migration 20261217200000_plans_ultra (Free, Premium, Ultra and Team)
-- The same statements as migrations/20261217200000_plans_ultra.sql: Ultra
-- with Premium's limits and a $100 month, Premium and Team at $10 a month,
-- and Plus gone, with anything on it moved to Free.
-- ===========================================================================

-- P1. Ultra ----------------------------------------------------------------------------

insert into public.plans (id, name, monthly_limit_micros, lifetime_limit_micros, daily_limit_micros,
                          first_build_limit_micros, storage_limit_bytes, requests_per_minute, price_micros)
select 'ultra', 'Ultra', 100000000, p.lifetime_limit_micros, p.daily_limit_micros,
       p.first_build_limit_micros, p.storage_limit_bytes, p.requests_per_minute, 0
  from public.plans p
 where p.id = 'premium'
on conflict (id) do nothing;


-- P2. Premium and Team at $10 a month ----------------------------------------------------

update public.plans set monthly_limit_micros = 10000000
 where id in ('premium', 'team') and monthly_limit_micros = 100000000;


-- P3. Plus goes ------------------------------------------------------------------------

update public.profiles set plan_id = 'free', updated_at = now() where plan_id = 'plus';
update public.organizations set plan_id = 'free' where plan_id = 'plus';
update public.subscriptions set plan_id = 'free' where plan_id = 'plus';
update public.growth_invites set plan_id = 'free' where plan_id = 'plus';
update public.growth_plan_grants set plan_id = 'free' where plan_id = 'plus';
update public.growth_plan_grants set previous_plan_id = 'free' where previous_plan_id = 'plus';
-- payments.plan_id is set null by its own foreign key.
delete from public.plans where id = 'plus';

notify pgrst, 'reload schema';

-- ===========================================================================
-- END migration 20261217200000_plans_ultra
-- ===========================================================================
