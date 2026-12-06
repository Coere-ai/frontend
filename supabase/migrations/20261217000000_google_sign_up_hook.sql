-- Coere: the Before User Created hook for Google sign ups (docs/accounts.md 3.1.6).
--
-- Google sign in needs Supabase's "Allow new users to sign up" on. With it
-- on, someone could call Supabase's Google sign in directly, around the
-- site, and keep an auth user the site never let in. This hook runs inside
-- Supabase Auth before any user is made, and refuses a Google user unless:
--
--   G1. the email has an approved access request (its invite comes with it), or
--   G2. a site issued sign up pass is waiting: the site writes one, server
--       side, right before it sends the person to Google, and only once its
--       own gate passed (an installed Coere or a live invite). The site does
--       not know the Google email yet, so the pass is for the address the
--       request came from, as sha256 hex, lives 10 minutes and is used once.
--
-- Email sign ups pass: the site gates those on the server before it makes
-- them. Any other provider is refused.
--
-- Runs after 20261216000000_device_accounts.sql (file 20), so it is file 21.
-- Paste into the Supabase SQL editor and run. Safe to run again: create if
-- not exists and create or replace. Nothing changes until the owner turns
-- the hook on in Supabase Dashboard > Authentication > Hooks > Before User
-- Created, with the Postgres function public.hook_before_user_created.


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
