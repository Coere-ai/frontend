# Decisions

Earlier site decisions live in coere-v2's `docs/decisions.md`, as the
"coere.ai (...)" entries. From the growth round on, the site logs its own
here. Newest first.

## 2026-12-05: Reset everything for one account

The owner's ask: "admin should have a way to reset a user completely so
they even re-save chats and build memory, that's what reset all should
do."

1. **Reset memory, plus the chats.** `reset_account_everything` (migration
   `20261214000000_full_reset`, file 18) does what `reset_account_memory`
   does, then deletes the account's thin v4 chat, memory and build rows.
   It looks each thin v4 table up when it runs, so it works before
   migration 17 and reaches its tables once 17 runs. A new file, since
   file 16 is live and 17 is another lane's.
2. **The change counter and the lease are kept, not deleted.**
   `chat_libraries` stays at zero with its `seq` moved on, so a reader of
   "what changed since" never sees the counter go back. `account_leases`
   moves its fence on and ends, so a build step that holds it writes
   nothing, where deleting it would start fences at 1 again.
3. **Tombstones go.** The owner wants chats saved again, and a tombstone
   refuses a capture of a chat deleted before.
4. **Its own stamp.** `profiles.full_reset_at`, answered as `fullResetAt`,
   apart from `memory_reset_at`, so each card says its own state and each
   read survives the other's columns being missing. A backup waits while
   either reset waits, with the refusal the extension already reads
   (`memory_reset`). The extension counts a memory reset no newer than a
   full one as applied by it.
5. **What stays, setting by setting.** Spend, usage, holds and batches
   (money), the account, sign in, plan, grants, devices, frame sessions,
   the security log and every other account. In the extension, every
   setting that follows the account (the chosen AIs, preferences, memory
   and capture switches, voice and the rest) stays: the site holds a copy
   and would send it back. Onboarding asks which AIs again all the same. The
   person's memory choices go (forgotten facts, blocked topics, left out
   chats), since they live in the memory file and the owner asked for a
   fresh start. The site's language is chosen on coere.ai and stays.
6. **One action for three places**, as for Reset memory: the account
   page's Reset everything card below Reset memory, the terminal's
   `reset all`, and the assistant's `reset_everything` card call
   `resetEverything` with `confirm: true`, behind adminAction with
   `admin_full_reset.ip` (10 an hour) and a one minute guard. It writes
   `admin_reset_everything`.

## 2026-12-05: a context.md in every folder

1. **Every folder says what it holds.** The owner asked for a high level
   map in each folder: a `context.md` with a sentence on the folder's job
   and one row per file and subfolder. The format and the rule that each
   change keeps it current are in `CONTRIBUTING.md`.
2. **A check keeps it true.** `npm run check:context`
   (`scripts/context/check.mjs`, plain Node) walks the git tracked folders
   and fails on a folder with no `context.md`, a file or subfolder with no
   row, or a row for something gone. A glob row such as `*.png` covers a
   folder of like files.
3. **Some folders get none.** A file there would be served, built or read by
   a script: all of `public/` (served on the web), `demos/films` (the demo
   build treats each entry as a film), `supabase/migrations` (the Supabase
   CLI reads each file there as a migration), `src/site/content/docs` (its
   `*.md` ship with the server build) and the memory test fixture that is
   zipped whole. `scripts/context/exclusions.json` lists each with its reason, and
   the parent folder's `context.md` describes it. Next's `app/` folders take
   one safely, since only its special file names become routes.

## 2026-12-04: Reset memory for one account

The owner's ask: "make it so that in admin panel admin and the AI
assistant has choice to like reset a user's data so that they can actually
restart memory extraction". A build that breaks can leave a person with no
way to start it again.

1. **Memory and build state go, money stays.** The server deletes the
   `memory_files` row, the Storage files, the organization part and the
   account's `call_replay` rows, and gives the free first build again
   (`reset_account_memory`, migration 16 section M). Usage records, spend,
   holds and batches stay: they are money already spent or held, and a
   batch left at Anthropic is read and metered by the wiped extension a day
   after it ends (its `restored_at`), as after a restore.
2. **One stamp, and the extension pulls it.** `profiles.memory_reset_at` is
   answered in `GET /api/v1/account` as `memoryResetAt`, which the
   extension already reads at its start and every 30 minutes, so the reset
   needs no push channel. The extension says it applied it with
   `POST /api/v1/account/memory/reset`, which sets
   `memory_reset_applied_at` for the newest stamp only. The admin page
   reads waiting, then applied.
3. **Backups wait for the extension.** While a reset waits, an upload and a
   commit are refused (409, `memory_reset`), and a commit that was already
   under way removes what it wrote. Otherwise a push that started before
   the reset could store the old memory again, and the wiped extension
   would restore it. An extension that never learns of the reset keeps
   being refused until it is updated, which only v4 builds before this one
   can be, and v4 is not public yet.
4. **One action for three places.** The account page, the terminal
   (`memory reset`) and the assistant's `reset_memory` card all call
   `resetMemory` with `confirm: true`, behind adminAction with its own
   limit (`admin_memory_reset.ip`, 10 an hour) and a one minute guard in
   the database against a double press. It writes `admin_reset_memory`.
5. **The two lines say it all.** What goes and what stays, one line each,
   shared by the confirm, the terminal and the card (`RESET_LINES`), so the
   three never drift.

## 2026-12-04: the Custom page's invite list, one dot per person, and a shorter form

1. **A row is a dot, the name and Copy link.** The owner found the ten
   column table too much for a personal link. Green means the link was
   opened, a soft red (`--color-negative-soft`, toned down from the
   negative red so it does not alarm) means not yet, and grey means the
   link expired or was revoked. The dot carries Opened or Not opened for a
   screen reader; a grey dot is silent, since the word beside the name
   says it. The mapping is `inviteDot` in src/lib/admin/invite-rows.ts.
2. **Joined wins over the link ending.** An invite an account holds keeps
   its green dot and the word Joined even when its link later expired or
   was revoked, since the person is in and a plan it gave stays. The
   details' Link line still says Revoked or Expired. Grey is only for an
   invite nobody holds.
3. **The rest is one press away.** Pressing a row opens its details in
   place (opens, first and last open, who claimed it, linked, plan and
   length, language, the link, created, and the company, uses and admin
   note when they are set). The ... menu holds Edit notes, Give to an
   account and Revoke, which call the same actions as before; their forms
   open under the row. Expanding in place rather than a side panel works
   the same at 390 wide.
4. **The summary line and the filter are gone.** This replaces decision 8
   of "Claimed on Custom, and invite only" for the page: Claimed still
   means an account holds the invite, and the terminal's `invites`
   command still prints its CLAIMED column. The list is newest first, with the grey
   invites newest first under the rest (`orderInvites`).
5. **As quiet as a project list.** Rows are tall with one hairline
   between them and nothing under the name. Copy link is a borderless
   text button, and the ... button shows only while its row is hovered
   or focused, or its menu is open. Under the sm width, and on a screen
   that cannot hover (`@media (hover: none)`), it always shows.
6. **New invite shows only Name.** More options folds out every other
   field. The fields are hidden, not removed, so their defaults (Coere
   Premium, for good, English, 30 days, 1 use) still go with the form and
   createInvite reads the same fields. A folded field the browser refuses
   (an empty last free day) opens the options, so the refusal shows. A
   made link folds them again.
7. **The shared parts where they fit.** The row's menu is the panel's
   `MoreMenu` (src/stats/panel/parts.tsx, from "the admin pages, clean by
   default"), with Revoke in its danger tone. The dot stays the list's
   own: it is larger than `StatusDot`, carries a spoken label, and uses
   the soft red the owner asked for. More options is a button rather than
   `Disclosure`, since it must open when a folded field is refused and
   fold again once a link is made; it is drawn the same.
8. **docs/accounts.md 17.2 still describes the old table.** It must stay
   byte identical to coere-v2's docs/design/v4-account.md, and this change
   touched no extension file, so both are updated together in a later
   docs pass. docs/admin.md 6 describes the list as it is now.

## 2026-12-04: the admin pages, clean by default

The owner's bar for every admin page: "would you see this in a Vercel
dashboard? Make sure it's clean." The old invite table was "so cluttered,
it gives me a headache". Every admin page but Custom and Database (changed
in their own rounds at the same time) now follows the rule in
docs/admin.md section 6.1, and every new page must too.

1. **The default view answers the page's main question.** At most four or
   five tiles in view; the rest of a page's figures sit under one "More
   figures" disclosure, as quiet label and value pairs with no box each
   (`Disclosure`, `StatList` in src/stats/panel). Nothing was removed:
   every figure, column and action is still one click away.
2. **A native details element for every disclosure**, so what it holds
   stays in the page. Spotlight's jump opens any closed disclosure around
   its anchor (src/admin/metrics/jump.ts), so the registry's anchors and
   the assistant's links still land.
3. **Tables keep the three to six columns that matter, one line a cell.**
   Users went from 13 columns to 6 (every sort kept); a member, an
   organization, a referral, an email and a request each lost the stacked
   second line. What left a table lives on the row's own page, in the row's
   detail, or in a hover title.
4. **One primary action a row, the rest in a "..." menu** (`MoreMenu`).
   The menu is placed fixed under its button, so a table that scrolls
   sideways never clips it. The growth walkthrough opens it for Void and
   Restore.
5. **A tile's small print moved into its label's popover.** `Kpi` and
   `StatList` show the figure and, where there is one, its change; a plain
   note (`line`) joins the definition in the popover. The dotted underline
   under a label shows only on hover.
6. **Status is a dot and a word** (`StatusDot`): green arrived or done,
   red refused or never arrived, blue waiting, amber in progress, grey
   closed. No pills, no coloured boxes, no red bordered alerts.
7. **One chart control.** A Growth or Retention chart keeps its own metric
   switch, and its table view and CSV wait in its "..." menu; a day chart
   shows its range, with the chart type and the running total in the menu.
   Statistics' three CSV files moved into its Export menu.
