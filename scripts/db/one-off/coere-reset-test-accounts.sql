-- Coere: wipe the test accounts and the figures they made.
--
-- This is a one time script. It is not a migration. Do not put it in
-- supabase/migrations, and do not run it again later.
--
-- WHEN TO RUN IT
--   Once, after the round's SQL file 20261211000000_admin_round.sql has run,
--   in its latest version (the one with section I and growth_invite_holds).
--   Paste the whole file into Supabase, SQL Editor, and press Run.
--   If file 15 has not run yet, the script stops at a table it cannot find
--   and changes nothing.
--
-- READ THIS FIRST: IT ALSO CLEARS DATA FROM PEOPLE WITH NO ACCOUNT
--   Besides the accounts, it deletes ALL of these, every row, whoever made
--   it, including people who never signed up:
--     every install (growth_installs: each browser that installed Coere,
--     with its uninstall and its reason),
--     every growth event (growth_events: invite opens, Get started presses,
--     referral link opens, installs, uninstalls and sign up steps),
--     every app event (app_events: feature use),
--     every activity figure (activity_daily, activity_hourly,
--     activity_measure_daily, active_counts and the per account ones),
--     every sign up row (growth_signups), and every invite hold
--     (growth_invite_holds).
--   So the Growth and Retention pages start from zero: no installs, no
--   funnel, no invite opens in the event history. Each invite keeps its own
--   opens count, first and last open (see INVITES).
--
-- THIS CANNOT BE UNDONE.
--   Take a backup first (Supabase: Database, Backups) if you want one.
--
-- THE GUARD
--   The script first locks auth.users against new rows for its transaction
--   (no sign up can finish until it ends, a few seconds), then lists the
--   accounts in one statement and counts that same list. If there are more
--   than 5, it stops with "More than 5 accounts exist; a real person may
--   have signed up. Nothing was changed." and changes nothing.
--   With 5 or fewer, it deletes exactly the accounts it counted, which is
--   every account there is. So if you run it again after someone has
--   signed up, it deletes them too. Run it once.
--   Everything runs in one transaction: if any step fails, nothing changes.
--   Before it deletes, it prints how many rows each step touches, as
--   notices, and shows the same counts in the result table at the end. It
--   never shows emails or names.
--
-- WHAT IT DELETES
--   Every account, and every row tied to one:
--     auth.users (Supabase then removes their sign in sessions and
--     identities), profiles, devices, device codes, trusted devices, email
--     codes (auth_codes), call_replay, memory backup rows (memory_files),
--     user_settings, user_totals, usage_daily, usage_monthly, spend_holds,
--     ai_batches, growth_plan_grants, growth_credit_ledger,
--     growth_referral_codes, growth_referrals, growth_invite_redemptions,
--     org_members, org_invites, and every organization with no other
--     member, with its org_memory and org_totals.
--   The figures they made, all rows:
--     activity_daily, activity_hourly, activity_daily_user,
--     activity_user_hours, activity_measure_daily, activity_measure_user_day,
--     active_counts (the seen counts), growth_active_days (DAU, WAU, MAU and
--     retention), growth_signups (sign up sources and the funnel),
--     growth_events (funnel, invite open and referral events, from anyone),
--     growth_installs (every install, signed up or not), app_events
--     (feature use), growth_invite_holds (invite uses held by sign ups).
--   In daily_totals, the sign up and feature columns go to 0: new_users,
--     new_orgs, tokens_saved, context_imports, transfers, extractions,
--     cori_chats, action_runs, memories, entities, links, chats,
--     storage_bytes. A day left with nothing in it is deleted.
--   security_events: the account_deleted rows (the Growth and Retention
--     pages subtract them from the users total), and every row of a deleted
--     account or organization. Rows with no account, such as blocked
--     requests, stay.
--   email_log: rows sent to a deleted account (by account or by address)
--     are deleted.
--   device_sign_ups: rows of the deleted accounts, and rows left by
--     accounts deleted earlier, are deleted, so the test browsers can make
--     an account again.
--
-- SPENDING (real money)
--   The site wide cost history is kept: usage_model_daily, ai_hourly,
--   first_build_daily, the requests, tokens and cost_micros columns of
--   daily_totals, and every usage_events row (each call and its cost),
--   with its account and device links set to empty, as a normal account
--   deletion does. The per account cost rows need an account, so they go:
--   usage_daily, usage_monthly, user_totals, org_totals, spend_holds and
--   ai_batches. The Spending page keeps its totals by model and by kind;
--   its top accounts list is empty.
--
-- INVITES
--   Every invite stays, with its code, plan, opens, expiry and revoked
--   state. The test redemptions are deleted, and each invite's uses count
--   goes back to the redemptions left (none), so the link works again and
--   it no longer shows as claimed. Redemptions left by accounts deleted
--   earlier go too.
--
-- WHAT IT KEEPS, UNTOUCHED
--   plans, site_settings (ceilings, the invite only switch, limits),
--   ip_blocks, security_lifts, security_secret, security_upkeep,
--   security_event_kinds, rate_limits and sign_up_attempts (hashed keys
--   that run out on their own), email_templates, email_campaigns,
--   email_suppressions, product_interest and developer_waitlist (the
--   Interested list), contact_requests, access_requests, job_applications,
--   site_visits, site_events and site_section_views (anonymous visit
--   counts, no account in them), growth_upkeep_state, requests_upkeep_state.
--   email_campaign_recipients stay as the campaign's record; the link to a
--   deleted account is set to empty. access_requests point at invites, not
--   accounts, and every invite stays, so they need no change.
--
-- STORAGE (one step by hand)
--   Supabase does not let SQL delete files from Storage. The result table
--   at the end lists the files left behind, by folder, after the counts.
--   Delete them in the dashboard:
--   Storage, bucket "memory":
--     each account folder, named by the account id (memory.coere,
--     index.json and incoming/), and
--     each organization folder org/<organization id>/ (index.json and
--     members/).
--   Leave the bucket "resumes" alone: it holds the job applications'
--   resumes, which are kept.

