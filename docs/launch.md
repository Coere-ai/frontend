# Setting up Coere v4 and coere.ai

Everything the owner does by hand to make coere.ai and the v4 extension work,
in order, from empty accounts to the first real run. The code is built and on
`main` in both repositories: this site, and the v4 extension in coere-v2. None
of it has run against the real Supabase project, Vercel deployment or
Anthropic account yet, so section 9 is the first real test.

Budget about an hour for sections 1 to 8, plus Google's review of the store
listing (a few days).

Keep a private note (a password manager is best) open while you work. You
will copy about eight values into Vercel in section 7. Never paste a key into
a chat, a commit, an issue or a screenshot.

## 0. Accounts you need

| Service | What it is for | Cost |
| --- | --- | --- |
| Anthropic | the Claude API that builds memory | pay as you go, prepaid credits |
| Supabase | the database, sign in and memory backups | free plan is enough to start |
| Vercel | hosts www.coere.ai | Hobby works; Pro raises limits |
| Chrome Web Store developer account | publishes the extension | one time $5 |
| Your domain registrar | DNS for coere.ai | already yours |

## 1. Anthropic API key (`ANTHROPIC_API_KEY`)

1. Go to console.anthropic.com (Anthropic may send you on to its new Claude
   developer platform address) and sign in or make an account.
2. Billing: open **Settings**, then **Billing**. Add a card and buy credits;
   $25 to $50 is plenty to test. Turn on auto reload before launch, so the
   site never runs dry.
3. Spend limit: open **Settings**, then **Limits**, and set a monthly spend
   limit you are comfortable with. It is the safety net above the per account
   limits in the admin panel.
4. Make the key: open **API Keys**, press **Create Key**, name it
   `coere-ai-production`, keep the default workspace, and copy the value
   (`sk-ant-...`). It is shown once.
5. Rate limits: new accounts start on a low tier. Check **Settings**, then
   **Limits**. The tier rises as you spend; ask Anthropic for a higher tier
   before a big launch.

The extension uses `claude-sonnet-5-5` for memory building, `claude-haiku-5-5`
for short tasks, and allows `claude-opus-5-5`. No other setting is needed on
Anthropic's side.

## 2. Jev key (`JEV_API_KEY`): optional, skip it for launch

Jev is TypeSafe's classifier (`api.typesafe.ai`). Leave `JEV_API_KEY` unset.
The site then answers the extension's Jev calls with "not available", and the
extension sorts with Claude Haiku instead, so everything works. If TypeSafe
gives you a key later, add it in section 7 and redeploy. If you never use
Jev, remove TypeSafe from `/privacy`.

## 3. Email: Resend

coere.ai sends its own 6 digit codes by email: to make an account, to sign
in on a new device, to set a new password and to add an email to an older
account. It sends them through Resend. Supabase sends no mail and needs no
sender. Until Resend is set up, sign up says email is not set up, password
reset says to write to the contact address, and sign in works with the
password alone. Nothing else breaks.

Set it up:

1. Make an account at resend.com.
2. **Domains**, then **Add Domain**: `coere.ai` (or a subdomain such as
   `mail.coere.ai`). Add the DNS records Resend shows (SPF, DKIM and the MX
   for bounces) at your DNS host, then press **Verify** and wait until it
   says Verified.
3. **API Keys**, then **Create API Key**. A full access key also lets the
   admin Email page show the domain's status; a sending only key works too,
   and the page then says it cannot show it. Copy the key once: it is
   `RESEND_API_KEY` (section 7.2).
4. Pick the sender: `EMAIL_FROM`, such as `Coere <no-reply@coere.ai>`, on
   the domain you verified.
5. For deliveries, opens, clicks, bounces and spam reports on the admin
   Email page: **Webhooks**, then **Add Webhook**, the endpoint
   `https://www.coere.ai/api/email/resend`, the events `email.sent`,
   `email.delivered`, `email.delivery_delayed`, `email.opened`,
   `email.clicked`, `email.bounced`, `email.complained` and `email.failed`.
   Copy its signing secret (it starts with `whsec_`): it is
   `RESEND_WEBHOOK_SECRET`. Without it the route answers 404. If the webhook
   already exists, edit it and tick `email.opened` and `email.clicked`.
   Campaigns also need it: a hard bounce or a spam report is what stops
   campaign mail to an address.