8. **One header on every page**: the title, at most one short line under
   it (`line`), the way up above the title on a page one level down
   (`back`), the controls and an icon Refresh on the right.
9. **One radius and one empty state.** Cards, tables and tiles use 12px
   corners; an empty table or chart says its line in the same quiet
   centred box. Mono stays for addresses, routes and code only.
10. **Forms show the essential fields.** Block an address, Lift, Add a
    member, Create an organization, the organization's settings, the
    account's rarer actions and the daily limit for everyone sit behind a
    disclosure; Access shows Approve and Decline with the months and the
    decline email under More options. Plan limits are one table, a plan a
    row.
11. **Explanations moved to the hover.** The paragraphs under the postal
    address, the check email, the void form, the AI limits card and the
    campaigns became their card's definition; the year graph's and peak
    grid's instructions went, their readout stays for the keyboard.
## 2026-12-04: the database map and the table browser

1. **The schema comes from PostgREST, not from SQL.** `GET /rest/v1/`
   with the server key answers PostgREST's OpenAPI description: every
   exposed table and view, each column's type, NOT NULL (`required`),
   default and enum values, and PostgREST's own notes for primary keys
   (`<pk/>`) and foreign keys (`<fk table= column=/>`). That is all the
   map and the browser need. The existing `admin_table_stats()` adds rows,
   size and Row Level Security and tells a table from a view. No catalog
   reader was added. What the description does not carry is left out:
   indexes, check constraints, triggers, and whether an integer key is an
   identity (an integer primary key gets the `#` mark).
2. **One small SQL section after all: three security kinds.** Every row
   write is logged, and `security_events` only takes kinds listed in
   `security_event_kinds`. File 15 section D adds `admin_row_updated`,
   `admin_row_inserted` and `admin_row_deleted`, nothing else. Until the
   file runs again the schema route says so and every write is refused,
   since a write whose log row is refused never runs.
3. **Log first, then write.** A row changed here without a trace is worse
   than a logged try that failed. The log line is the table, the row's key
   and the column names; a delete logs one line per row.
4. **Hidden means never selected.** A column whose name holds hash,
   secret, token, key, code, password, salt, seal or signature is left out
   of every select list, so its value never leaves the database, when it
   holds text, bytes, JSON, a uuid, a list or an address. Counts and times
   (`tokens_saved`, `code_sent_at`) are not secrets and show. `key` spares
   foreign keys and names ending in `_id`. One exception by table:
   `site_settings.key` is a setting's name. A hidden column is not sorted
   or filtered on either, so it cannot be guessed by asking.
5. **A table whose key is hidden or an email is read only** (rate_limits,
   device_codes, email_suppressions and the like): the browser would have
   to send the key back, and it never sees it. The security log and its
   kinds and secret are read only too: the place that audits writes does
   not let them be rewritten. A view is read only. Accounts are deleted
   only from their page (`deleteAccount`), and made only by signing up.
6. **Read only is page state, not a stored setting.** It is on each time
   the page opens and guards against a slip, not an attacker; the server
   actions check everything again whatever the page says.
7. **The map is HTML cards on one transformed layer, lines in SVG under
   them.** Pan and zoom write one CSS transform from a ref, so a move
   never re-renders the cards; a drag re-renders one card and the lines.
   Lines keep their width on screen at any zoom (`vector-effect`), and a
   group's name keeps about 13 px however far out the map is.
8. **Layout.** Tables group by area (`src/admin/database/areas.ts`, held
   to schema.sql by a test). The busiest group, accounts around profiles,
   sits in the middle; each next group goes to the side holding the
   groups it links to most, less a small cost per table already there so
   both sides fill. Lines are orthogonal with rounded corners and each
   line into a busy key gets its own lane. Dragged cards are kept in
   localStorage, wrapped in try and catch.
9. **Spotlight finds every table from a static list**, the same list the
   areas come from, so search costs no network. Jumping to a table lights
   its row in the browser's list, and the row opens it (`admin-jump`, a
   DOM event jump.ts now sends to the spot it lights).

## 2026-12-04: the admin round's security review fixes

1. **Invite only takes the invite's use before the account is made.** A
   claim and release pair in file 15 (section I, `growth_invite_claim`,
   `growth_invite_release`) holds one use in `growth_invite_holds` under
   the same `uses < max_uses` update the redeem uses, and
   `growth_sign_up_settle` gives the held use back and lets
   `growth_on_sign_up` take it again in one transaction, so it is counted
   once. Rather than change file 14's redeem, the settle wraps it: file 15
   still replaces no function of an earlier file. The claim runs after the
   device and address checks, right before `createAccount`, so a refusal
   there holds nothing. A hold whose sign up died goes back after 30
   minutes, at the next claim on that invite, with no job to run.
2. **The fallback stays as a second line.** With the lock on, an account
   whose invite did not redeem is removed again, as the device claim
   failure path does: the invite ended in the seconds after the claim, the
   redeem failed twice, or the database is waiting for this version of file
   15. Its device stays marked, as for any deleted account; an admin lift
   frees it. The `sign_up` security event is now written after this check,
   so a removed account logs none.
