# The screenshot tool

Takes every picture under `docs/screenshots`: the public site, the dashboard,
the admin panel and the welcome page, against a stand in for Supabase filled
with a made up world. Nothing it runs is part of the site; the pages are the
real ones, served by `next dev`.

```bash
node scripts/screenshots/run.mjs --user owner --password 'a long password'
```

| Option | What it does |
| --- | --- |
| `--user`, `--password` | The `/admin` sign in for this run. Required; they are handed to the site as `USER` and `PASSWORD` |
| `--coere-v2 <dir>` | The coere-v2 checkout (default `../coere-v2`, or `COERE_V2`) |
| `--only site,admin,dashboard,welcome` | Some of the four areas |
| `--port 3210` | The dev server's port |
| `--scale 1` | Pixels per CSS pixel |
| `--out docs/screenshots` | Where the pictures go |

Set `SHOTS_VERBOSE=1` to see the dev server's log, and
`FAKE_SUPABASE_LOG=all` to see every call the site makes to the stand in.

## What it needs

- coere-v2 with its packages installed (`pnpm install`) and the fake v4
  build of the extension:

  ```bash
  cd ../coere-v2 && COERE_VERSION=4 pnpm --filter @coere/extension build:fake
  ```

  It loads from `apps/extension/.output/chrome-mv3-fake-v4`.
- Playwright with Chromium. The tool takes a `playwright` on the module path
  first, else the `@playwright/test` coere-v2 installs.
- `openssl`, for the certificates each run makes.
- Where the network goes through a proxy, `HTTPS_PROXY` and
  `NODE_EXTRA_CA_CERTS` set in the shell. The dev server gets them, so
  `next/font` can fetch Geist from Google Fonts. Without Google Fonts every
  page is drawn in the fallback font, so check the pictures before keeping
  them.

## How it works

1. **The stand in for Supabase** (`fake-supabase/`). It boots PGlite with
   the stand ins `npm run db:check` uses, runs the migrations the pages need, in
   order, and answers the REST,
   Auth and Storage routes supabase-js calls. Postgres writes every answer
   with `json_agg`, as PostgREST does, and each request runs as the role its
   key or session gives it, so Row Level Security decides what a signed in
   person reads. It serves https as
   `localhost`, since the extension only uploads to an https address.
2. **The made up world** (`seed/`): Maya Collins, an account director at
   Fernhill Creative, an agency with seven people and one open invite; five
   more organizations; 312 accounts on the three plans; two months of AI use
   by model; devices; a month of the security log; a month of the email
   log; the developer waitlist and both interest lists; a month of site
   visits, clicks and section reads; and the growth round's world
   (`seed/growth.mjs`): how each account came, invites, referrals and
   credit, installs with removals and their reasons, sign up starts,
   timings, tokens saved, memory builds and a few deleted accounts, for
   Growth and Retention. The growth walkthrough (`scripts/e2e/growth.mjs`)
   seeds the rest without it, since it counts its own invites from zero. A seeded random source makes every run
   the same. People at the six organizations sign in with their work email;
   the other accounts are older ones that keep the placeholder address, so
   no made up address at a real mail provider is stored. Fernhill's
   coworkers' parts of the organization graph sit in Storage, where the
   site's merge reads them.
3. **The site.** `next dev --webpack` with only the settings the pictures
   need, pointed at the stand in. Its emails go to the local sink
   (`src/lib/email/sink.ts`) in a folder of the run's own, where the tool
   reads each code as a person reads their inbox (`lib/email-code.mjs`).
   Every browser in a run is new to Maya's account, so each of her sign ins
   asks for the code sent to her email. A code step is taken with its field
   empty, and no code is printed.
4. **The dashboard.** Chromium with the fake v4 build, with `www.coere.ai`
   mapped to a local proxy in front of the dev server (`lib/host-proxy.mjs`)
   and every other name going nowhere. Install opens `/connect`; the tool
   signs in as Maya, and the page connects Coere with no press, since Coere
   opened it (the tool fails if the button shows instead). It puts her
   chats in the Library through the extension's engine, chooses her AIs on
   Home, and imports her memory file on the Memory page, as a person
   imports one. The file is
   written by `maya/memory.mjs` with coere-v2's own memory code, from the
   chats in `maya/chats.mjs`, so every memory points at a chat in her
   Library. The import ends by linking her memory, which calls the Claude
   proxy, so this browser has the fake Claude too (see 6). Her extension
   cannot back her memory up at present: the site stages each upload under
   one fixed name, and the extension accepts only a random one, so it never
   uploads. The tool pushes the same file in its place: it puts the file in
   her staged place in the stand in's Storage and calls the site's commit
   with a device token of its own, which it removes after, and hands the
   stored copy to her browser's device. The commit stores the copy, builds
   her index and merges Fernhill Creative's graph, as her own push would.
   Each dashboard picture is `www.coere.ai/dashboard` framing the
   extension's Console.
5. **The site and admin pictures**, in a plain Chromium, signed out, then
   signed in to `/admin`. Sign up is taken for Sam Rivera, a new coworker of
   Maya's: the form, then its code step, and the account is never made. `/sign-out` is opened from a link on another
   page, where it waits for its button; typed, it would sign out at once.
6. **The welcome pictures**, last, in a second browser with the fake v4
   build, since it joins Maya's account as one more browser. After Connect
   Coere the tab is `www.coere.ai/welcome` framing the extension's own
   onboarding, whose one choice is the first picture. Her chats then go into
   the Library and a memory build starts as Start starts one, so the
   onboarding shows its working screen with the small live card. The run has
   no Anthropic key, so the host proxy hands the Claude proxy's calls to
   coere-v2's fake Claude (`lib/fake-ai.mjs`, under `tsx`), slowed as
   coere-v2's own live build spec slows it. The fake reads a chat with
   sentence rules, so in this browser alone her first ten chats each end
   with one more line in her voice that the rules know, each a fact of her
   made up world.

For the picture of Organization as a member, the tool sets Maya's role to
member in the stand in's database, as an admin's Make member would, and
back to admin after.

Pictures are WebP through `sharp`, which Next installs (PNG when it is
missing), 1440 wide with the whole page when it is long, cut at 16,000
pixels, and a few at 390.

Nothing a run makes is kept: the database is in memory, and the profile,
certificates and memory file are in a temporary folder removed at the end.

## Files

```
run.mjs                 the command: starts everything, takes the pictures, stops everything
fake-supabase/          the stand in: server, REST (rest.mjs, rest-parse.mjs), Auth, Storage
seed/                   the made up world: people, accounts, usage and totals, the org graph, security, email, the site, growth
maya/                   Maya's chats and the memory file made from them
lib/                    the dev server, the proxy, certificates, the extension's browser, Maya's setup, email codes, the fake AI, the shooter
shots/                  the pictures: site.mjs, dashboard.mjs, admin.mjs, welcome.mjs
```
