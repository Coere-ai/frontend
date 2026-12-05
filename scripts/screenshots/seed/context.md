# scripts/screenshots/seed

Fills the fake Supabase with the made up world the pictures show: people, organizations, usage, email, security, growth and site analytics.

| Name | What it does |
|---|---|
| `accounts.mjs` | Seeds people, organizations, devices and security events. |
| `activity.mjs` | Seeds each person's daily activity and the rollups the admin Statistics and Users pages draw. |
| `builds.mjs` | Seeds three weeks of thin v4 memory builds, steps and event classes for the Dev page's Builds tab. |
| `email.mjs` | Seeds a month of the email log for the admin Email page. |
| `growth.mjs` | Seeds the Growth and Retention world: invites, referrals, installs, removals and builds. |
| `index.mjs` | Runs every seed and returns the ids the shots need. |
| `insert.mjs` | Bulk inserts rows in chunks PGlite takes easily. |
| `org-graph.mjs` | Writes each coworker's part of the organization graph to Storage. |
| `people.mjs` | The made up people and organizations, from a seeded random source so each run is the same. |
| `security.mjs` | Seeds the Security console with a month of the security log, its blocks and a few of thin v4's cloud events. |
| `site.mjs` | Seeds the public site's side: the waitlist, interest sign ups and a month of site analytics. |
| `usage.mjs` | Seeds two months of AI use by model and the running totals the admin panel reads. |