3. **Email card previews reuse the Templates tab's frame.** The draft card
   carries the cleaned HTML and draws it in `EmailPreview` (sandbox with no
   tokens, the panel's nonce policy, bank images served from this site),
   and lists link and image hosts. An assistant drafted template must use
   the bank's exact files: a variable, a `data:` image or any other address
   is refused, so an approved template cannot carry a tracking pixel.
4. **SEND is typed on the card.** This replaces decision 10 of "email
   campaigns from the admin Email page": past 50 addresses the card has a
   field, Allow stays off until it reads SEND, and only what the admin
   typed goes to `startCampaign`. The card's count goes too, and the action
   refuses when the rebuilt audience is larger (`startProblem` in
   audience.ts). The Send tab passes its count the same way. A smaller
   audience still sends: fewer people than confirmed is never a surprise.
5. **Aborted and failed assistant rounds are metered.** The loop listens to
   the stream's raw events and keeps the message so far; on an abort (499)
   or an error (the API's status) that message is recorded, with the
   output counted as at least the streamed characters over 4, since a cut
   off stream never sends its final output count. A round that failed
   before anything streamed records nothing: the API bills nothing for it.
6. **A usage row that cannot be written fails closed.** It stays in memory
   on that server instance and counts against the ceiling, and the next
   check writes it first and refuses while it cannot. A row whose write
   failed but went through counts twice, which errs toward the ceiling.
   The memory is per instance; a restart forgets it, which is the one gap.
7. **Suppressions are checked at send time** in `email_campaign_claim`, a
   batch's worth of queued rows at a time until the next batch holds none,
   so a 100,000 row campaign never scans every row for each batch. Such
   rows fail with the reason `suppressed` and get their `email_log` row, so
   Outbound and the totals show them. A batch already given out is left as
   it is, since it must go again with the same rows under its
   Idempotency-Key.
8. **Unsubscribe confirms on GET.** This replaces decision 5 of "email
   campaigns from the admin Email page". GET shows a Confirm unsubscribe
   button; POST records, the button's `confirm=1` with the page, or the
   RFC 8058 one click with a plain 200. Mail apps' own Unsubscribe still
   works in one click; only the link in the body asks for the press, and a
   scanner opening it changes nothing. A POST with neither field also
   records, so a client that sends the one click without its body still
   works.
9. **A pasted list is held on the server**: 5,000 addresses (every
   address read counts, repeats and broken ones too) and 320,000
   characters, 64 a line on average. `readAudience` refuses past either,
   and the route and `startCampaign` say which with a sentence.
10. **A variable as a whole address only for the two site variables.**
    `{{unsubscribe_url}}` and `{{site_url}}` are filled with Coere's own
    https addresses, so they may stand for or start an address (a fallback
    must be http or https). Any other variable in an address must follow a
    written out scheme. Refusing beats checking after filling: the stored
    template is then safe whatever values come later, and the editor says
    what it took out. CSS escapes are decoded before the `@import` test,
    and any at rule with an escaped name goes, since no real email needs
    one.
11. **The reset script locks auth.users and counts what it deletes.** It
    takes `share row exclusive` on auth.users (the postgres role holds
    DELETE there, which that lock needs), builds the account list in one
    statement and counts that list, so the guard and the deletions see the
    same accounts. Its header now says plainly that installs, growth events
    (invite opens), app events and activity go for everyone, signed up or
    not, and it clears `growth_invite_holds`.

## 2026-12-04: /connect connects with no press when Coere vouches for it

The owner: "this step can be skipped, there is no need for the user to
press connect when obviously that is the goal."

1. **Why the press existed.** coere-v2's decision of 2026-11-03: "The
   person presses Connect on the site before a code is made, and the site
   only hands codes to extension ids it lists, so a link made by someone
   else cannot tie their extension to this account." The page's line said
   so too: "Only connect if you opened this page from Coere." The press
   was the only thing telling a link from Coere apart from a link from
   anyone else.
2. **Coere now tells them apart, with no extension change.** The page asks
   `coere.connect` with an empty code and the address's state. The
   extension checks the state against its one pending request before it
   reads the code, so `exchange` means "this is my request, still
   waiting" and `state` means it is not; the empty code makes no trade.
   `coere.hello` says which account Coere uses. Both answers come within
   4 seconds or the page shows the button with "Coere did not answer in
   time."
3. **The rule** (`src/lib/connect/auto.ts`, `decide`): connect with no
   press only for Coere's own waiting request, when Coere is signed out or
   already uses this account, or the person signed in or made the account
   on the way here. Everything else keeps today's button and warning. A
   probe that answers anything but the exact `exchange` answer is not
   Coere's request. `docs/security.md` 15 says why this opens no hole.
4. **Signed in on the way here is a cookie, not a query part.** The sign
   in and sign up actions set `coere_connect` (HttpOnly, 15 minutes) to
   the state of a `/connect` `next`, so a link cannot claim it. It only
   matters when Coere names another account; Coere's own answer is needed
   in every case.
5. **At most one try without a press per request and tab.** The page
   writes the request's state to `coere.connect.auto` in session storage
   before it tries, and a reload that finds it shows the button. A reload
   after success finds Coere no longer holds the request and already uses
   this account, and says Coere is connected. A browser that keeps no
   session storage gets the button.
6. **The server action is unchanged** apart from clearing the cookie: the
   page calls the same `connectExtension` a press calls, with every check.
7. **A signed out `/connect` goes to sign up, with or without `i`**
   (the coordinator, for the owner's first run flow). Sign in is the
   page's "Already have an account? Sign in" link, which keeps `next`. A
   browser whose device cookie already made an account still goes to sign
   in, since sign up would refuse it. Without `i`, sign up's install gate
   finds the id through `coere.hello` as before.
8. **The connected state is short and needs the tab to stay for nothing**:
   "Coere is connected. Your setup opens in Coere." The extension may open
   its onboarding and close the connect tab as soon as it answers.
9. **The extension's tests are not touched.** Its fake site e2e drives its
   own fake connect page, not this one, so nothing there expects or
   misses the press. The contract it must keep is in `docs/accounts.md`
   4, step 4.

## 2026-12-04: one range for the whole Spending page

1. **The range picker sets everything.** The title names the range
   ("All time", "Last 30 days", "Today"; "December 2026" only for this
   month), Spent covers it and the chart draws the same days. The splits
   and tables already did.
2. **Spent is compared only where it means something:** this month
   against the same days of last month, the last 30 days against the 30
   before. Today names yesterday's whole spend instead of a change, since
   part of a day against a whole one reads as a fall every morning; the
   Today tile does the same. All time has no comparison and names its
   first day of spend instead.
3. **Today stays as its own tile beside any other range**, as the live
   figure while the page polls; for Today it would repeat Spent, so it
   folds in.
4. **The batch share keeps all time to the last 90 days**, labelled
   "90 days" on the tile. Its reader adds up the call log, a row per call
   with no rollup, and the page polls each minute.
5. **The chart's window switch became a bucket switch** (Day, Week, and
   Month for all time past a month) inside the range. Defaults: Today by
   hour up to the current one, else one bar; this month and 30 days by
   day; all time by day up to 92 days of history, by week up to two
   years, then by month. All time starts at the first day with spend.
6. **No SQL.** All time reads every row of `daily_totals` and
   `usage_model_daily` (a row a day, and a row a day and model), so it
   stays a few thousand rows. Today's hours add up that day's
   `usage_events` rows in TypeScript, capped at 20,000; past the cap, or
   when the read fails, the day is one bar.
7. **`docs/accounts.md`'s Spending row waits for a paired edit.** It
   must stay byte identical with coere-v2's `docs/design/v4-account.md`,
   and this change touched only the site.

## 2026-12-04: Contact, Request access and Careers, with three admin tabs

1. **Access is a tab of its own**, beside Inbox and Hiring in a new
   Requests group, rather than a section of Custom. The owner asked for two
   tabs; a third reads clearer than a list of strangers under the invite
   maker, and Custom still shows each invite an approval made.
2. **An approval goes through `createInvite` itself**, the Custom page's
   server action, so an approval's invite is made, checked and listed
   exactly as one made by hand. Up to 25 at once, since each counts
   against the admin write limit.
3. **"Who approved" is where it was approved**: panel, terminal or
   assistant, with the admin's address hash. The panel has one admin login,
   so there is no person to name.
4. **Resumes are 4 MB at most, not 5.** They go through the server, as
   asked, and a Vercel function takes at most 4.5 MB in one request.
   `serverActions.bodySizeLimit` is 4.4 MB.
5. **Emails to the person who filled a form carry fixed words only**, so
   the forms cannot be used to send a stranger a message of someone else's
   choosing. Request access thanks an address once; a repeat stores
   nothing. The notice to `ADMIN_NOTIFY_EMAIL` (new, optional, off when
   unset; no admin notice variable existed) carries what was typed,
   escaped.
6. **The minimum fill time is a signed token** the form asks for when it
   opens, not a time the browser reports, so it costs a bot a request and
   a wait.
7. **Start for free goes through `/start`**, a page that redirects to
   `/request-access` while invite only is on and to `/install` otherwise.
   The home page stays static and the switch takes effect within its 10
   second cache.
8. **The footer's Contact opens `/contact`**, a page with the same form as
   the pop up; links that write to the team still open the pop up, now the
   form, with the address and Copy under it. The Gmail and Outlook rows are
   gone.
9. **Careers is linked** from the footer and the About menu, still out of
   the sitemap and search (`hiddenPage`) until the owner decides. The
   board lost its search and filters, which two roles do not need. The
   location stays San Francisco, as the site already says.
10. **Retention**: 12 months for each kind of request, kept by
    `requests_upkeep()` in the proxy's hourly turn, which also removes the
    resume files no row points to through the Storage API (Storage keeps
    the file, so SQL alone cannot).
11. **The resumes bucket is inserted with `on conflict do nothing`**, as
    asked, so a bucket of that name made by hand is left alone; db:check
    and docs/launch.md 4.5 say to check it is private.

## 2026-12-04: one dropdown in place of the browser's select

1. **Built here, on the WAI-ARIA select only combobox.** The repo depends
   on no headless primitive (no Radix, Headless UI, React Aria or Base UI),
   and one field does not earn a new dependency, so
   `src/components/ui/select.tsx` is our own. Focus stays on the field and
   `aria-activedescendant` names the lit option, so a screen reader hears
   the label, the value and each option as the arrows move.
2. **The keys follow the pattern, with two choices of ours.** Arrows,
   Enter and Space open it; arrows, Home, End and the Page keys move; type
   ahead jumps, and a repeated letter steps through the options that start
   with it, as a native select does; Enter and Space pick; Escape closes
   and keeps focus on the field. Moving stops at the ends rather than
   wrapping, as a native select does. Tab closes the list and moves on
   without picking the lit option: the pattern allows either, and a value
   that changes because the pointer last rested on a row is a surprise.
3. **The list is drawn on the body, or in the open native dialog the
   field sits in**, since a modal dialog makes the rest of the page inert
   and covers it. The body is outside the admin panel's `.stats` scope and
   the site's `data-theme`, so the list's wrapper copies both from the
   field (`display: contents`, so it adds no box). It opens below the
   field, or above where there is more room, at most 320 pixels tall and
   never past the screen's edges; scrolling moves it with the field.
4. **Forms see a native select.** A hidden input carries the value under
   `name`, so FormData, server actions and React's form reset behave as
   before. With `required` the input is a visually hidden text input
   instead, since the browser skips hidden inputs when it checks a form;
   a failed check draws the field in its error state until a pick.
   Without a placeholder, nothing given means the first option, again as a
   native select does.
5. **Two tones, one component.** `tone="site"` matches the site's inputs
   (`inputClass`: the same height, radius, border, dark glass and Coere
   blue focus ring); `tone="panel"` matches the admin panel's fields
   (`fieldClass`) and its tokens. Motion is a 140 ms fade and lift in and
   90 ms out, through the Web Animations API, so no stylesheet changes; with
   reduced motion it opens and closes at once.
6. **Tested in two layers.** The keys, type ahead and placement are pure
   functions in `select-core.ts` with unit tests; the form value, required,
   disabled and controlled mode are pinned on the server rendered markup.
   The repo has no DOM test environment, so the clicks and keys themselves
   were checked in Chromium with Playwright.

## 2026-12-04: Spotlight, the admin assistant and one registry

1. **One registry, `src/admin/metrics/registry.ts`,** holds every admin
   page, section, figure, chart, table, setting and action with its
   anchor, kind, keywords, definition and live figure. Spotlight searches
   it, the assistant's system prompt is built from it, and the pages'
   hover definitions read it. The shared Kpi, KpiButton, Section and Card
   set their DOM id from their label, so anchors come for free and a test
   checks the source builds each one.
2. **Spotlight searches in the browser.** The registry is small, so each
   keystroke costs no network; only the account lookup waits for a pause.
3. **Each page remembers its range for the page session,** in memory, so a
   jump keeps the admin's range and live figures read the same one.
   Nothing goes into the URL or the browser's storage.
4. **Cmd+I and Cmd+U on a Mac, Ctrl+I and Ctrl+U elsewhere,** caught in the
   capture phase and cancelled. No current browser reserves them, so the
   cancel wins over View Source. The single keys `/` and `a` and the
   sidebar's Search and Assistant buttons are the fallbacks. The other
   platform's modifier does nothing, so Ctrl+U on a Mac and Ctrl+U in the
   terminal stay as they were.
5. **The assistant is Claude Sonnet (`claude-sonnet-5-5`, one constant in
   `src/lib/admin/assistant/model.ts`),** as the owner asked, with adaptive
   thinking at medium effort, streaming, and the API's default refusal
   fallback (beta `server-side-fallback-2026-07-01`). A manual tool loop,
   since act tools must stop the loop for the admin, which the SDK's tool
   runner would not.
6. **Act tools only propose.** The model's call becomes a card with exactly
   what will happen; only the admin's Allow runs the panel's own server
   action, from the browser with the admin's session. For a delete, Allow
   is the confirm, as the plain yes is everywhere else (docs/admin.md 5).
   One card per change, and Deny tells the model it was refused.
7. **The conversation lives in the browser's memory only,** posted whole
   each turn, so the server keeps nothing. Thinking blocks go back as the
   API sent them. The route checks the shape and size of what it is sent.
8. **Spend without SQL.** Each call is a `record_usage` row with no account
   and a request id tagged `admin_assistant:`, so it counts on Spending by
   day and by model. The assistant's own month is held to the site's
   monthly ceiling before each call. There is no per call hold, since
   there is no account to hold against; a turn is capped at six calls.
   The provider gate test lists the route as the third way to a provider.
9. **What the model sees is redacted** on the way out: secret, code and
   link keys dropped, codes cut from invite and referral links, anything
   shaped like a key or a token replaced, emails hidden unless the
   admin's question needs one. People's text is data, and the system
   prompt says so; the approval card is the real guard.
10. **`@anthropic-ai/sdk` 1.11.0, pinned,** the newest release at least two
    weeks old. It is the site's first use of the SDK; the extension's
    proxy keeps its own forwarding.
11. **The admin frame moved into the admin layout.** Each page drew its
    own frame, so every navigation remounted the sidebar and reset its
    scroll. The layout now draws it when the admin is signed in; signing in
    or out sets a cookie in a server action, which renders the layout
    again. `AdminShell`, which the pages still wrap themselves in, now only
    passes the page through, so a page from another branch never draws a
    second frame.
12. **The sidebar's foot is six even buttons in two columns** with line
    icons and no key labels, the shortcut in each tooltip, and no divider
    above them, as the owner asked.

## 2026-12-04: Claimed on Custom, and invite only

1. **"Use the product" is enforced by gating account creation.** Every
   use of Coere needs an account (the extension connects only to one), so
   while invite only is on, making an account needs a live invite, and
   accounts that already exist keep signing in and using Coere as before.
   Locking existing accounts out was never the ask and would strand
   people who joined before the switch.
2. **The switch lives in `site_settings` (`signup.invite_only`)**, written
   through an admin action like the monthly ceiling, so no new SQL. There
   is no admin audit table and security event kinds are a checked list in
   the database, so a change is "logged" as the other admin setting
   changes are: the admin action's limits, the row's `changedAt` (shown
   on the switch and by `lock`), and one server log line with the new
   state.
3. **A short cache, failing closed.** Sign up reads the switch through a
   10 second cache per instance; the saving instance knows at once. A
   read that fails keeps the last value, and with none reads as on: an
   admin turned it on on purpose, and a database that cannot answer
   cannot make an account anyway. The install gate fails open instead,
   since it is a funnel step, not a lock.
4. **Live means `growth_invite_status` answers `live`.** It tells expired,
   revoked and used up apart (growth_code_kind folds them into one), so
   the tests pin each, and an invite the database cannot check is
   refused while the lock is on.
5. **Checked three times: the page, before the code email, and right
   before the account is made.** The last check catches the switch turned
   on, or a one use invite used up, after the email went out. Two sign ups
   finishing in the same instant on a one use invite can both pass it;
   the database still redeems the invite once and the second account is
   made on the free plan. Deleting it after the fact would leave its
   device and network places taken, which is worse.
6. **The invite only page takes a code by hand** (one field, folded away),
   since its sign up form is hidden and the brief allows a typed invite.
   A live code goes into the growth cookie as opening the link would; a
   pasted link works too.
7. **Every path that makes an auth user was checked.** Only the sign up
   action's code step calls `auth.admin.createUser`; Supabase's own sign
   up is off, there is no OAuth provider, and `/connect`, the token trade
   and the API connect only existing accounts. So the gate sits in the
   sign up steps alone.
8. **Claimed means an account holds the invite**, by sign up or given by
   an admin. Not claimed counts only invites whose link still works;
   Expired or revoked shows those invites, claimed or not.

## 2026-12-04: the invite page on one screen, and the auth pages' image

1. **One screen, drawn final on the server.** The page is as tall as the
   window under the glass navbar, with the footer hidden on it alone. The
   opening is an inline script that marks the stage before the first
   paint (the site's public pages carry no script policy), then a client
   effect that walks the phases on the DOM. Without script, with reduced
   motion, without WebGL, if the flower has not drawn in 4.5 seconds, or
   on a second visit in the same tab session, the final screen shows at
   once and nothing flashes.
2. **The sequence moves only transforms and opacity.** The flower and the
   welcome are measured in their final places and offset to the middle,
   then glide home, so nothing reflows. The flower plays at twice its
   speed while it opens alone, so the whole opening takes about 7 seconds
   from its first frame instead of its own 8.4 for the bloom alone.
3. **A site styled button, not Google's badge.** The official "Available
   in the Chrome Web Store" badge may only link to the listing, and the
   button must go nowhere until the listing exists, so it is "Install
   from the Chrome Web Store" in the site's primary button with the Chrome
   mark the site already uses. Without `COERE_STORE_URL` it is a real
   button with no action; with it, it goes through Get started, which
   counts the press.
4. **Removed from the page**: the price card, What Premium includes, the
   three steps, the company line, the "This invite is for" line and the
   long footer area, as the owner asked. How long Premium is free is no
   longer said on the page; the grant itself is unchanged and shows on
   `/account`. The code to type waits behind Use a code instead.
5. **The price is $10 a month, struck, then $0**, as the owner set it, in
   US dollars formatted per language (`Intl.NumberFormat`, no cents). The
   visible price is hidden from screen readers and said once in words.
6. **The eyebrow is "Exclusive early user program"** in every language
   and on the ended states; the admin page says the same.
7. **The auth pages' image runs up under the navbar.** The second
   wordmark on it went, since the navbar shows the logo right above, and
   on a wide screen the words and Cori sit at the bottom of the first
   screen, so Cori is never cut off at 1280x720.

## 2026-12-04: the admin terminal and the quick security panel

1. **Both tools reach the server only through what the pages already
   use.** Reads go to the admin data routes; changes go through the pages'
   own server actions, so the session check, the admin write limits and
   the events each page writes apply unchanged. The terminal holds no
   database path of its own (docs/admin.md).
2. **One new reader, `GET /api/admin/lookup`**, since no reader found an
   account by email, display name or address: `admin_people` searches
   username prefixes only. It reads the tables the Users and Security
   pages read, each read bounded (20 accounts, one indexed read per
   account for its last address). No migration.
3. **The tools show an account's real email**, which the Users pages never
   show, because the owner asked to search and act by email. Placeholder
   addresses are never matched and never shown.
4. **"Block an email" suspends the account that uses it.** The Security
   console blocks addresses and networks only, and an email block list
   would need a table. Blocking a user is the Users page's suspend.
5. **The last known address** is the newest one the security log kept for
   the account, under 30 days old, the window the console reads
   addresses in. Its network is the /24 for IPv4 and the /64 for IPv6.
   The block state reads every manual block and the live automatic ones,
   as `active_ip_blocks()` does.
6. **`whoami` never prints the configured username**, which is half of the
   admin sign in; it says the session is the admin's, when it ends and
   the caller's address (`GET /api/admin/session`).
7. **Left out of the terminal on purpose:** setting a password (it would
   sit in the scrollback and history), usernames, plan and account
   limits, organization edits, launch moments and lifts. The invite list
   never prints a link or a code; `invites link <id>` does, on purpose.
8. **Every change asks `Are you sure? [y/N]`** with exactly what changes;
   only y or yes runs it. The quick panel confirms in place with Cancel
   focused. A block from either tool carries the reason "Blocked from the
   admin terminal" or "Blocked from the quick security panel", unless the
   operator gives one.
9. **Keys count only outside fields** (inputs that take text, text areas,
   selects, anything editable), without Ctrl, Cmd or Alt, and never while
   a dialog is open. Both tools load on first use, so no admin page grows.
10. **Scrollback and history last for the page session** and are never
    stored in the browser, since lines can hold emails.

## 2026-12-04: the invite page's flower of letters

1. **The art is a text object, a flower of type** (`premium-bloom.ts`,
   started from the dot-art skill's bloom scene), beside the welcome on a
   wide screen and above it on a phone, never behind the copy. "Welcome
   to Coere Premium" types itself, folds into a seed, buds and opens into a
   flower in Coere blue (deep indigo throat, brand blue, periwinkle, a near
   white tip, one small pale gold heart), its petals set in the phrase
   "Welcome to Coere Premium sponsored by Coere".
2. **The opening plays once, then only the calm loops.** The engine gained
   `intro` (types.ts, renderer.ts): time before it plays once, then wraps
   over the rest. The 30 second calm is one slow whole turn, six breaths, a
   light sweep and now and then a letter drifting off a petal; nothing is
   in the air where it wraps. A flower that blew away every ten seconds
   would pull the eye from the copy.
3. **The phrase stays English in every language.** It is a brand line, and
   the glyph look is set in Latin type. Once the flower has opened, the same
   words and "Sponsored by Coere" settle under it as real text (`lang="en"`),
   which screen readers read; the canvas is hidden from them. Reduced
   motion shows a still of the open flower and the line at once.
4. **It stays light.** The art loads in its own chunk (53 KiB,
   `next/dynamic`, no server render) only once the page has loaded and the
   browser is idle, starts when it nears the screen, draws 30 frames a
   second at a pixel ratio of at most 1.5 (a lighter flower on a phone, see
   7), pauses off
   screen and in a hidden tab, and downloads nothing. Its frame has a fixed
   height, so nothing moves when it comes in (measured CLS 0.0001). A mask
   softens the frame's edges into the page, so its glow never ends in a
   line.
5. **The rest of the page got a light polish**: a two column welcome, the
   note as a quote with a fine blue rule, a price card with a fine blue top
   edge, the includes as ruled rows, the steps as one panel in three, and
   Get started with an arrow beside the invite's date. Everything the page
   did stays: the open count, the cookie, the typed code line and noindex.
6. **On a phone the art is a short band** (184 px, about 210 px with its
   words), so the eyebrow, the name and the first line of copy show on the
   first screen of a 390 by 844 phone. Desktop is unchanged.
7. **On a phone it draws a lighter flower** (`premiumBloomPhone`): a tenth
   of the points, drawn larger, at 20 frames a second, with no glow pass,
   no letter edges and no scramble; a stronger glow under the letters keeps
   the petals' shapes. Measured with Playwright at 390 by 844, CPU slowed 4
   times, first 10 s, art on against its chunk blocked (3 runs each): long
   tasks add 187 ms (was 6.2 s with the desktop settings), all in the first
   1.3 s; after that no frame is a long task. Main thread time still adds
   about 4.6 s, because headless Chrome here draws WebGL in software on the
   main thread (SwiftShader); a phone's GPU does that work off it.
8. **The engine compiles less and never waits on the driver** (gl.ts,
   glsl.ts, renderer.ts, DotArt.tsx), which helps the home page and the
   blog too:
   - The cell shader is built for the scene's mark, and only with the
     glyph edges, glitch, detail, iridescence, pointer, overlay and fades
     the scene uses. The first frame's compile here fell from about 1 s to
     about 0.45 s for the flower, and to about 0.3 s for the home page.
   - Every uniform's location is read right after linking, so no draw
     makes a round trip that waits for the GPU.
   - Shaders compile in parallel where the browser offers
     KHR_parallel_shader_compile, and the renderer draws only once they
     are done.
   - Pictures rendered before and after these changes are pixel identical.

## 2026-12-03: the growth round's review fixes

1. **The sign up gate never reloads itself twice.** A refused visit says
   why, with a way forward: no id, an id too old to check (open Coere and
   press Sign in, or add it again), or a removed install. The
   review asked to ask `coere.hello` only for a missing or malformed id;
   the page asks it for every refusal instead, because a stale id is the
   case it rescues (a ping that never landed, then Sign in in Coere opens
   the same old id). What makes it safe is the rule, not the cases: the
   id the extension names goes to the server first (`passOnInstall`), the
   page reopens sign up only when the server took it, and that visit is
   marked `h=1` and never asks again. So it reloads at most once, and a
   refused id (a removed install) never reloads at all.
2. **A vouched id is worth exactly an update ping.** Nothing proves the
   answer came from the extension, so the server takes the id only in the
   update ping's window (made since 2026, at most a day ahead), not for a
   removed install, under the same `install.ip` limit. Anyone could make
   such an id known with `POST /api/v1/install` already, so the gate lets
   nothing new through. It is stored as `first_seen = 'hello'`, which the
   extension's own ping later turns into `install` or `update`, so installs
   reported stay install pings.
3. **A day of clock drift ahead** in the install ping and in `isFresh`. A
   computer whose clock runs fast made ids the site refused forever.
4. **DAU, WAU and MAU are read from the active days**, not kept as running
   totals (`growth_active_levels`: one pass over the range's days, each
   account's runs of touching windows). Deleting usage statistics, two
   batches at once and late days can no longer count anyone twice. The
   trade: a deleted account, or one that deleted its usage statistics,
   leaves the past figures too, and days past the 25 month trim read
   nothing. A brute force count over random data matches it.
5. **`growth_on_sign_up` keeps its first answer** (`growth_signups.outcome`)
   under a per account lock; a second call answers it and writes nothing.
6. **Goodbye only ids are kept, never counted.** The page records any id,
   so rows first heard of there stay out of every install and removal count
   and rate.
7. **Original context uses the measured source tokens** where the
   extension's measures cover every import of a UTC day and AI (runs at
   least the uses), else tokens saved plus tokens sent. A partial cover
   falls back whole rather than mixing, so the figure never drops imports.
8. **Credit earned is rewards credited less voided, restores added back**;
   the balance is the whole ledger, admin adjustments included.
9. **`plan.monthlyLimitMicros` in `GET /api/v1/account` is the limit in
   force**: the plan's (or the account's own) held to the account's
   ceiling. The extension reads it as the month's room, which is what the
   gate holds. docs/accounts.md 8.3 says so; the extension's copy follows.
10. **The combined file of migrations 1 to 13 must never run again after
    file 14** (it puts the site wide ceiling back). Already run migrations
    stay untouched, so docs/launch.md says it, gives a query to check the
    live database, and db:check warns when `spend_cap_refusal` stops
    reading `account_ceiling_micros`.
11. **The welcome page's campaign is cleaned as the server cleans it**
    (over 40 characters is left out, not cut), and the open takes 1 KiB.

## 2026-12-03: the Growth and Retention pages

The figures on `/admin/growth` and `/admin/retention`, built on the
readers of the growth migration. Where the pages met the spec
differently:

1. **The referral review sits at the end of Growth**, not inside
   Invites and referrals. It lists 50 referrals a page, and in the
   middle it pushed every chart below it two screens down. The invite
   and referral tiles stay in their place.
2. **Users and new users are two charts side by side**, not one chart
   of two lines. On one axis the running total flattened the daily new
   users into the baseline. New users is drawn as bars with deleted
   accounts beside them.
3. **The funnel is two groups.** Site visitors and installs reported
   are counts of their own; the share of the step before starts at
   Accounts made, so no step reads as more than 100% of a count of other
   people. The reader still answers step 3's share against installs.
4. **Cost per account is drawn per seen and per active account**, each
   bucket's AI cost over the people of its own length (DAU for a day,
   WAU for a week, MAU for a month). The tile keeps the spec's last full
   month per seen account. This is the brief's cost per active user.
5. **Cohort cells print their share in the text colour over a bar in
   the heat ramp**, not on a filled cell. The ramp's middle step gives
   under 4.5:1 with either text colour, so a filled cell could not keep
   every share readable.
6. **The uninstall rate tile sits with the uninstalls**, beside the share
   that gave a reason, so the headline tiles fill three even rows.
7. **Charts open on the first bucket with anything in it.** A range that
   reaches back before the first account (12 months today) would
   otherwise start on weeks of zeros. The tables and CSV keep every
   bucket the reader answers.
8. **Retention is pictured over 90 days**, so D30, installs kept 30 days
   and the cohort grid have weeks to show; the page itself opens on 30
   days like Growth.
9. **The screenshot world gains a growth seed** (`seed/growth.mjs`), on
   the screenshot stack only; the growth walkthrough counts its invites
   and referrals from zero and leaves it out. In the shared activity
   seed a person not seen for a week now has activity only up to the day
   they were last seen, so retention, churn and lifetime read true.
10. **A long switch scrolls inside itself, and a section's controls keep
    to the screen's width**, in the shared panel parts. The referral
    filter widened Growth at 390 before.

## 2026-12-03: the growth round (invites, referrals, install first, Growth and Retention)

The shared brief and the build spec of the round decide most of it; these
are the choices the code made, and where it met the spec differently.

1. **One migration, `20261210000000_growth.sql` (file 14).** Every table is
   server only (Row Level Security on, no policy); every function runs for
   `service_role` alone and the trigger functions for nobody. It changes
   no existing row and replaces one existing function, `spend_cap_refusal`,
   by one line (the account's ceiling in place of the site's). A first run
   block backfills active days and sign up rows once; a second run skips
   it.
2. **The trigger functions run as their owner** (`security definer`, with
   `search_path = ''`), like `count_active`, so whichever role writes the
   row that fires them (a sign up through `handle_new_user`, an events
   batch, a token trade) reaches the growth tables. The spec left their
   mode open.
3. **Invite codes are stored plainly**, in a server only table, so an
   admin can copy a link again from the list (the brief allowed this when
   said). Never logged; a code is 128 bits.
4. **Redeeming runs right after the account is made, not in the same
   transaction.** Supabase Auth makes the user outside any transaction the
   site holds, so `growth_on_sign_up` runs at once after, before the
   browser is signed in, tried twice, with Give to an account on
   `/admin/custom` for the rare failure.
5. **Premium's month is $100 and an invite's ceiling tops out at $100**, so
   a raised ceiling is what binds; the gate reads the grant's end directly,
   so a raised ceiling ends on time even before the upkeep lapses the
   grant.
6. **The sign up gate is a funnel, not a security boundary.** Email codes,
   one account per device and 3 accounts a day per network stay the real
   limits. When the database cannot answer, a well formed install id
   passes, so the gate never locks sign up out.
7. **There is no "Create account" in v4 onboarding**, so the install id
   rides on the connect address (`i`), and a signed out `/connect` with one
   goes to sign up unless this browser already made an account.
8. **`/welcome` stays the onboarding host page**; an invite is
   `/welcome/<code>` under `[lang]`, with one rewrite of its own, and `r`
   joins the routing's skipped prefixes for `/r/<code>`.
9. **Active is a new table** (`growth_active_days`, at least one counted
   app event that UTC day, from `activity_daily_user`), named apart from
   Seen (Coere reached coere.ai). It exists only for people who share usage
   statistics; Delete my usage statistics deletes it.
10. **Timings ride in a separate `measures` array**, so an older site
    ignores them and a malformed measure never costs the counts; p50 and
    p90 come from a 12 bucket histogram and are interpolated.
11. **Time saved reads the original context at 238 words a minute** (0.75
    words a token, so tokens x 45 / 238 seconds), from data every
    extension version already sends.
12. **The referred person gets nothing extra.** A reward on both ends
    would pay for throwaway accounts; a ledger row can add it later.
13. **The 2026-12-01 decision "no install id is sent" is superseded** by
    the install ping, the connect address and the goodbye page, all v4
    only.

Where the code differs from the spec:

- `admin_growth_timings` also answers chats, characters, failures,
  memories, first builds and tokens, which the Growth page's sizes,
  failure share and compression need. A first build's own time cannot be
  told apart from the other builds of its hour, so first builds are
  counted, not timed apart.
- `admin_retention_weekly` also answers installs, uninstalls and installs
  alive at the week's start, for the weekly uninstall rate.
- `admin_retention_summary` keeps D1, D7 and D30 under `accounts`, and the
  install retention under `installs` (`kept1`, `kept7`, `kept30`).
- `growth_account_view` also answers `planId` and `planName`, for the Plan
  line on `/account`.
- The upkeep also deletes an install's record 25 months after it was
  removed, as the privacy policy promises.
- Restoring a voided referral that was pending also asks it to qualify.
- An invite's status reads Redeemed (not Used up) when its one use is
  taken; Used up is for invites with more than one use.
- The Growth page carries the working referral review now, beside a Coming
  next line for the figures, which the next step builds from the readers.

## 2026-12-04: deleting accounts from the admin panel, a shorter panel and metric exports

1. **An admin delete is the self service delete.** The `deleteAccount`
   server action in the Users actions calls `deleteAccount` in
   src/lib/account/delete-account.ts, the one /account uses, so both leave
   the same state. Its rule stays: the only admin of an organization is
   refused, even alone in it, until another member is made an admin. No
   new rule for organizations with other members was needed.
2. **The event is the existing `account_deleted`, not a new kind.** A new
   kind needs a change to the kinds table, which is SQL. The row names the
   route `/admin` and the reason `Deleted by an admin: account <id>`; the
   user id column cannot hold it, since it is set null when the profile
   goes. Retention already counts `account_deleted` as a deleted account,
   so an admin delete counts the same as a self delete.
3. **The confirm is a plain yes, not the username typed out** (owner, the
   same day). The page and the quick security panel open a confirm with
   what goes, Cancel focused and Delete account; the terminal asks
   `Delete <username>? [y/N]`; the assistant's card is its Allow. The
   action needs an explicit `confirm: true`, so a call without it deletes
   nothing.
4. **Admin deletes count against the console's tighter write limit**
   (`admin_security.ip`), as blocks and the ceiling do. No new limit name.
5. **The definitions live in the spotlight registry, not a list of their
   own.** The registry (`src/admin/metrics/registry.ts`) landed while the
   pages were being cut, so the words cut from the pages went into its
   entries, and the tiles, sections and cards look theirs up by the anchor
   they already carry. One list for the pages, Spotlight, the assistant and
   the exports. A popover on the label shows it on hover or focus; no info
   icon.
6. **The bar for a sentence on a page: does it state a number?** A sentence
   that explains how something works moves to the registry. The Limits
   page lost its intro and its two rule paragraphs; under the ceiling one
   line says how many accounts are at it.
7. **Exports are drawn on the server, from one report model.** exceljs
   (MIT) writes the spreadsheet and pdfkit (MIT) the PDF, so the admin gets
   a real downloaded `.pdf`, not a print dialog, with no headless browser
   to run on Vercel. Both are server external packages loaded only by the
   export route. The PDF draws its charts itself on a light ground, in the
   PDF's built in Helvetica, so it fetches nothing.
8. **Exports leave out the goodbye page's free text notes**, which a
   person typed and which can name anything; Retention still shows them.
   Statistics has no all time range, so an all time export reads its last
   12 months and says so.
9. **"Export all" is the terminal's `export`**, so the shell's foot, which
   the spotlight work also changes, keeps its three buttons.
10. **The export is the full record, made to hand to an AI** (owner, the
    same day). Every figure every admin page shows for the range, every
    chart as its full table, the definitions with every registry id. The
    PDF is a document of text tables (no charts): a key: value summary,
    captions naming page, section, period and units, plain numbers, ISO
    dates, units in headers, wide tables split into parts that repeat the
    first column. Per page exports are full for their page. A test reads
    the PDF's text back (unpdf, a dev dependency) for known figures and
    every metric id.
11. **What stays out of the full export**: emails, invite codes, links,
    names and notes, the security log's addresses (the blocks the page
    lists are in), and uninstall notes. Interested is counts only.
12. **Each page keeps the period its reader has.** Security and Email read
    at most 90 days, Analytics at most 400, Spending's split by model the
    page's nearest range; the report's notes say so rather than pretend.
13. **Spotlight's Export everything downloads at once** (the last 30
    days), through a `download` field on the registry entry; the page's
    Export menu picks the range.