6. For opens and clicks: **Domains**, the sending domain, then turn on
   **Open tracking** and **Click tracking** (under Configuration, or the
   domain's tracking settings). Resend then adds a small image to each
   email and passes each link through its own address first. Opens are
   approximate: Apple Mail opens every image for privacy, which counts as
   an open, and apps that block images count none. Clicks are firmer.
7. On `/admin/email`, **Setup**, **Postal address**: type Coere's postal
   address on one line and Save. Every campaign email ends with it, as the
   US CAN-SPAM Act and similar laws ask; Send warns while it is empty.
   `SECURITY_SALT` (section 5) must be set too: it signs each email's
   unsubscribe link.
8. After the deploy, open `/admin/email`, **Setup**, type your own address
   under **Send a check email** and press Send. It should arrive within a minute,
   and with the webhook set its row turns Delivered.

Accounts made before email codes hold a placeholder address,
`<username>@users.coere.ai`, which receives no mail; a null MX record
(section 4.4 step 7) makes sure nothing would accept any. At their next sign
in they add their own email and confirm it with a code. Until then a person
on a placeholder who forgets their password writes to the contact email,
and you set a new one on `/admin/users`, the account, **Set a new
password**. If they asked because someone else got into the account, also
press **Revoke every device**: the new password signs the account out on
coere.ai, but its Coere browsers stay connected until revoked.

An account made before usernames has no username and no password, so it
cannot sign in or be deleted by its owner. If `/admin/users` shows one with
no username, give it one with **Set the username** and a password with
**Set a new password**, and tell the person.

What the email steps refuse, so a support message makes sense:

- One browser has up to 3 live accounts (deleting one frees its place),
  and one network makes 3 accounts a day. A person who needs another writes
  in with the reference the page shows; press **Lift** on their refused
  sign up in `/admin/security` (or lift the device or address under
  **Lifts**, or `unblock device <id>` in the terminal).
  Clearing cookies or changing networks gets around both rules: they raise
  the cost of many accounts, they cannot make it impossible.
- A code lasts 10 minutes and allows 5 tries; a new one can be sent once a
  minute, 5 an hour and 15 a day to one address.

## 4. Supabase

### 4.1 Make the project

1. Sign in at supabase.com and press **New project**.
2. Name it `coere`, set a strong database password (save it), and pick the
   region nearest your users (for example East US).
3. Wait about two minutes for it to finish.

### 4.2 Run the migrations, in order

The database is fifteen files in `supabase/migrations`. Run them in this
order, oldest first:

| # | File | What it adds |
| --- | --- | --- |
| 1 | `20261103000000_coere.sql` | The whole first database: site analytics, accounts, devices, usage and limits, the memory backup, settings sync, organizations, running totals, the waitlist and interest lists, the launch countdown settings, the private `memory` bucket with its policies, and every function the server calls then |
| 2 | `20261124000000_build_lane_holds.sql` | Spend holds that keep each call's expected cost beside its worst case, so a memory build can run more calls at once |
| 3 | `20261125000000_proxy_settle.sql` | One settle call per answer, one call to store a new batch, a site wide daily first build budget, the batch pending answer, a lasting sign up limit and a daily bound on feature counts per account |
| 4 | `20261126000000_call_replay.sql` | The `call_replay` table and its three functions, which keep a keyed call's sealed answer 24 hours so a build cut off is never charged twice |
| 5 | `20261126100000_activity.sql` | The usage statistics choice on `profiles`, the AI, hour and tokens sent on each feature count, and the hourly and daily rollups behind the admin Statistics page |
| 6 | `20261126300000_admin_people.sql` | The admin Users list a page at a time with search and sorts, the Statistics page's current counts, the storage totals, and a faster peak times reader |
| 7 | `20261201000000_share_usage_readers.sql` | Makes the admin per person readers read 0 for anyone who turned usage statistics off |
| 8 | `20261202000000_admin_peak_last_hour.sql` | Makes the faster peak times count the last part hour of a range again, in a time zone whose offset is not whole hours |
| 9 | `20261203000000_security_core.sql` | The shared rate limiter every limit uses, the address, route and reason on security records (the address kept 30 days), blocked addresses with automatic blocks, lifts, and the readers behind the Security console (`docs/security.md`) |
| 10 | `20261203100000_email_auth.sql` | Email codes kept as a keyed hash, one account per device, trusted devices, the email log behind the admin Email page, and the security kinds these steps write. Runs after file 9 |
| 11 | `20261203200000_spend_cap.sql` | The $10 a month ceiling every account has, and the hard rule that holds every AI call to it and to the plan's monthly limit before the call goes out (`docs/accounts.md` 8.10). Runs after file 10 |
| 12 | `20261203300000_admin_readers.sql` | The admin Spending page's split of AI cost by kind of call (messages, batch results, token counts, Jev), which gives the batch share |
| 13 | `20261204000000_audit_fixes.sql` | The security audit's database fixes: the site's first build budget counts the calls in flight under one lock, counts a batch only in its first day and each account's batches at most its own allowance, and the Security console's counts are added up in the database (`docs/security.md` 11). Runs after file 12 |
| 14 | `20261210000000_growth.sql` | Coere Premium, personal invites and the free plans they give, referrals with their checks and the credit ledger, installs and removals, sign up sources, growth events, active days with DAU, WAU and MAU read from them, timings from the extension, a per account ceiling an invite may raise, the readers behind Growth, Retention and Custom, and an hourly upkeep (`docs/accounts.md` 17). Runs after file 13 |
| 15 | `20261211000000_admin_round.sql` | The admin round, one marked section per part. Section A, email campaigns: the email log learns campaigns, opens and clicks; HTML templates; campaigns sent a batch at a time with one row per address, resumable; the addresses that never get campaign mail again (unsubscribed, hard bounced, marked as spam); and their functions (`docs/admin.md`, Emails). Runs after file 14 |

For each file, in order:

1. Open **SQL Editor** in the left menu, then **New query**.
2. Open the file from this repository, copy all of it, and paste it in.
3. Press **Run**. It should end with "Success. No rows returned".

Every file is safe to run again: a second run changes nothing. The site
keeps working before each one runs, so you can run them before or after a
deploy. Until file 5, 6 or 9 runs, the admin pages say which migration they
need and show the older numbers. If you already ran the first ones, start at
the first file you have not run and go on from there.

Once file 14 has run, never run files 1 to 13 again, alone or as the
combined file of the thirteen (`coere-all-migrations.sql`). File 11 makes
`spend_cap_refusal` and file 14 changes it to read each account's own
ceiling, so running file 11 again puts the site wide $10 back for everyone
and an invite's raised ceiling stops working, with no error. If it
happened, run file 14 again: that puts the account's ceiling back. To
check the live database, run this in the SQL Editor; it must answer true:

```sql
select pg_get_functiondef('public.spend_cap_refusal(uuid, bigint)'::regprocedure) like '%account_ceiling_micros%';
```

`npm run db:check` checks the same on its own database, warns when it does
not hold, and shows that running files 1 to 13 again undoes it.

Check it after file 1:

- **Table Editor** lists tables such as `profiles`, `devices`,
  `usage_events`, `organizations`, `plans`, `user_totals`,
  `developer_waitlist` and `site_visits`.
- `plans` has three rows: free, plus and team.
- **Storage** shows a private bucket named `memory`.

After file 14, `plans` has four rows (free, plus, premium and team),
**Table Editor** lists the `growth_` tables, `activity_measure_daily` and
`activity_measure_user_day`, and `/admin/custom` shows **New invite**
instead of saying migration 14 is needed. With pg_cron on, file 14
schedules its own upkeep; without it the site runs it at most once an hour.

After file 4, **Table Editor** also lists `call_replay`. After file 9 it
also lists `rate_limits`, `ip_blocks`, `security_lifts` and
`security_event_kinds`, and `/admin/security` shows the block form. After
file 10 it also lists `auth_codes`, `device_sign_ups`, `trusted_devices` and
`email_log`, and `/admin/email` shows the email log.

Optional, after file 9: turn on **pg_cron** (Database, Extensions, search
for pg_cron, enable it), then run file 9 again. It then drops security
record addresses older than 30 days every hour on its own. Run file 10
again too, and it deletes old codes, unused trusted devices and email log
rows past 90 days every hour. Without it the
site does the same at most once an hour whenever it gets traffic, so this
only matters for a site nobody visits for weeks.

If a file fails, copy the error message (not the SQL) and send it to the
developer with the file's name. `npm run db:check` runs every file in order,
twice, on PGlite and checks what they build, so a failure on Supabase would
be a Supabase difference.

### 4.3 Copy the three values

Open **Project Settings**, then **API Keys** (older projects: **API**).

| Copy | Save as | Where |
| --- | --- | --- |
| Project URL, like `https://abcdxyz.supabase.co` | `SUPABASE_URL` | Project Settings, then Data API (or the top of the API page) |
| Publishable key, `sb_publishable_...` | `SUPABASE_PUBLISHABLE_KEY` | API Keys. Older projects call it the **anon** key; that works too |
| Secret key, `sb_secret_...` | `SUPABASE_SECRET_KEY` | API Keys, **Secret keys**, **Create new secret key** if none. Older projects call it **service_role**; that works too |

The secret key can read and change everything. Only Vercel may hold it.

### 4.4 Sign in settings

Everything here is under **Authentication** in the left menu.

1. **Sign In / Providers**, then **User Signups**: turn **Allow new users
   to sign up** off. The server makes every account with the secret key
   (`auth.admin.createUser`), which this switch does not stop. Off, nobody
   holding the project URL and the publishable key can make an account
   straight through Supabase, around the site's username rules and limits.
   Save.
2. **Sign In / Providers**, then **Email**:
   - **Enable Email provider**: on. Supabase keeps each account's email,
     and the password sign in runs through this provider.
   - **Confirm email**: on. The site works either way, since the server
     confirms each account when it makes it, so Supabase never sends a
     confirmation, and with step 1 off no other way in makes an account. On
     matters for one thing: a signed in person could otherwise change their
     own address straight through Supabase, with no code. On, that change
     waits for a link Supabase would send, which nobody outside the project
     team receives.
   - **Secure password change**: off. On, Supabase would email a code before
     a password change on `/account` through its own sender. If it is
     left on, the page says to sign in again instead.
   - **Minimum password length**: `10`.
   - Save.
3. **Sign In / Providers**: leave every other provider off (no GitHub,
   phone, magic link or anonymous sign in). Google stays off until you
   follow section 15.
4. **URL Configuration**:
   - **Site URL**: `https://www.coere.ai`
   - **Redirect URLs**: none are needed, since no email carries a link;
     every email carries a code.
5. **Sessions**: leave **Time-box user sessions** and **Inactivity timeout**
   off (the default), so people stay signed in until they sign out.
6. **Rate Limits**: every sign in reaches Supabase from the site's servers,
   not from the person's address, so raise **Rate limit for sign ups and
   sign ins** well above the default (for example 300 in 5 minutes). The
   site keeps its own limits: 10 tries in 15 minutes for each address and
   50 for each username. The email rate limit does not matter, since
   nothing is sent.
7. **Emails**: leave every security notification email (password changed,
   email changed and the rest) off; each would go to a placeholder. Then,
   at the registrar that runs `coere.ai`'s DNS, add a null MX record for
   the placeholder domain, so no catch-all or wildcard ever accepts mail
   for it:

   | Type | Name | Value | Priority |
   | --- | --- | --- | --- |
   | MX | `users` | `.` | `0` |

   Check it with `dig MX users.coere.ai`, which should answer `0 .`.

### 4.5 Storage

Nothing to make: the migration made the private `memory` bucket (50 MiB per
file) and its rules. Check **Storage**, then **Settings**: the global upload
limit must be at least 50 MB (the free plan's default is 50 MB).

File 15 (`20261211000000_admin_round.sql`, section R) makes a second
private bucket, `resumes`: job applications' resumes, PDF, DOC or DOCX, at
most 4 MB each. It has no rules on purpose: only the server's secret key
reaches it, and admins download through 60 second signed links from
`/admin/hiring`. Check in **Storage** that `resumes` says private. If a
bucket named `resumes` already existed, the migration leaves it as it was:
make it private and set its limits by hand.

## 5. Two values you make yourself

- **`SECURITY_SALT`**: a long random string. On a Mac or Linux terminal run
  `openssl rand -hex 32` and copy the output. Never change it later; it keys
  the hashes that group failed sign ins from one address in the security log
  and the keys of every rate limit. Changing it starts every limit from zero.
  It also keys the `/admin` session cookie, so changing it signs you out of
  `/admin`. It signs the unsubscribe link in every campaign email as well, so
  changing it breaks the links in emails already sent (an old link then
  shows "This link did not work").
- **`SECURITY_ALLOW_IPS`** (optional): your own network's address, or a few
  addresses or ranges, comma separated, for example `203.0.113.7` or
  `203.0.113.0/24`. These are never blocked, so a mistyped admin password
  cannot lock you out, and the admin form still answers you after many
  failed tries from other addresses pause it for everyone else. You can find
  your address on `/admin/security`, where the block form names it. Leave it
  unset if your address changes often; a signed in admin can always reach
  `/admin` to lift a block anyway, but a signed out one waits out the hour.
- **`USER` and `PASSWORD`**: the sign in for `/admin`. Pick a username and a
  password of 20 or more characters from your password manager. Changing the
  password later signs every admin session out, and so does **Sign out** in
  the admin panel: a copy of the cookie stops working too.

## 6. Build the v4 extension zip

The store gets thin v4 (coere-v2 docs/design/v4-thin.md): the extension
captures chats and does the in page part of importing, and everything else
runs on coere.ai. Build it from the latest `main` of coere-v2.
`COERE_SITE_URL` is set on the command line, so a different value in your
`.env` (a dev server, say) can never end up in the store build:

```bash
cd coere-v2
git pull
pnpm install --frozen-lockfile
COERE_SITE_URL=https://www.coere.ai pnpm build:v4:thin
pnpm lint:manifest
pnpm zip:store apps/extension/.output/chrome-mv3-v4-thin
```

`pnpm lint:manifest` must print `chrome-mv3-v4-thin (v4) is clean`.
`pnpm zip:store` refuses a test or fake folder and any manifest with a
`key`, and writes `apps/extension/.output/chrome-mv3-v4-thin.zip`. Open
`apps/extension/.output/chrome-mv3-v4-thin/manifest.json` and check that
`host_permissions` ends with `https://www.coere.ai/*` and `https://coere.ai/*`
and names no other coere.ai address. The zip has `manifest.json` at its
top, holds no API key, no key field and no model files, and is about
8 MB (7,926,769 bytes for 1.1.3, built on 2026-12-06). The version in its name is the `version` in that
manifest; for every new upload raise it in `apps/extension/build/version.ts`
and `apps/extension/package.json` together, since the store refuses a
version it already has.

Do the rules key ceremony (coere-v2 docs/design/v4-thin.md 6.7) before
this build: only a build made after it trusts the key.

To test first with a fixed id, `pnpm build:v4:thin:test` builds
`chrome-mv3-v4-thin-test` with the test key (id
`jaigcaabmheocemfhjmimeomkjlkjckc`). Load it unpacked; never upload it.

## 7. Vercel

### 7.1 The project and domains

1. In Vercel, **Add New**, then **Project**, and import the GitHub repository
   `Coere-ai/frontend` (skip if it already exists).
2. Framework preset: **Next.js**. Build command, output and install command:
   leave the defaults. Node.js version (Settings, then General): 22.x.
3. Production branch: `main`. Every push to `main` deploys.
4. **Settings**, then **Domains**: add `www.coere.ai` as the primary domain,
   and add `coere.ai` set to redirect to `www.coere.ai` (308). Follow
   Vercel's DNS instructions at your registrar.
5. Optional, later: the site tells browsers to use HTTPS for two years on
   www.coere.ai and its subdomains (HSTS). Browsers can also ship with
   coere.ai already on that list, at hstspreload.org. That needs `preload`
   added to the header in `next.config.ts` and is hard to undo, so do it
   only once every subdomain you will ever use serves HTTPS.

### 7.2 Environment variables

**Settings**, then **Environment Variables**. Add each for **Production**
(and **Preview** if you use preview links). Mark the secret ones
**Sensitive**.

Required:

| Name | Value | Sensitive |
| --- | --- | --- |
| `SUPABASE_URL` | section 4.3 | no |
| `SUPABASE_PUBLISHABLE_KEY` | section 4.3 | no |
| `SUPABASE_SECRET_KEY` | section 4.3 | yes |
| `ANTHROPIC_API_KEY` | section 1 | yes |
| `SECURITY_SALT` | section 5 | yes |
| `USER` | section 5 | no |
| `PASSWORD` | section 5 | yes |
| `COERE_EXTENSION_IDS` | the extension's id from section 8, comma separated if more than one | no |
| `RESEND_API_KEY` | section 3 | yes |
| `EMAIL_FROM` | section 3, such as `Coere <no-reply@coere.ai>` | no |

Optional:

| Name | When | Value |
| --- | --- | --- |
| `COERE_STORE_URL` | once the store listing is live | the listing's address. Add to Chrome on `/install` goes there (unset, it opens a store search for Coere), and so do an invite's install button (unset, it does nothing), sign up's Add to Chrome and the goodbye page's Install Coere again (unset, they go to `/install`) |
| `JEV_API_KEY` | only with a TypeSafe key | the key |
| `NEXT_PUBLIC_SITE_URL` | only if the site is not at www.coere.ai | the site's address; defaults to `https://www.coere.ai` |
| `SECURITY_ALLOW_IPS` | to keep your own address from ever being blocked | section 5 |
| `RESEND_WEBHOOK_SECRET` | for deliveries and bounces on `/admin/email` | section 3 step 5 (mark it Sensitive) |
| `ADMIN_NOTIFY_EMAIL` | to hear when a contact request, an access request or a job application arrives | one address, such as the team's inbox. Unset, no notice is sent; the admin tabs still list everything |
| `GOOGLE_SITE_VERIFICATION`, `BING_SITE_VERIFICATION` | only for Search Console or Bing Webmaster Tools | their verification codes |
| `COERE_SERVICE_SECRET` | before thin v4 ships | `openssl rand -base64 32 \| tr '+/' '-_' \| tr -d '='` (mark it Sensitive). Thin v4's engine runs inside this project (`vendor/coere-cloud`), and the front door and the engine's calls to this site's Claude proxy are signed with it. Never paste it anywhere else |
| `COERE_SERVICE_SECRET_NEXT` | only while rotating the service secret | the new secret; then make it `COERE_SERVICE_SECRET` and remove this one |
| `COERE_CLOUD_TICK_SECRET` | before thin v4 ships | another secret made the same way (Sensitive): the build tick's, the same text as the Vault secret `coere_cloud_tick_secret` |
| `COERE_CLOUD_ORIGIN` | never on Vercel | only for a local coere-v2 apps/cloud on next dev. Unset, the front door runs the vendored engine in this project |
| `COERE_WEB_CONSOLE` | when thin v4 ships (its Phase 3), after `COERE_CLOUD_ORIGIN` | `1`: `/dashboard` and `/welcome` serve the Console's web build in every tab, not a frame of the extension. Leave it unset while a v4 build that is not thin is still in use |

Do not set `ANALYTICS_TRUST_GENERIC_GEO_HEADERS` on Vercel; it is for other
hosts.

The code reads a few more names that you never set on Vercel: `NODE_ENV`
(Next sets it), `VERCEL` and `VERCEL_ENV` (Vercel sets them), `COERE_SCREENSHOTS` (the screenshot tool), `EMAIL_SINK_DIR` (local runs only, ignored on Vercel), `COERE_CHUNKS_DIR`
and `COERE_V2_DIR` (tests only), and `COERE_TOKEN` and `COERE_URL` (shown in
the developer docs for the Python SDK, set on a developer's own machine).

**Thin v4's build tick.** Thin v4's engine is coere-v2's apps/cloud,
vendored in `vendor/coere-cloud` and run inside this project's front door;
`npm run sync:cloud` brings a newer one (commit the result). Once file 17
(`20261213000000_thin_v4.sql`) has run, the memory builds on coere.ai need
a tick (`docs/design/v4-thin.md` 8.4 in coere-v2). Each step chains the
next by itself; the tick restarts a chain that broke, and once a day runs
the upkeep. To turn it on:

1. Make one secret of 32 or more random bytes, for example with
   `openssl rand -base64 32`. Keep it in your password manager only.
2. In this Vercel project, set `COERE_CLOUD_TICK_SECRET` to it and
   redeploy.
3. In Supabase, **Database, Extensions**: turn on **pg_net** and
   **pg_cron**.
4. In Supabase, **Project Settings, Vault** (or **Integrations, Vault**),
   add two secrets with exactly these names:
   - `coere_cloud_tick_url`: `https://www.coere.ai/api/v1/cloud/build/tick`
   - `coere_cloud_tick_secret`: the same secret as step 2
5. Run file 17 again. It schedules `coere-cloud-tick` every minute,
   `coere-cloud-upkeep` and `coere-cloud-upkeep-post` once a day. Until
   both Vault secrets are set the tick does nothing, and while no build
   is active it sends nothing.

To check it, start a build and look in **Database, Cron Jobs**: the
`coere-cloud-tick` job runs every minute and succeeds. To change the secret
later, set the new one in Vault and on Vercel together; ticks in between
are refused and the next one after both are set goes through.

### 7.3 Deployment protection

**Settings**, then **Deployment Protection**: if Password Protection or
Vercel Authentication covers **Production**, turn it off (or exempt
`/api/v1`). The extension cannot pass a gate made for people.

### 7.4 Function duration

The Claude route and the memory commit route ask for 300 seconds, the most
Hobby allows; every other route is short and keeps Vercel's default. Leave
**Fluid Compute** on (Settings, then Functions), which is the default for new
projects. On Pro you may raise the Claude route to 800 seconds in
`src/app/api/v1/anthropic/[...path]/route.ts`, so a very long answer is never
cut off.

### 7.5 Deploy and check

1. **Deployments**, the menu on the latest one, **Redeploy**. Variables only
   take effect on a new deployment.
2. Open `https://www.coere.ai/sign-up` and make your account with a
   username and a password. No email is asked for or sent. You land on the
   dashboard page, which says to install Coere (expected for now).
3. Open `https://www.coere.ai/account`: your username shows. Sign out, then
   sign in again at `/sign-in` with the username and password.
4. Open `https://www.coere.ai/admin` and sign in with `USER` and `PASSWORD`:
   **Statistics** opens with the activity tiles, The last year, Peak times,
   What moved where and Trends by day, with a range and a time zone switch
   at the top. **Users** lists your account, **Database** lists every table
   with Row Level Security on and no alert. If a page says it needs a
   migration, run that file from section 4.2.
5. In a private window, open `https://www.coere.ai`. The cookie banner, Your
   cookie choice, shows in the bottom right with Accept all, Reject all and
   Choose.
   Choose opens Cookie settings: Needed for the site is always on, and Site
   statistics and Booking calendar are off. Reject all closes the banner,
   and Cookie settings at the foot of every page opens it again. A browser
   that sends Global Privacy Control gets no banner, and Cookie settings
   says it keeps the optional switches off.
6. On `https://www.coere.ai/account`, signed in: Your data lists what
   coere.ai keeps in counts and dates. Download my data saves one JSON file.
   Usage statistics has Share or Do not share and Delete my usage
   statistics, and Cookie settings opens the same panel as the footer.

### 7.6 What the security audit leaves to you

The audit of 2026-12-01 found these depend on settings the code cannot
see. Check each once:

1. **The admin password.** `PASSWORD` is 20 or more characters from a
   password manager, and `USER` is a name you chose, not a common one.
   Nothing in the code checks either.
2. **Forwarded addresses.** Every per address limit relies on
   `x-forwarded-for` and `x-real-ip` holding the visitor's real address.
   Vercel's documentation says it sets them itself and does not pass on what
   a visitor sends. Confirm that still holds for your project, and if you put
   another proxy in front, check it does the same.
3. **Supabase password changes.** In **Authentication**, **Providers**,
   **Email**, **Secure password change** stays off (section 4) and no
   setting asks for reauthentication. The site checks the current password
   itself; Supabase's own API would accept a change with a session token
   alone, so keep `SUPABASE_PUBLISHABLE_KEY` only in the deploy.
4. **Supabase Auth limits.** In **Authentication**, **Rate Limits**, note
   the token refresh limit. Every signed in request can refresh a session,
   and the limit is shared by the whole site; raise it if sign outs appear
   under load.
5. **Anthropic.** Your organization's rate limits cover the batch and
   token count calls the proxy makes for the extension. A call the
   extension cuts off is charged as its expected cost plus the time it ran;
   Anthropic may bill the whole call.
6. **Vercel concurrency.** Fluid compute and the function limits decide how
   far one busy account can slow others; see section 7.4.

## 8. Chrome Web Store

1. Go to chrome.google.com/webstore/devconsole with the Google account that
   will own Coere, and pay the one time $5 registration. Fill in the
   account's publisher name and contact email, and verify the email.
2. **New item**, upload `chrome-mv3-v4-thin.zip` from section 6.
3. Copy the item's **ID** (32 letters a to p), shown at the top of the item
   right away. This is Coere's id for good: every update keeps it. On Vercel,
   **Settings**, **Environment Variables**, edit `COERE_EXTENSION_IDS` for
   Production to that id, save, then **Deployments**, the latest one's menu,
   **Redeploy**. Nothing else pins the id: the extension trusts coere.ai by
   its address, and the site builds its frame policy, the `coere_ext` cookie
   check and the connect check from this one variable on every request.
   Without it coere.ai refuses to connect the extension and will not show the
   dashboard.
4. To test before review: in Chrome open `chrome://extensions`, turn on
   **Developer mode**, **Load unpacked**, and pick the unzipped folder. Its
   id differs from the store's; add it too:
   `COERE_EXTENSION_IDS=storeid,unpackedid`, and redeploy. Remove the
   unpacked id, and redeploy, before you go public.
5. **Store listing**: the description, category, screenshots (five at 1280
   by 800), the small promo tile (440 by 280) and the 128 pixel icon. The
   build's `icon/128.png` is the icon.
6. **Privacy practices**:
   - **Single purpose**: "Coere saves the person's AI chats to their coere.ai
     account and builds one memory they own from them, which it adds to new
     chats on any AI site."
   - **Permission justifications**, one line each:
     - `storage`: keeps settings, the sign in and progress in the browser.
     - `unlimitedStorage`: a chat saved while offline, or before it
       uploads, waits in a local outbox that can grow past the default
       quota. The memory and the library live on coere.ai.
     - `downloads`: saves chats or the memory file when the person presses
       Download or Export, and a file a Cori task they started downloads.
     - `scripting`: puts Cori's page script, which ships in the extension,
       into the one tab the person asked Cori to work on, and puts Coere's
       own panel into the page where the person presses Add memory, for
       that press only.
     - `offscreen`: runs voice mode's microphone and audio, which a service
       worker cannot hold. Nothing else.
     - `tabGroups`: puts the tabs Extract all and Cori open into one Coere
       group.
     - `activeTab`: lets Cori read the page the person is on only when they
       press the Coere button or a Coere menu item. It also lets Coere
       reach the page where the person presses Add memory, for that press
       only.
     - `contextMenus`: Rewrite with Cori and Ask Cori on selected text.
     - `search`: runs a search the person asked Cori for in their own search
       engine.
     - The nine AI sites: read and save the person's chats there when they
       ask, show saved chats while they type, and add their memory to a new
       chat when they send.
     - `www.coere.ai` and `coere.ai`: the account, the saved chats and the
       memory built from them, synced settings, the pages Coere shows (the
       dashboard, onboarding and the popup are coere.ai pages in Coere's own
       windows), the signed rules for reading each AI site, and every AI
       request, which coere.ai forwards to Anthropic.
     - Optional `mail.google.com` and `calendar.google.com`: asked only when
       the person allows Cori to draft an email or add an event.
     - Optional `https://*/*` and `http://*/*`: asked for one Browser Use
       task the person started, and given back when it ends.
   - **Remote code**: No. Every script and WebAssembly file ships in the zip.
     The dashboard, onboarding and the popup are web pages from coere.ai in a
     frame, with no extension API: they reach the extension only through
     its fixed list of bridge messages. The rules for reading each AI site
     are JSON data, signed in CI and checked before use; they name
     selectors and paths, never code or a host. Voice mode downloads model
     weights (data, not code) from huggingface.co on first use.
   - **Data usage**: tick personally identifiable information, health
     information, financial and payment information (these three can appear
     in chat text and memories, which are stored on coere.ai), authentication
     information (the device token), personal communications (the chats,
     stored on coere.ai with the account, and with Browser Use up to three
     past Gmail emails as style examples), location (the country and a keyed
     address hash in security records), user activity (feature counts) and
     website content (the chats, the last words of a draft sent to pick
     memory, what the person types in Search chats, and the page Cori works
     on). Leave web history unticked. Tick all three certifications.
   - **Privacy paragraph** for the listing's description and the privacy
     tab, word for word (coere-v2 docs/design/v4-thin.md 10.2):

     > Coere saves the AI chats you choose from ChatGPT, Claude, Gemini and
     > the other supported AI sites to your coere.ai account, and builds a
     > memory from them on coere.ai using Anthropic's Claude. When you type
     > in a new chat, Coere sends the last words of your draft to coere.ai
     > to pick the memories that fit, and adds them to your message on that
     > AI site. Search chats sends what you type in its box. Your chats and
     > memory are stored encrypted at rest, kept only for your account,
     > never sold or shared, and never used to train a model. You can delete
     > any chat, your memory or your whole account at any time on coere.ai.

   - **Store listing description**: add one line, "Your chats and memory are
     kept in your coere.ai account."
   - **Privacy policy**: `https://www.coere.ai/privacy`. Add the publisher's
     legal name and postal address there first, in
     `src/site/content/privacy.ts` under "Who runs Coere".
7. **Distribution**: free, public (or unlisted for a soft launch), all
   regions. Submit for review. Broad optional hosts and Coere Actions can
   send the item to a longer manual review.

## 9. The first real run (before you go public)

1. Install the extension (unpacked, or the store version once approved). The
   coere.ai connect page opens.
2. Sign in with your username and password and press **Connect Coere**.
   Onboarding opens.
3. Pick your AIs, run Extract all, and let the first memory build finish.
4. Open `https://www.coere.ai/dashboard`: it shows Coere's own dashboard with
   your memory, library and Statistics. In Settings, the Account card shows
   your username and the backup.
5. A finished build sends the memory backup by itself within a minute. Then
   in Supabase **Storage**, `memory`, check for a folder named by your user
   id.
6. In `/admin`: **Statistics** shows the chats saved and the memory build in
   its tiles, and an hour of activity in Peak times. **Users** shows your
   account and its cost, and opening it shows Their last year, When they are
   busy and What they moved where. **Spending** shows this month's cost,
   the cost per day by model and for all models, the split by model and by
   kind of call, and tokens by model,
   **Security** shows your sign ins and the connected device.
7. On `/account`, press Do not share under Usage statistics, use Coere for a
   minute, and check that `/admin/users` reads 0 feature counts for you while
   your spend still shows. Press Share again. Then press Delete my usage
   statistics: the counts go, and billing stays.
8. On `/admin/organizations`, make a test organization with yourself as
   admin, check its section in the dashboard, then delete it.
9. Make a second test account at `/sign-up`. On `/admin/users`, open it and
   use **Set a new password**, then sign in with the new password, to prove
   the forgotten password path works. On `/account`, change its password
   (it asks for the current one first), sign in again within ten minutes, type its username and delete it, to
   prove deletion works on real Supabase.

## 10. Limits, countdown and launch

1. `/admin/limits`: the defaults are a $10 first build allowance (in place of
   the monthly limit until the first memory build finishes), then $5 a month
   on Free, $20 on Plus, $100 on Team, no daily limit and no lifetime limit.
   Above all of them sits the monthly ceiling: no account spends more than
   $10 on AI in a UTC month, first build included, whatever its plan. It is
   the first card on the page; it may be set from $0 to $1,000. People
   never see a limit; they see one line only while paused. Change any
   value there; no code change is needed.
2. `/admin/launch`: set the countdown on `/install` and `/try-teams`, or turn
   the timer off.
3. When the store approves the listing: set `COERE_STORE_URL` to the listing
   and redeploy, and set the Connect countdown to now so `/install` shows Add
   to Chrome.

## 11. When something fails

| What you see | Most likely cause | Fix |
| --- | --- | --- |
| Sign in says the username or password is wrong for everyone at once, and the server log shows `sign in refused over_request_rate_limit` | Supabase's sign in rate limit, shared by the site's servers | Section 4.4 step 6 |
| Sign up says the account could not be made | `SUPABASE_SECRET_KEY` missing, or the Email provider off | Section 4.4 step 2 and 7.2 |
| Sign up says email is not set up | `RESEND_API_KEY` or `EMAIL_FROM` missing, `SECURITY_SALT` and `SUPABASE_SECRET_KEY` both missing, or file 10 not run | Section 3, 4.2 and 7.2; `/admin/email` names what is missing |
| Codes do not arrive | The domain is not verified in Resend, or `EMAIL_FROM` is on another domain | `/admin/email`: the domain's status and each message's row say why |
| Changing a password on `/account` says to sign in again | Secure password change is on | Section 4.4 step 2 |
| Someone forgot their password | there is no reset email | Section 3: set a new one on `/admin/users` |
| `/admin` never accepts the password | `USER` or `PASSWORD` missing, or not redeployed | Section 7.2, then redeploy |
| `/admin` says storage is not configured | `SUPABASE_URL` or `SUPABASE_SECRET_KEY` missing | Section 7.2 |
| Connect Coere says the extension is not allowed | its id is not in `COERE_EXTENSION_IDS` | Section 8 step 3 or 4 |
| The dashboard says to install Coere with Coere installed | the same | the same |
| Memory never builds, the card says coere.ai is unavailable | `ANTHROPIC_API_KEY` missing or out of credit | Section 1 and 7.2 |
| Every extension call fails | Deployment protection covers `/api/v1` | Section 7.3 |
| An admin page says it needs migration 20261126100000_activity, 20261126300000_admin_people or 20261203300000_admin_readers | that file has not run | Section 4.2 |
| Usage statistics on `/account` says it cannot be changed yet | migration 20261126100000_activity has not run | Section 4.2 |
| You get a page that says only Forbidden | your address is blocked, by hand or automatically after 9 wrong admin passwords or many probe paths in a few minutes | Sign in at `/admin` from another network (a phone off Wi-Fi) and unblock it on `/admin/security`, or wait: automatic blocks end after an hour. Add your address to `SECURITY_ALLOW_IPS` (section 5) |
| `/admin` says too many attempts, try again within the hour | 30 wrong admin passwords in an hour from all addresses together paused the form for everyone | Wait for the hour to end, or sign in from an address on `SECURITY_ALLOW_IPS` (section 5), which the pause skips |
| `/admin/security` says blocks turn on once a migration has run | migration 20261203000000_security_core has not run | Section 4.2 |
| `/admin/limits` says no ceiling holds AI calls yet | migration 20261203200000_spend_cap has not run; until it does, no ceiling is enforced, even if a value was saved | Section 4.2 |
| `/admin/limits` says the ceiling is not saved yet, so $10 applies | the migration ran, but the `spend.monthly_ceiling` row is missing or broken; the database reads $10 | Set the ceiling on `/admin/limits` |
| Every account's AI stops before the plan's monthly limit | the monthly ceiling, $10 by default, is lower than that plan's limit | Raise it on `/admin/limits` |
| Backup never appears in Storage | the backup switch is off on `/account`, or the file is over 50 MB | `/account`, section 4.5 |

Vercel's **Logs** for the deployment and `/admin/security` say where a
request failed. Send the error text, never a key.

## 12. The growth round: invites, referrals and Resend

Do these once, in order, after the code with the growth round is merged:

1. **Supabase, SQL Editor**: run `20261210000000_growth.sql` once (file 14
   of section 4.2). It should end with "Success. No rows returned". Check
   that `plans` has four rows. With pg_cron on, the upkeep schedules itself.
   From now on, never run the combined file of migrations 1 to 13 again: it
   puts the site wide ceiling back over every invite's raised one (section
   4.2). If it was run, run file 14 again.
2. **Resend** (the domain is already verified): **API Keys**, **Create API
   Key**, name it "coere.ai production", permission **Sending access**,
   domain the verified one. Copy it once.
3. **Vercel**, the project, **Settings**, **Environment Variables**: add
   `RESEND_API_KEY` with that value for Production and Preview, marked
   Sensitive. Check that `EMAIL_FROM` is set to an address on the verified
   domain, such as `Coere <no-reply@coere.ai>`. Redeploy. `/admin/email`
   should say it is sending through Resend.
4. When the store listing is live, set `COERE_STORE_URL` to it and
   redeploy, so the invite's install button, Add to Chrome and the goodbye page go there.
5. Update the store listing's privacy practices for the install id
   (section 8): Coere sends a random install id, its version and the
   browser's language once on install.
6. Deploy the site before publishing an extension build with this round:
   an older site ignores the timings and `i`, and answers the install ping
   with 404, which the extension retries later.

Then check it by hand:

- On `/admin/custom`, make an invite for yourself in a private window's
  language, open it on a phone and on the computer, and read the page.
- Install the store build: the tab opens sign up; make the account; check
  that `/account` says Coere Premium.
- On `/admin/users`, your account: the plan, the free plan line and the
  ceiling.
- Copy your referral link from `/account#refer`, open it in another Chrome
  profile on another network, sign up, connect and build; the credit shows
  within a minute of the build ending.
- Remove the extension: the goodbye page opens; send a reason.

## 13. The requests round: Contact, Request access and Careers

1. Run file 15, `supabase/migrations/20261211000000_admin_round.sql`, if
   you have not (section 4.2). Its section R makes the contact, access and
   hiring tables and the private `resumes` bucket (section 4.5).
2. Optional: set `ADMIN_NOTIFY_EMAIL` on Vercel (section 7.2) to one
   address that should hear when a form arrives.
3. Redeploy. Then check it by hand:
   - Send the Contact form from the footer's Contact; it shows in
     `/admin/inbox`. Reply opens your mail app.
   - Turn on invite only on `/admin/custom`, open Start for free in a
     private window: it leads to Request access. Send it with an address
     you read; the thank you email arrives. Approve it on `/admin/access`;
     the approval email arrives with Get started, and the invite shows on
     `/admin/custom`.
   - Apply to a role on `/careers` with a small PDF; it shows on
     `/admin/hiring`, and Download fetches the resume.
   - Each email shows on `/admin/email`.

## 14. Email campaigns

Do these once, after the code with the email campaigns is merged:

1. **Supabase, SQL Editor**: run `20261211000000_admin_round.sql` (file 15
   of section 4.2). It should end with "Success. No rows returned". **Table
   Editor** then lists `email_templates`, `email_campaigns`,
   `email_campaign_recipients` and `email_suppressions`.
2. **Resend**, the sending domain: turn on **Open tracking** and **Click
   tracking** (section 3, step 6).
3. **Resend**, **Webhooks**, the endpoint `https://www.coere.ai/api/email/resend`:
   add the events `email.opened` and `email.clicked` beside the six there
   already (section 3, step 5). Without the webhook nothing on Outbound
   moves past Sent, and bounces and spam reports do not stop campaign mail.
4. **Vercel**: check that `EMAIL_FROM` is the address campaigns should come
   from (it is the one sign in codes use), and that `SECURITY_SALT` is set.
5. `/admin/email`, **Setup**: save the postal address (section 3, step 7).
6. **Templates**: open Early users invite, edit it, **Send a check to me**
   with your own address, and read it on a phone and a computer, in light
   and dark mode.
7. **Send**: pick the template and **Waitlist**, read the count and who is
   left out, **Review and send**, type SEND, and keep the tab open while it
   sends (a few hundred emails every few seconds). Watch **Outbound**: rows turn
   Delivered within a minute, and opens come in over the next hours.

## 15. Continue with Google

The sign in and sign up pages can show **Continue with Google**. It stays
hidden until `GOOGLE_AUTH=1` is set on Vercel, so do these steps in order.
Google sign in asks only for the name, email and profile picture. The
sign up rule does not change: a new account still needs an installed
Coere, a live invite or an approved access request (`docs/accounts.md`
3.1.6). A Google email with an account signs in to that account.

1. **Supabase, SQL Editor**: run
   `supabase/migrations/20261215000000_google_avatar.sql` as in section
   4.2. It adds `profiles.avatar_url` for the profile picture. The site
   works before it runs; pictures then show as initials. Then run
   `supabase/migrations/20261217000000_google_sign_up_hook.sql` the same
   way (the coordinator may already have). It adds the Before User Created
   hook, which does nothing until step 7 turns it on.
2. **Google Cloud console** (console.cloud.google.com), with the Google
   account that should own it: make a project named `Coere`, or pick it.
3. **APIs and Services, OAuth consent screen** (on newer consoles,
   **Google Auth Platform, Branding**):
   - User type **External**.
   - App name `Coere`, user support email and developer contact: your
     address. App home page `https://www.coere.ai`, privacy policy
     `https://www.coere.ai/privacy`, authorized domain `coere.ai`.
   - **Scopes** (**Data Access**): add only `openid`,
     `.../auth/userinfo.email` and `.../auth/userinfo.profile`. Add no other
     scope. These three need no Google review.
   - **Publish app** (**Audience**, **Publish**) so any Google account can
     use it, not only test users.
4. **APIs and Services, Credentials** (**Clients**): **Create
   credentials**, **OAuth client ID**:
   - Application type **Web application**, name `Coere on Supabase`.
   - **Authorized JavaScript origins**: `https://www.coere.ai`.
   - **Authorized redirect URIs**:
     `https://kqtkvxnejtxynzoadunw.supabase.co/auth/v1/callback`
   - Create, and copy the **Client ID** and **Client secret**.
5. **Supabase, Authentication, Sign In / Providers, Google**: turn it on,
   paste the Client ID and Client secret, leave **Skip nonce check** off,
   and save.
6. **Supabase, Authentication, URL Configuration, Redirect URLs**: add
   `https://www.coere.ai/auth/callback` and save. Supabase sends people
   back only to listed addresses. Keep the Site URL as it is.
7. **Supabase, Authentication, Hooks, Before User Created**: add the hook,
   choose **Postgres**, schema `public`, function
   `hook_before_user_created`, and save. It refuses a new Google user
   unless the email has an approved access request or the site gave a
   sign up pass a moment before (an installed Coere or a live invite).
   Email sign ups pass, since the site gates those itself. Do this step
   before the next one.
8. **Supabase, Authentication, Sign In / Providers, User Signups**: only
   after step 7, turn **Allow new users to sign up** on. Off, Supabase makes no user for a
   Google email it has not seen, so only existing accounts can use Google,
   and a new person lands on Request access with nothing filled in. On, the
   site checks the sign up rule the moment Google sends the person back
   and deletes any Google user that may not stay. Confirm email stays on,
   so a sign up sent straight to Supabase with a password cannot sign in.
9. **Vercel, Settings, Environment Variables**: add `GOOGLE_AUTH` with the
   value `1` for Production, then **Deployments**, the newest one,
   **Redeploy**.
10. Check it: open `https://www.coere.ai/sign-in` in a private window and
   press **Continue with Google**. With your own Google account, which
   has a Coere account under the same email, you land on the dashboard,
   and `/account` shows your picture. With a Google account that has no
   Coere account, no install and no invite, you land on Request access
   with your name and email filled in, and `/admin/users` shows no new
   account.

To turn it off again, remove `GOOGLE_AUTH` on Vercel and redeploy. Accounts
that signed in with Google keep working by email code and password reset.
