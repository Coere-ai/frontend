# scripts/db/one-off

Database scripts that run once, by hand, in the Supabase SQL Editor. They are not migrations and must never move to supabase/migrations.

| Name | What it does |
|---|---|
| `README.md` | What each one time script does and when to run it. |
| `coere-reset-test-accounts.sql` | Deletes the test accounts and every figure they made, and refuses when real accounts may exist. |