## 2026-12-04: email campaigns from the admin Email page

1. **The Email page grew tabs instead of a new section.** Outbound,
   Templates, Send and Setup sit under Trust, Email, so the sidebar keeps
   its groups. The old Messages list is Outbound now, with campaigns,
   opens, clicks and the time of each event.
2. **One SQL section, A, in the round's one file**,
   `20261211000000_admin_round.sql`. It widens `email_log`'s kind and status
   checks and adds columns there, so Outbound is one table for codes and
   campaigns, and adds four server only tables. It replaces no existing
   function: opens and clicks are ordered by a new `email_event_rank`, and
   `email_log_status` stays for a site that has not run the file.
3. **Send now only, no scheduling.** pg_cron is optional and Vercel's Hobby
   crons run once a day, so neither is a reliable runner. The admin's open
   Send tab drives the chunks. A closed tab leaves the campaign waiting,
   and opening Send carries it on.
4. **Batches of 100 through Resend's batch endpoint, three per request,
   600 ms apart**, under Resend's default 2 requests a second, stopping
   after about 7 seconds so a request stays inside Vercel's time. The
   Idempotency-Key is per batch, not per address: the batch endpoint takes
   one key per call. Retries resend the identical batch (same rows, same
   copy, the site wide values filled when the send starts), so the key
   holds. A batch Resend refuses as it is goes one email at a time with a
   key per address.