begin;

do $reset$
declare
  v_accounts integer;
  v_n        bigint;
  s          text[];
  -- Each step: schema, table, which rows. They run in this order, rows tied
  -- to an account first, auth.users last, so no foreign key is left
  -- pointing at a deleted row and the counts printed are exact.
  steps text[][] := array[
    ['public', 'call_replay',               'user_id in (select id from reset_users)'],
    ['public', 'ai_batches',                'user_id in (select id from reset_users)'],
    ['public', 'spend_holds',               'user_id in (select id from reset_users)'],
    ['public', 'device_codes',              'user_id in (select id from reset_users)'],
    ['public', 'memory_files',              'user_id in (select id from reset_users)'],
    ['public', 'user_settings',             'user_id in (select id from reset_users)'],
    ['public', 'user_totals',               'user_id in (select id from reset_users)'],
    ['public', 'usage_daily',               'user_id in (select id from reset_users)'],
    ['public', 'usage_monthly',             'user_id in (select id from reset_users)'],
    ['public', 'activity_daily_user',       'user_id in (select id from reset_users)'],
    ['public', 'activity_user_hours',       'user_id in (select id from reset_users)'],
    ['public', 'activity_measure_user_day', 'user_id in (select id from reset_users)'],
    ['public', 'growth_active_days',        'user_id in (select id from reset_users)'],
    ['public', 'growth_credit_ledger',      'user_id in (select id from reset_users)'],
    ['public', 'growth_referral_codes',     'user_id in (select id from reset_users)'],
    ['public', 'growth_invite_redemptions', 'user_id is null or user_id in (select id from reset_users)'],
    ['public', 'growth_plan_grants',        'user_id in (select id from reset_users)'],
    ['public', 'growth_referrals',          '(referrer_user_id is null and referred_user_id is null) or referrer_user_id in (select id from reset_users) or referred_user_id in (select id from reset_users)'],
    ['public', 'growth_invite_holds',       'true'],
    ['public', 'growth_signups',            'true'],
    ['public', 'growth_events',             'true'],
    ['public', 'growth_installs',           'true'],
    ['public', 'app_events',                'true'],
    ['public', 'activity_daily',            'true'],
    ['public', 'activity_hourly',           'true'],
    ['public', 'activity_measure_daily',    'true'],
    ['public', 'active_counts',             'true'],
    ['public', 'org_invites',               'user_id in (select id from reset_users) or invited_by in (select id from reset_users) or org_id in (select id from reset_orgs)'],
    ['public', 'org_members',               'user_id in (select id from reset_users) or org_id in (select id from reset_orgs)'],
    ['public', 'org_memory',                'org_id in (select id from reset_orgs)'],
    ['public', 'org_totals',                'org_id in (select id from reset_orgs)'],
    ['public', 'security_events',           'kind = ''account_deleted'' or user_id in (select id from reset_users) or org_id in (select id from reset_orgs)'],
    ['public', 'organizations',             'id in (select id from reset_orgs)'],
    ['public', 'trusted_devices',           'user_id in (select id from reset_users)'],
    ['public', 'auth_codes',                'user_id in (select id from reset_users)'],
    ['public', 'device_sign_ups',           'user_id is null or user_id in (select id from reset_users)'],
    ['public', 'email_log',                 'user_id in (select id from reset_users) or lower(to_address) in (select email from reset_users where email is not null)'],
    ['public', 'devices',                   'user_id in (select id from reset_users)'],
    ['public', 'profiles',                  'id in (select id from reset_users)'],
    ['auth',   'users',                     'id in (select id from reset_users)']
  ];
