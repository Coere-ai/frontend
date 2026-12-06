-- Coere: the Dev page records server errors too (docs/admin.md, Dev).
--
-- dev_error_events.source takes 'server' beside 'site' and 'extension': a
-- fault the site's server saw itself (a route that threw, the cloud front
-- door answering 503, a failed build step), with the route as its page.
-- The server writes these rows through dev_error_record as it writes the
-- browsers' batches; nothing else changes.
--
-- Runs after 20261217200000_plans_ultra.sql (file 23), so it is file 24.
-- Paste into the Supabase SQL editor and run. Safe to run again: the check
-- is dropped before it is added.

alter table public.dev_error_events drop constraint if exists dev_error_events_source_known;
alter table public.dev_error_events
  add constraint dev_error_events_source_known check (source in ('site', 'extension', 'server'));