5. **Unsubscribe on GET.** The link records the unsubscribe when opened,
   as asked, and the one click POST does the same. A mail scanner that opens
   links can unsubscribe someone; asking for a second click would break
   one click unsubscribe.
6. **Suppressions are campaign only.** A hard bounce (Resend's Permanent)
   or a spam report on a campaign email stops campaign mail to the address;
   sign in codes always go. A soft bounce suppresses nothing.
7. **The postal address is a setting** (`site_settings`
   `email.postal_address`), not an env value, so the owner can change it
   without a deploy. Send warns while it is empty and does not block.
8. **No image uploads yet.** A public storage bucket for uploads would need
   its own bucket policy, a type check on the bytes (not the name), a size
   cap and a change to the admin pages' image policy to show them. The nine
   bank images cover the first campaigns; uploads can come with that work.
9. **CodeMirror 6, loaded only on the Templates tab** through
   `next/dynamic`: the state, view, commands, language, HTML and highlight
   packages, no basic setup bundle.
10. **The assistant's campaign card needs no typed word.** The assistant's
    cards take the admin's Allow as the confirm (the panel's rule since the
    delete card stopped asking for a typed name), so the card carries SEND
    for a send past 50 addresses and states the count, the audience and who
    is left out. Allow starts the campaign; the Send tab sends it.

