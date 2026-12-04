# One time database scripts

Scripts here run once, by hand, in the Supabase SQL Editor. They are not migrations: never copy them into `supabase/migrations`, where a rerun or the combined file would run them again.

- `coere-reset-test-accounts.sql`: deletes the 5 test accounts and every figure they made, so Users, Growth and Retention start from zero. Run it once, after `20261211000000_admin_round.sql`. It also clears every install, growth event (invite opens among them), app event and activity figure, including those of people who never signed up. It refuses when more than 5 accounts exist, counting the same locked list it deletes. Its header says what it deletes and keeps, and the Storage files to delete by hand. Proved on PGlite by `node scripts/db/check-reset-test-accounts.mjs`.
