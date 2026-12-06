# supabase

The coere.ai database: the migrations that build it in order, and the full schema in one file to read.

| Name | What it does |
|---|---|
| `migrations/` | The SQL migrations, run in order by timestamp, from the first full schema to each later round (spend, security, email, growth, admin, dev, thin v4's cloud tables, Reset everything, Google profile pictures, accounts per browser, the Google sign up hook, billing, the Free, Premium, Ultra and Team plans, and server errors on the Dev page). It holds no context.md, since the Supabase CLI reads every file there as a migration. |
| `schema.sql` | The whole schema in one file to read or paste into the SQL editor, brought up to date with each new migration. |