## 2026-12-04: the email code as six boxes

1. **One input for every code step**, `CodeInput` in
   src/site/account/code-input.tsx, with its rules in
   code-input-state.ts so the tests drive them without a browser. Sign up,
   sign in on a new device, adding an email at sign in and the password
   reset use it. The old single field and its lock icon are gone.
2. **The boxes send nothing themselves.** One hidden input carries the
   joined code as `code`, so the server actions read the same field as
   before and did not change.
3. **The sixth digit sends the form once**, through the form's first
   submit button, so the intent and the button's Checking state are the
   ones a press gives. Only a code that just became whole is sent, and
   the boxes hold while the form is pending, so it cannot go twice. The
   button stays for people who press it.
4. **The password reset does not send itself.** Its code step also asks
   for the new password twice, and the server checks the password before
   the code, so a code sent alone would only be refused for the empty
   password. When its sixth digit lands the focus moves to the new
   password instead.
5. **A refused code clears the boxes** and puts the focus on the first,
   with the error under them in a polite live region; the error hides as
   soon as the person edits. A small shake marks it, drawn with the Web
   Animations API and skipped under reduced motion, since the site's
   reduced motion CSS does not reach script animations.
6. **The site's tabular numerals, not Geist Mono.** The public pages load
   only Geist, and its tabular figures keep the digits even in each box,
   so no second font is fetched for one field.
7. **The first box keeps the id `code`**, so the screenshot tool and the
   walkthroughs still find the step; they now type the code into the boxes
   and let the sixth digit send it.

## 2026-12-04: Browser errors on the admin Dev page

The owner asked for a Dev page that logs every error and warning browsers
emit, signed in or anonymous, with counts, grouping, resolve, copy and
export.

1. **Our own collector, no service.** A few hundred lines of scrub,
   reporter and route keep the data on coere.ai and under its own limits,
   with no third party to name in the privacy policy.
2. **No consent banner gate.** Error reports hold no address, cookie or
   visitor id, and are kept 30 days to keep the site working, so they rest
   on legitimate interest, as the privacy page says. A signed in report
   names the account because the session cookie goes with any request.
3. **Scrubbed twice.** The page scrubs before it sends and the server
   again before it stores, so an old or forged page cannot store what the
   rules leave out.
4. **The fingerprint is the server's.** The page sends the message and
   stack; the server makes the hash from the kind, the normalized message
   and the top frame without its build hash, so one fault groups across
   deploys and a page cannot choose its group.
5. **The extension reports through its worker.** Its pages message the
   worker, which holds the device token and posts with a keepalive fetch;
   no page reads the token and no permission is added. Content scripts
   never report.
6. **Files name no account.** Copy all, .txt and .json carry counts of
   accounts and anonymous visitors only, so an export can go to anyone
   helping fix a fault.

## Developer accounts (2026-12-04)

The owner asked that the extension's developer views (API cost, speed,
run details) show only for accounts an admin marks, instead of a switch
anyone could turn on.

1. **A column, not a plan or a role.** `profiles.developer boolean not
   null default false`, file 16 section V. A plan changes limits and
   billing; this changes only what the extension shows.
2. **No grant to a person's own session.** The column grants on profiles
   name what a person may read; this one stays with the server key, so a
   person cannot read or set it from the browser.
3. **Read on its own, false on any failure.** `GET /api/v1/account` reads
   it apart from the rest, as it reads `shareUsage`, so a database before
   file 16 answers false and the account read never fails for it.
4. **One action for the page and the terminal.** `setDeveloper` logs
   `admin_set_developer` with the reason on or off. Users shows a small
   word, not a column.

## Thin v4 contracts: migration 17 and the service credential (2026-12-05)

Phase 0 of coere-v2 `docs/design/v4-thin.md`: the extension becomes a
harness and the app moves to coere.ai. This round fixes what the parallel
lanes build against. Nothing on the site calls it yet.

1. **One file, `20261213000000_thin_v4.sql`.** The memory, build, chat and
   frame session tables, the `chats` bucket, SQLite in the `memory`
   bucket, `plans.chat_storage_limit_bytes` (1 GiB on every plan to
   start), the server functions and the `pg_cron` jobs. Idempotent, and
   held by `scripts/db/checks-thin-v4.mjs`.
2. **A person reads their own rows; only the server writes.** Leases,
   tickets and sessions have no grant at all. The build and chat tables
   carry `user_id` on every row, so each read policy is one comparison.
3. **The real functions, not stubs.** The lease, the memory compare and
   swap, the start of a run and the ticket trade are short and decide
   correctness, so they are written and tested here, where the SQL lives,
   instead of left to a lane that cannot change this repo.
