-- Coere: profile pictures from Continue with Google (docs/accounts.md 3.1.6).
--
-- Runs after 20261214000000_full_reset.sql, so it is file 19. Paste into the
-- Supabase SQL editor and run. Safe to run again: add column if not exists,
-- a constraint added only when missing, and a grant. It changes no row.
-- The site works before this runs: every reader and writer of avatar_url
-- treats the missing column (42703) as no picture, and the initials show.
--
-- Sections:
--
--   G1. profiles.avatar_url, the address of the picture Google gave.

-- ===========================================================================
-- G1. profiles.avatar_url
-- ===========================================================================

-- Written only by the server, with the secret key, at a Google sign in.
-- Only Google's picture host, so a page never loads an image from anywhere
-- else for a person. A signed in person may read their own, and may not
-- write it: there is no update grant on it.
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
