-- Coere: Reset everything, the admin's full reset of one account
-- (docs/admin.md 5.3; docs/accounts.md 6.12, 8.3 and 8.12). It does what
-- Reset memory does and also deletes the account's saved chats on the
-- server, so the person starts over like a fresh install: onboarding,
-- saving chats and building memory again.
--
-- Runs after 20261213000000_thin_v4.sql (file 17), so it is file 18. It
-- needs file 16 (the dev round) and works whether or not file 17 has run:
-- the function looks each thin v4 table up when it runs and skips one that
-- is not there, so a database that runs file 17 later is covered too.
-- Paste into the Supabase SQL editor and run. Safe to run again: add
-- column if not exists, create or replace, and an insert that keeps what is
-- there. It changes no existing row and replaces no existing function.
-- The site works before this runs: every caller treats a missing function
-- (PGRST202, 42883) or column (42703) as "not yet" and says so.
--
-- Sections:
--
--   F1. profiles.full_reset_at and profiles.full_reset_applied_at.
--   F2. The security kind admin_reset_everything.
--   F3. reset_account_everything(): in one transaction, what
--       reset_account_memory does (the memory row, the keyed call answers,
--       the free first build, the totals), then every thin v4 row of the
--       account that holds chats, memory or builds, then the stamp.
--   F4. full_reset_applied(): the extension says it applied a full reset.
--
-- Every function runs for service_role only.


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