4. **Extensions only where offered.** pgvector, pg_net and pg_cron are made
   inside a check of `pg_available_extensions`, and the vector column by
   dynamic SQL in whichever schema holds the extension. PGlite has none of
   them, so db:check proves the file runs and skips them cleanly.
5. **The tick's secret lives in Supabase Vault.** `cloud_tick_post()` reads
   `coere_cloud_tick_url` and `coere_cloud_tick_secret` when it runs and
   does nothing until both exist, and nothing while no run is active, so
   the minute job costs no Vercel call on a quiet day.
6. **The service credential binds the route.** The MAC covers the method,
   the path and query, the user id, the time and the body's SHA-256, for 60
   seconds either side. A captured header cannot be spent on another route
   or later. A second secret is accepted during a rotation. Both repos
   check one shared test vector.

## Thin v4 site plumbing: the cloud's front door, the service path and the frame policy (2026-12-05)

Phase 1 lane A (coere-v2 docs/design/v4-thin.md 7.1, 7.2, 3.3).

1. **A front door, not a plain rewrite, for `/api/v1/cloud/*`.** A
   rewrite in `next.config.ts` skips the site's code, so the cloud lanes in
   `lanes.ts` and every device check would have been written again in
   coere-v2. The route handler at `src/app/api/v1/cloud/[...path]` checks
   the device token, the frame cookie or the session, the account, the
   shared limits and the lane, the body's size, the rules' switches and the
   minimum version. It passes the call to apps/cloud signed with the
   service credential over the method, path, account and body, with no
   token and no cookie, so apps/cloud checks one MAC and never holds a
   device token. It costs one more function hop in region. `/app-assets/*`
   is public and hashed, so it stays a rewrite.
2. **The site answers `/rules`, `/app/ticket` and `/app/session`.** The
   tickets, sessions and the cookie belong to this origin and its tables.
   The rules come from apps/cloud, held a minute per instance, served as
   published; the site reads only their seq, `minVersion` and switches,
   since it cannot check the signature. A document there can only turn
   things off here; the extension still refuses one that is not signed.
3. **Page calls must come from this origin.** `coere_app` is
   `SameSite=None`, so a page call needs an `Origin` of this site or
   `Sec-Fetch-Site: same-origin`. The cookie is also `Partitioned`, so it
   lives only in the extension page's partition.
4. **The service path is for the two AI routes alone.** The gate takes it
   only when the route asks (`service: { body }`), since the MAC needs the
   body's bytes. It skips the per address limit, because every cloud call
   comes from a few of Vercel's addresses; the account's limits, the lanes
   (keyed by the account) and every spend rule hold. A site with no secret
   answers 503, so the cloud waits instead of taking the account as signed
   out.
5. **Keyed calls of the cloud get their own table.** `call_replay` is keyed
   by the device and the cloud has none, so migration 17 gained section
   T11, `cloud_call_replay`, keyed by the account, with 4,096 rows an
   account, since a build runs up to 100 calls at once.
6. **Only shell pages may be framed, and only by Coere's extensions.**
   `/dashboard` and `/welcome` with `?shell=ext` or `?shell=popup` answer
   `frame-ancestors 'self'` and each id in COERE_EXTENSION_IDS, with no
   X-Frame-Options, which cannot name an extension. In production an unset
   list lets none frame; outside it any extension may, as /connect allows.

## Thin v4 chats: migration 17's chat writes (2026-12-05)

Phase 1 lane C (coere-v2 `apps/cloud/src/chats`). Added to migration 17 as
section T12; the owner has not run file 17 yet, so it ships with it.

1. **Each chat write is one function.** apps/cloud reaches Postgres through
   PostgREST, one statement per call, so `cloud_chat_put` does the
   tombstone check, the compare and swap on `body_sha`, the plan's chat
   limit, the row, the search pieces and the library seq in one
   transaction, with the account's library row locked so one account's
   writes take turns. `cloud_chats_remove` deletes and tombstones the same
   way; `cloud_chat_heads` reads a batch's rows and tombstones at once.
2. **The key's hash is made in the database.** A caller cannot file a chat
   under another hash, and a tombstone is written for every chat key a
   delete names, held or not, as the extension keeps every deleted chat
   out of later captures.
3. **Two hashes on a row.** `body_sha` is the upload's hash with the chat's
   fields, which answers `skip`, so a rename still lands. The new
   `text_sha` is the rendered text file's, the hash the memory planner
   compares, and `text_bytes` its size, which the planner weighs a chat by.
4. **The plan limit counts the gzip bodies only,** and a chat that shrinks
   is always taken, so a full account can still save smaller copies.
5. **Library search is full text for now.** `cloud_chat_search` ranks the
   best piece of each chat with `ts_rank` and counts matches up to 2,000;
   vectors are stored where pgvector is on and join the rank in Phase 2.
   `cloud_chat_stats` gives the Library's totals.

## Thin v4 importing and Recall: migration 17's section T13 (2026-12-05)

Phase 2 lane G (coere-v2 `apps/cloud/src/context` and `src/recall`).
Added to migration 17 as section T13; the owner has not run file 17 yet,
so it ships with it.

1. **Receipts live in a table as well as in memory.** A `/context` answer
   is named by a receipt, and the send after it needs the AI and the lines
   each offered memory stood for, which the strip does not send back. The
   function instance that answered keeps them in memory; a send that
   reaches another instance reads `cloud_context_receipts`, written after
   the answer went so the strip never waits on it. A row holds ids and
   hashes only, never the draft or a line's text, under the SHA-256 of
   the receipt, and lives 10 minutes.
2. **A send during a build waits in `cloud_context_sends`.** A build step
   holds the account for minutes and a page's write meets a held lease,
   so a send then is queued and the next writer records it: the next
   send, or the step itself. At most 200 an account, a day at most. It
   holds ids, versions, counts and the block that went, which Statistics
   counts and drops.
3. **Recall's vectors.** `cloud_chunks_unembedded` and `cloud_chunks_embed`
   fill the pieces' vectors in a background pass, and `cloud_chat_near`
   gives the nearest piece of each chat to a query, which the cloud joins
   to the full text rank. It scans the account's own pieces exactly: the
   shared HNSW index ranks every account's pieces before the account
   filter, which would lose most of one account's. Where pgvector is off
   all three answer nothing.

## Thin v4 rules publishing: the admin's Publish rules button (2026-12-05)

1. **Publishing happens in coere-v2's CI, not here.** The signing key lives
   only in GitHub Actions (coere-v2 docs/design/v4-thin.md 6.2), so the
   site cannot sign and never holds a key. The Dev page's **Publish rules**
   button makes this browser's Coere fetch the rules now
   (`coere.rules.refresh`); every other Coere takes them on its next call to
   coere.ai, whose answers name the newest seq. The page also says what
   `/api/v1/cloud/rules` serves, read through the front door like any
   extension reads it.
2. **On /admin/dev, not under /dashboard.** The admin lives under `/admin`.
   The extension's thin bridge now allows `coere.rules.refresh` from
   `/admin` and below (coere-v2 `lib/bridge-cloud.ts`, a place of thin's
   own, so v4's bridge does not change). The message only makes the
   extension fetch the public rules, and the pages behind `/admin` check
   the admin on the server.

## Thin v4 page hosts: the web Console on /dashboard and /welcome (2026-12-05)

1. **Who gets the web Console.** A thin v4 shell's frame (`?shell=ext` or
   `?shell=popup`) and `/dashboard/popup` always; every other dashboard
   and welcome address only while `COERE_WEB_CONSOLE` is `1`. Today's v4
   build still frames its own Console at `/dashboard` until thin v4 ships,
   and the site cannot tell the two builds apart on the server, so the
   switch is the owner's at Phase 3.
2. **A bare document from a route handler, reached by a rewrite.** The
   `(app)` layout brings the site's Tailwind sheet, whose reset changes
   the Console's margins and boxes, and the web build was matched to the
   extension on a bare page. So the proxy rewrites a web Console request
   to `src/app/web-console`, which answers that bare page with the nonce
   policy, and answers 404 by its own name.
3. **The build comes from apps/cloud.** The site reads apps/cloud's
   `/app-assets/manifest.json` on the server, keeps it 30 seconds and
   keeps the last good one on a failed read, and the browser loads the
   files through the `/app-assets/*` rewrite. A Console fix then needs an
   apps/cloud deploy only, and this repository holds no copy of
   coere-v2's build.
4. **The account rows take the page session.** `/api/v1/account`,
   `/devices`, `/memory` and `/org/*` take a thin frame's `coere_app`
   cookie or the site's session when no bearer token comes, from this
   site's pages only (`src/lib/v1/page-auth.ts`). The cookie stands for a
   device token, so every `web_session` refusal holds for it. A page
   signed in on the site has no device: the account's `device` is null.

## Thin v4 admin: the Builds tab, the cloud's security events and Reset memory (2026-12-05)

Phase 2 lane I (coere-v2 docs/design/v4-thin.md 8.8, 11, 12). Added to
migration 17 as section T15; the owner has not run file 17 yet, so it
ships with it.

1. **Builds is a tab of Dev, not a page.** The design names the Dev page,
   and a build's failure is a developer's question, as a browser error is.
   The tab is kept in the address (`?tab=builds`), like Email's. A jump
   from Spotlight or the assistant to an anchor on a tab that is not open
   tells the page first (`wantedAnchor`, `admin-jump-wanted` in
   `src/admin/metrics/jump.ts`), since a jump does not set the hash.
2. **The tab reads three functions, not the tables.** `admin_build_runs`
   adds each run's steps and its events by class in one call, so a list of
   300 runs is one round trip; `admin_build_run` groups one run's events by
   job kind, stage, class and stop reason, with the statuses and output
   tokens, which is what tells "every extraction ended max_tokens at the
   cap" apart from "every answer failed validation". Counts and classes
   only, since the tables hold no text.
3. **Saved nothing waits for the run to end.** A run still going may yet
   save, so only an ended run that cost money and added no memory is red
   and counts on the tile.
