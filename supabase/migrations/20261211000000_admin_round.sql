-- Coere: the admin round. One file for every part of this round that needs
-- the database, each in its own marked section below.
--
-- Runs after 20261210000000_growth.sql (file 14 of the set), so it is file
-- 15. Paste into the Supabase SQL editor and run. Safe to run again: create
-- if not exists, create or replace, drop before add, and inserts that keep
-- what is there. It changes no existing row and replaces no existing
-- function. It adds tables, columns, functions and the private bucket
-- `resumes`, and widens two checks on email_log (more kinds, and the
-- statuses opened and clicked).
-- The site works before this runs: every caller treats a missing table or
-- function (42P01, PGRST202, PGRST205, 42883) as "not yet" and says so.
--
-- Sections:
--
--   A. Email campaigns (docs/admin.md, Emails; docs/launch.md 3):
--      A1. email_log learns campaigns, opens and clicks: the kind
--          'campaign', the statuses 'opened' and 'clicked', a time for each
--          event, open and click counts, the subject and the campaign.
--      A2. email_templates: the admin's HTML templates.
--      A3. email_campaigns and email_campaign_recipients: one send of a
--          template to an audience, one row per address, sent a batch at
--          a time and resumable (queued, sending, sent, failed).
--      A4. email_suppressions: addresses that never get campaign mail
--          again (unsubscribed, a hard bounce, a spam report).
--      A5. The functions: the order of statuses with opens and clicks,
--          claim the next batch, mark it sent or give it back, record a
--          Resend event, unsubscribe, the campaign totals, and the upkeep.
--      A6. The security kinds the campaign steps write.
--
--   R. Requests: contact, access and hiring (docs/admin.md, Requests;
--      docs/security.md 13):
--      R1. contact_requests: the Contact form, with its status.
--      R2. access_requests: Request access, who decided and the invite an
--          approval made.
--      R3. job_applications: the careers form, with the team's notes.
--      R4. The private bucket `resumes`.
--      R5. Add an access request once per address, the tabs' counts, and
--          the upkeep (12 months for each, then the resume files no row
--          points to, for the server to remove).
--
--   I. Invite only: the seat a sign up holds while its account is made
--      (docs/accounts.md 3.1.5; docs/security.md 13):
--      I1. growth_invite_holds: one use of an invite, taken before the
--          account is made.
--      I2. Take a use, give it back, and turn it into the redemption once
--          the account is made, so it is counted once.
--
--   D. Database browser (docs/admin.md 13; docs/security.md 16): the three
--      security kinds a row write from the Database page's table browser
--      logs. No function and no table: the schema comes from PostgREST.
--
-- Every new table has Row Level Security on and no policy: only the
-- server's secret key reads or writes them. Every function runs for
-- service_role only.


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