begin
  -- 1. The guard. auth.users is locked against new rows until the end, and
  -- the accounts to delete are listed in one statement and counted from
  -- that list, so what is counted is exactly what is deleted.
  lock table auth.users in share row exclusive mode;
  create temp table reset_users on commit drop as
    select u.id, lower(u.email) as email from auth.users u;
  select count(*) into v_accounts from reset_users;
  if v_accounts > 5 then
    raise exception 'More than 5 accounts exist; a real person may have signed up. Nothing was changed.';
  end if;
  raise notice 'Accounts found: %. All of them will be deleted.', v_accounts;

  -- The organizations with no member outside those accounts. These tables
  -- go away at the end of the transaction.
  create temp table reset_report (pos serial, what text, name text, n bigint) on commit drop;
  create temp table reset_orgs on commit drop as
    select o.id from public.organizations o
     where not exists (select 1 from public.org_members m
                        where m.org_id = o.id and m.user_id not in (select id from reset_users));

  -- 2. What it is about to change, per table.
  foreach s slice 1 in array steps loop
    execute format('select count(*) from %I.%I where %s', s[1], s[2], s[3]) into v_n;
    raise notice 'Delete from %.%: % rows', s[1], s[2], v_n;
    insert into reset_report (what, name, n) values ('rows deleted', s[1] || '.' || s[2], v_n);
  end loop;
  select count(*) into v_n from public.usage_events where user_id in (select id from reset_users);
  raise notice 'Keep public.usage_events, account link set to empty: % rows', v_n;
  insert into reset_report (what, name, n) values ('rows kept, account link emptied', 'public.usage_events', v_n);
  select count(*) into v_n from public.email_campaign_recipients where user_id in (select id from reset_users);
  raise notice 'Keep public.email_campaign_recipients, account link set to empty: % rows', v_n;
  insert into reset_report (what, name, n) values ('rows kept, account link emptied', 'public.email_campaign_recipients', v_n);
  select count(*) into v_n from public.daily_totals
   where new_users <> 0 or new_orgs <> 0 or tokens_saved <> 0 or context_imports <> 0 or transfers <> 0 or extractions <> 0
      or cori_chats <> 0 or action_runs <> 0 or memories <> 0 or entities <> 0 or links <> 0 or chats <> 0 or storage_bytes <> 0;
  raise notice 'Set sign up and feature columns of public.daily_totals to 0: % days', v_n;
  insert into reset_report (what, name, n) values ('days with sign ups and feature counts set to 0', 'public.daily_totals', v_n);

  -- 3. Spending: keep each call and its cost, without the account.
  update public.usage_events set user_id = null, device_id = null where user_id in (select id from reset_users);

  -- Campaign records stay; the link to the account goes.
  update public.email_campaign_recipients set user_id = null where user_id in (select id from reset_users);

  -- 4. Every row tied to an account, and the figures, in the order above.
  foreach s slice 1 in array steps loop
    execute format('delete from %I.%I where %s', s[1], s[2], s[3]);
  end loop;

  -- 5. Invites: give the uses back. Each invite counts only the
  -- redemptions left, which is none. Revoked and expired stay as they are.
  update public.growth_invites i
     set uses = x.n, updated_at = now()
    from (select g.id, (select count(*)::integer from public.growth_invite_redemptions r where r.invite_id = g.id) as n
            from public.growth_invites g) x
   where x.id = i.id and i.uses <> x.n;
  get diagnostics v_n = row_count;
  raise notice 'Invites given their uses back: %', v_n;
  insert into reset_report (what, name, n) values ('invites given their uses back', 'public.growth_invites', v_n);

  -- 6. daily_totals: sign ups and feature counts to 0, cost history kept.
  update public.daily_totals
     set new_users = 0, new_orgs = 0, tokens_saved = 0, context_imports = 0, transfers = 0, extractions = 0,
         cori_chats = 0, action_runs = 0, memories = 0, entities = 0, links = 0, chats = 0, storage_bytes = 0,
         updated_at = now()
   where new_users <> 0 or new_orgs <> 0 or tokens_saved <> 0 or context_imports <> 0 or transfers <> 0 or extractions <> 0
      or cori_chats <> 0 or action_runs <> 0 or memories <> 0 or entities <> 0 or links <> 0 or chats <> 0 or storage_bytes <> 0;
  delete from public.daily_totals
   where requests = 0 and input_tokens = 0 and output_tokens = 0 and cache_read_tokens = 0 and cache_write_tokens = 0
     and cost_micros = 0 and new_users = 0 and new_orgs = 0 and tokens_saved = 0 and context_imports = 0 and transfers = 0
     and extractions = 0 and cori_chats = 0 and action_runs = 0 and memories = 0 and entities = 0 and links = 0
     and chats = 0 and storage_bytes = 0;
  get diagnostics v_n = row_count;
  raise notice 'Empty days deleted from public.daily_totals: %', v_n;
  insert into reset_report (what, name, n) values ('empty days deleted', 'public.daily_totals', v_n);

  raise notice 'Done. Now delete the files listed below in Storage, bucket memory.';
end;
$reset$;

-- 7. The report: what changed, per table, then the Storage files that no
-- account or organization owns any more. Delete those by hand in the
-- dashboard (Storage, bucket memory). No "file to delete" lines means there
-- is nothing to delete in Storage. The same counts are in the notices.
select what, name, n
  from (
    select 1 as part, r.pos as pos, r.what, r.name, r.n from reset_report r
    union all
    select 2, row_number() over (order by f.folder), 'files to delete in Storage, bucket ' || f.bucket, f.folder, f.files
      from (select o.bucket_id as bucket,
                   case when split_part(o.name, '/', 1) = 'org' then 'org/' || split_part(o.name, '/', 2) || '/'
                        else split_part(o.name, '/', 1) || '/' end as folder,
                   count(*) as files
              from storage.objects o
             where o.bucket_id = 'memory'
               and case when split_part(o.name, '/', 1) = 'org'
                        then split_part(o.name, '/', 2) not in (select g.id::text from public.organizations g)
                        else split_part(o.name, '/', 1) not in (select p.id::text from public.profiles p) end
             group by 1, 2) f
  ) x
 order by part, pos;

commit;
