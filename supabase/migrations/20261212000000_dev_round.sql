-- Coere: the dev round. One file for every part of this round that needs
-- the database, each in its own marked section below.
--
-- Runs after 20261211000000_admin_round.sql (file 15 of the set), so it is
-- file 16. Paste into the Supabase SQL editor and run. Safe to run again:
-- create if not exists, create or replace, add column if not exists, and
-- inserts that keep what is there. Each section stands on its own, so they
-- may run in any order.
-- The site works before this runs: every caller treats a missing table,
-- column or function (42P01, 42703, PGRST202, PGRST204, PGRST205, 42883)
-- as "not yet" and says so.
--
-- Sections:
--
--   E. The error reporter and the admin Dev page.
--
--   V. The developer flag on an account, which GET /api/v1/account answers.
--
--   M. Reset memory (docs/admin.md, Users; docs/accounts.md 8.3, 8.6 and
--      8.12): the admin's reset of one account's memory, so its first
--      build can start over.
--      M1. profiles.memory_reset_at and profiles.memory_reset_applied_at.
--      M2. The security kind admin_reset_memory.
--      M3. reset_account_memory(): deletes the server's memory rows of one
--          account and its keyed call answers, gives it the free first
--          build again and stamps the reset, in one transaction.
--      M4. memory_reset_applied(): the extension says it applied a reset.
--
-- Every function runs for service_role only.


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
