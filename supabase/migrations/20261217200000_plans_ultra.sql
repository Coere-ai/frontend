-- Coere: the plans are Free, Premium, Ultra and Team (docs/accounts.md 10).
--
-- The owner's decision of December 2026. Prices stay $0: there is no
-- billing yet.
--
--   P1. Ultra: a new plan with Premium's limits, columns and price ($0)
--       and a $100 month.
--   P2. Premium's month goes from $100 to $10, and Team's from $100 to $10
--       (each Team member's own account). Free stays $5. Only the old seed
--       value changes, so an operator's later edit survives a rerun.
--   P3. Plus goes. Any account, organization, subscription, invite or
--       grant on it moves to Free, then the row is deleted. The live
--       database had no account on Plus.
--
-- Runs after 20261217100000_billing.sql (file 22), so it is file 23.
-- Paste into the Supabase SQL editor and run. Safe to run again: the insert
-- does nothing when Ultra is there, the updates only touch the old values,
-- and the moves and the delete find nothing the second time.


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
