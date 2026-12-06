# scripts/db

The database checks. They run every migration in supabase/migrations on PGlite (Postgres in WebAssembly) and prove each function and policy does what docs/accounts.md asks.

| Name | What it does |
|---|---|
| `check-migration.mjs` | `npm run db:check`: runs the migrations twice on a blank database, then every check below. |
| `check-reset-test-accounts.mjs` | Proves the one time test account reset script on PGlite. Not part of db:check. |
| `harness.mjs` | The shared test harness: a database with the Supabase stand ins, acting as a role or person, and assertions that count failures. |
| `one-off/` | Database scripts run once by hand in the Supabase SQL Editor, never as migrations. |
| `perf-activity.mjs` | Times the activity and admin people readers on a real Postgres at launch size. |
| `supabase-stubs.mjs` | Minimal stand ins for what a Supabase project provides: the API roles (and supabase_auth_admin, which calls auth hooks), auth.users and Storage tables. |
| `checks-*.mjs` | One file of checks per migration or feature (accounts, spend, limits, security, growth, admin readers and more), run by check-migration.mjs. |
