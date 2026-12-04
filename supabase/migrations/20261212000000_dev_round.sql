-- Coere: the dev round. One file for every part of this round that needs
-- the database, each in its own marked section below.
--
-- Runs after 20261211000000_admin_round.sql (file 15 of the set), so it is
-- file 16. Paste into the Supabase SQL editor and run. Safe to run again:
-- add column if not exists, and inserts that keep what is there. It changes
-- no existing row and replaces no existing function.
-- The site works before this runs: every caller treats a missing column
-- (42703) as "not yet" and says so.
--
-- Sections:
--
--   E. The error reporter and the admin Dev page (docs/admin.md).
--
--   V. Developer accounts (docs/admin.md, Users; docs/accounts.md 8.3):
--      V1. profiles.developer: whether the extension shows this account
--          its developer views (AI cost, the speed benchmark, token and
--          time figures, Restart onboarding). Off for every account. Only
--          the server writes it, from the admin panel; a person can neither
--          read nor change it with their own session.
--      V2. The security kind the admin's change writes.
--
-- Any function in this file runs for service_role only.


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