4. **The cloud's rate limits get their own kind.** The front door wrote
   `rate_limited` for a refused cloud call; it now writes
   `cloud_rate_limited`, so the console tells the cloud's limits from the
   sign in and AI limits.
5. **Bulk reads are marks, never refusals.** A body read (`/transfer`, or
   `/app/call` with `getConversation`, `getRawJson`, `passage` or
   `memory.quote`) counts in two shared limiter windows a UTC day, per
   account (2,000) and for every account (50,000). Only the read that
   passes a bound writes `cloud_bulk_read`, so a scrape writes one row a
   window. Search, Recall and importing answer snippets and memory, not
   bodies, so they do not count. Refusing would break a person reading
   their own Library; the event is for the operator to look at.
6. **A frame session keeps its address as the log's keyed hash.**
   `app_sessions.ip_hash` and `cloud_frame_session_note` answer whether a
   device's new session came from an address none of its live sessions
   came from; the event is written after the answer goes out.
7. **`rules_refused` is counted from the error reports**, as the design
   says: thin v4's worker warns `Coere rules refused: <reason>` (never for
   being offline), and `POST /api/dev-errors` writes one event an hour per
   account and reason for an extension batch. A site page cannot report
   one. Anyone can forge a report, so the kind is not suspicious and has
   no block rule.
8. **Reset memory covers thin v4 in the same transaction.** T15c replaces
   file 16's `reset_account_memory` with the same steps plus: the live
   memory row, the cloud's keyed calls, a page's memory writes waiting
   for a step and importing's waiting sends and receipts go, an active
   run stops with `memory_reset` and its finish counted as seen, and the lease ends with
   a new fence. Past runs stay, so the Builds tab keeps their history;
   Reset everything still deletes them. The action also removes
   `memory/<id>/live/`. File 17 now replaces one existing function, which
   its header says.

## Thin v4 Phase 3: the walkthrough and the front door's origin check (2026-12-06)

1. **A page call behind a proxy.** Next builds a route's URL from the
   server's own address unless the host is trusted, so behind any proxy
   but Vercel's a page's POST never matched its Origin and the front door
   answered `signed_out`. The check now also takes an Origin equal to the
   https host the browser asked for (the forwarded host, else Host): a page
   on another site can send neither for a request that carries the cookie.
2. **The walkthrough runs the real pieces.** `scripts/e2e/thin-v4.mjs`
   drives the fake thin extension against apps/cloud's built app and this
   site on next dev, with the site's own Claude and Jev proxies and only
   their last hop fake (a `--import` loaded into the site's process), so
   the gate, holds, metering and call replay are the ones that ship.
3. **The privacy page describes thin v4.** The Memory backup controls stay
   on the account page and are explained as being for a copy earlier test
   builds uploaded; thin v4 keeps memory on coere.ai whatever they say.

## Thin v4 on one Vercel project (2026-12-06)

The owner's rule: no second Vercel project. coere-v2's apps/cloud is
vendored in `vendor/coere-cloud` by `npm run sync:cloud` (committed, with
`VERSION`), its web build in `public/app-assets`, and the cloud front door
calls it in process after every check it made before. It is loaded by its
file address outside webpack, so `node:sqlite` resolves in Node and the
site hands it `after`. `COERE_CLOUD_ORIGIN` is for a local apps/cloud only;
`COERE_SERVICE_SECRET` and `COERE_CLOUD_TICK_SECRET` live on this project.

## Thin v4's first build saved no memories in the walkthrough (2026-12-06)

The walkthrough's first build read 40 chats and saved nothing: the fake
sites' stub payload reached coere.ai as a raw body no reader parses, so
every chat had no messages (fake only, fixed in coere-v2's fake build), and
Maya's seeded admin build made her uploads start update runs (the
walkthrough removes her seeded runs). Two real faults, fixed in coere-v2
and vendored: a first run ended with the chats it had while Extract all
was still uploading, and no finish screen opened after onboarding on
coere.ai. Found next and real here: `cloud_chat_search` matched only the
chats' text, so Search chats missed a chat by its title, which the
extension's own search weighs above the text. It now matches titles too
(file 17; run it again, it is safe to). See coere-v2
`docs/design/v4-thin.md` 13.10.

## Continue with Google and profile pictures (2026-12-06)

Google sign in uses Supabase Auth's Google provider behind `GOOGLE_AUTH=1`,
so nothing changes until the owner turns the provider on. Supabase makes
the Google user before the site sees it, so the sign up rule runs in
`/auth/callback` (`src/lib/auth/google-steps.ts`): an existing account
signs in, with Supabase's automatic linking, which needs a verified email
on both sides; a new email stays only with an installed Coere, a live
invite or an approved access request, and is otherwise deleted at once and
sent to Request access filled with the Google name and email. This needs
Supabase's Allow new users to sign up on, which was off. Confirm email
stays on, so a password sign up sent straight to Supabase cannot sign in.
A Google user made straight through Supabase, around the site's callback,
would stay until someone deletes it; it has no username. The Before User
Created hook below closes that.

Pictures are only the address Google gives, in `profiles.avatar_url`
(file 19), only from `lh3.googleusercontent.com`, written only by the
server. Pages show a plain `img` with a set size and no referrer, not
next/image, so next.config gains no image domain; the pages' CSP allows
that one host. Admin reads add the pictures with one extra profiles read
beside each existing read, so no admin SQL function changes shape.
## Up to 3 accounts per browser, freed by a deletion and by a lift (2026-12-06)

The owner deleted their only account and could not sign up again from the
same browser: `device_sign_ups` kept the device marked after its account
was gone (on purpose until now), and the Security page's device lift was a
form defaulting to an address, with no Lift on the refused event and none
in the terminal. Now sign up needs email verification, so a browser may
have up to 3 live accounts (`site_settings` `sign_up.device_accounts`,
default 3). `device_sign_up_accounts` records which account each browser
made and cascades from `auth.users`, so every way of deleting an account
frees its place; the device row goes at 0. `security_lift` of a device
deletes the row. A refused sign up's event has a Lift, and the terminal has
`unblock device <id>`. Migration `20261216000000_device_accounts.sql`
(file 20) must run on the live database.

## The cloud front door says why it answers 503 (2026-12-06)

On the live site every `/app/call`, `/build` and `/state` answered 503 with
nothing in the logs, so onboarding could not save and Home was empty. The
cause was the deployment's `COERE_SERVICE_SECRET`: the running functions
cannot use it (unset for Production at run time, or not 32+ bytes of
unpadded base64url), so the door refused to forward and apps/cloud in the
same process would have refused too. The proxy's own path proved it: a
probe with a service header logged "a service credential came but
COERE_SERVICE_SECRET is not set". The fix is the variable (set it with
`openssl rand -base64 32 | tr '+/' '-_' | tr -d '='` for Production, then
redeploy). The door now writes one line, at most once a minute per kind,
whenever it answers 503 past every check: no apps/cloud, a refused secret
(named in words, never shown), a throw from apps/cloud, or a redirect.

## Before User Created hook for Google sign ups (2026-12-06)

`public.hook_before_user_created` (file 21,
`20261217000000_google_sign_up_hook.sql`) runs inside Supabase Auth before
any user is made. Email sign ups pass, since the site gates them on the
server. A Google user passes only with an approved access request for its
email, or with a sign up pass the site wrote just before it sent the
person to Google, once its own gate passed (an installed Coere or a live
invite). Any other provider is refused with the hook's 403 error shape.

The pass is keyed by the sha256 of the request's address, not the email
the brief suggested: the site does not know the Google email until Google
answers, and Supabase gives the hook the caller's IP address in its
metadata. A pass lives 10 minutes and is used once. When the browser
reaches Vercel and Supabase from different addresses (IPv4 and IPv6, or a
switching mobile network) the hook refuses and the person sees the usual
"could not finish" line; that fails closed. Invites are not tied to an
email, so a live invite works only through the pass. The callback's own
checks in `google-steps.ts` stay as they were.

## The admin panel takes backbond's layout, and payments get a place (2026-12-06)

The owner found backbond's admin easier to read. The panel keeps its dark
tokens and its pages, and takes backbond's parts in the shared components
so every page follows at once: small capital labels, capsule switches,
rows that open in place with a plus and minus, framed folds, inline chart
shape icons, and cost marks. The year heat grid and the peak heat grid
became bar charts, since a shade of blue per day was hard to read. Users
rows open in place instead of only leading to the account's page, which
stays one click away. There is no billing, so payments and subscriptions
get their own server only tables now (file 22,
`20261217100000_billing.sql`) and every read treats a missing table as
"not yet", so the pages show $0 before and after it runs until billing
writes there. A payment outlives its account with no account named, as
the books need it. docs/admin.md 16 has the rest.

## The plans are Free, Premium, Ultra and Team (2026-12-06)

The owner's decision. Monthly AI limits: Free $5, Premium $10 (down from
$100), Ultra $100 (new, with Premium's other limits) and Team $10 for each
member's own account. Prices stay $0, as there is no billing. Plus goes:
the live database had no account on it, and file 23
(`20261217200000_plans_ultra.sql`) moves anything still on it to Free,
then deletes the row. Only the old $100 seed values change, so an
operator's later edit survives a rerun. Invites offer Premium or Ultra,
and a raised ceiling still runs $10.01 to $100. Ultra takes Plus's place
among the paid plans whose prompt check only reports.

## Every Coere error reaches the Dev page (2026-12-06)

The owner saw 503s from `/api/v1/cloud/app/call` and `/build` in the
browser that the Dev page never showed. Now a 5xx from the site's own
`/api/` routes is an error, named by method, route and status and grouped
by them: coere.ai's pages wrap their own fetch, and the web Console wraps
its own API client (coere-v2 `console/web/report.ts`), never a third
party site's fetch. The server writes its own errors with source server
(file 24, `20261217300000_dev_errors_server.sql`): a throw caught by
`onRequestError`, the front door's 5xx with its reason, and a failed
build step that apps/cloud hands to the site. Same scrub, folded once a
minute a fault, 30 rows a minute an instance. A Vercel timeout cannot be
caught in the function; the browser's 504 report stands for it.
