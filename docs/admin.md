# The admin panel's keyboard tools

Four tools sit over every signed in page of `/admin`: Spotlight, the AI
assistant, a terminal and a quick security panel. All of them only read
and change what the panel's own pages already read and change. The pages
themselves are described in docs/accounts.md section 9 and
docs/security.md section 5.

## 1. Keys

| Key | What it does |
|---|---|
| `Cmd+I` on a Mac, `Ctrl+I` elsewhere, or `/` | Opens Spotlight (section 9). |
| `Cmd+U` on a Mac, `Ctrl+U` elsewhere, or `a` | Opens or closes the assistant (section 10). |
| `t` | Opens the terminal. |
| `s` | Opens the quick security panel. |
| `?` | Shows the list of keys. |
| `Esc` | Closes whichever is open. |

A key counts only when the person is not typing: never while the focus is
in a text field, a text area, a select or anything editable, never as a
held key repeats, and never while a dialog is open. A single key never
counts with Ctrl, Cmd or Alt held. The two combinations count only with
the platform's own command key (Cmd on a Mac, Ctrl elsewhere) and without
Shift or Alt, so Ctrl+U in the terminal still deletes to the caret and
Cmd+Shift+I still opens the browser's tools. Inside Spotlight, Cmd+I
closes it; inside the assistant, Cmd+U closes it. The rules are
`src/admin/tools/hotkeys.ts`.

The combinations are caught before the page sees them and cancelled
(`preventDefault`). Ctrl+U is View Source in Chrome, Edge and Firefox on
Windows and Linux, and none of them reserve it, so the page's cancel wins
and the assistant opens instead (checked in Chromium with Playwright: the
event arrives and is cancelled). Cmd+U and Cmd+I are not bound in Chrome
on a Mac; Safari binds Cmd+I to mailing the page and lets a page cancel
it, as web editors do with Cmd+S. Where a browser keeps a combination for
itself all the same, the fallbacks are the single keys `/` and `a`, and
the **Search** and **Assistant** buttons.

By mouse, the sidebar's foot has **Search** and **Assistant**, then
**Terminal**, **Security** and **Keys**, each with its key beside it,
above Sign out. On a phone the top bar has Search, Ask (the assistant),
Terminal and Security.

Every tool loads on first use (`next/dynamic`), so no admin page grows
until a key opens one. Spotlight, the terminal, the quick security panel
and the keys list are dialogs with a label. Focus stays inside each while
it is open and goes back to where it was when it closes, unless Spotlight
jumped to a spot, which takes the focus. The page behind does not scroll.
The assistant is a sidebar beside the page, not a dialog.

## 2. The terminal

A dark full screen dialog on a phone, a large window on a wide screen, in
Geist Mono. The prompt is `admin@coere:~$` with a blinking block caret
(steady when the system asks for less motion).

| Key | What it does |
|---|---|
| Enter | Runs the line. |
| Tab | Completes a command, a subcommand, a flag or a flag's value. With more than one choice it completes as far as they agree. |
| Tab Tab | Lists the choices, in columns, as a shell does. |
| Up, Down | Walk the history. |
| Ctrl+L | Clears the screen (`clear` does too). |
| Ctrl+C | Drops the line, answers no to a question, or stops waiting for a command. A change the server already started may still finish. With text picked, it copies. |
| Ctrl+U | Deletes up to the caret. |
| Esc | Closes (`exit` does too). |

The scrollback (up to 2,000 lines) and the history (up to 200 lines) last
for the page's session: closing and opening again, or moving between admin
pages, keeps them. Nothing is stored in the browser.

The output is a log region that a screen reader reads politely. Tables
keep their lines and scroll sideways on a narrow screen; every other line
wraps at the edge.

### 2.1 Words, flags and quotes

Words are split as a shell splits them. Single quotes keep everything
inside; double quotes let a backslash escape a quote; outside quotes a
backslash keeps the next character. Flags are `--name value` or
`--name=value`. Every list takes `--limit n` (20 unless set, at most 500),
`--page n` and `--json`, which prints the raw answer. A table ends with a
line such as `Rows 1 to 20 of 45. Page 1 of 3: --page 2 for more.` Errors
read plainly, with the usage to try.

Times are in the viewer's own time zone, written `2026-12-04 14:03`.

### 2.2 Asking first

Every command that changes something prints exactly what will change,
then asks `Are you sure? [y/N]`. Only `y` or `yes` runs it. `users delete`
names the account in its question: `Delete <username>? [y/N]`. Enter on its
own, any other answer, Ctrl+C and Esc cancel, and the terminal says
`Cancelled. Nothing changed.`

### 2.3 The commands

`ls` and `help` list every command with one line each. `help <command>`
gives its usage and flags, and marks what asks first.

| Command | What it does | Reads or calls |
|---|---|---|
| `ls`, `help [command]` | The commands, or one command's usage. | Nothing |
| `users [list] [--sort joined\|last_active\|spend\|chats\|tokens] [--window all\|30d]` | Accounts with plan, status, joined, last seen, devices and this month's cost, and the counts above the Users table. | `GET /api/admin/users` |
| `users search <query>`, `users <query>` | Accounts by email, name, username, id or IP address (section 4), with plan, joined, last seen, devices and last address. For an address, its block state and its events. | `GET /api/admin/lookup` |
| `users show <email\|id\|username>` | One account: plan and any free plan, status, organization, dates, devices, last address and its blocks, spend, tokens saved, memory, credit. | `GET /api/admin/lookup`, `GET /api/admin/users/<id>` |
| `users plan <who> <plan>` | Moves an account to a plan. Asks first. | `setPlan` |
| `users revoke-devices <who>` | Disconnects every Coere browser of an account. Asks first. | `revokeAllDevices` |
| `users delete <username\|email\|id>` | Deletes an account for good (section 5). Prints what goes, then asks `Delete <username>? [y/N]`. | `GET /api/admin/users/<id>/deletion`, `deleteAccount` |
| `emails [list\|problems\|setup] [--days n]` | The email log: the newest messages, the ones that bounced or failed, or how the site sends email. | `GET /api/admin/email` |
| `orgs [list]`, `orgs show <name\|slug\|id>` | Organizations with plan and totals, or one with its members. | `GET /api/admin/organizations`, `GET /api/admin/organizations/<id>` |
| `interested [developers\|connect\|teams]` | The waitlist and the interest lists, with each list's count. | `GET /api/admin/interested` |
| `invites [list]` | Every invite with its status, who claimed it (`no`, or the first account and its day, with `+n` for more), plan, uses, opens and dates. Never a link or a code. | `GET /api/admin/custom` |
| `invites new <name> [--note] [--company] [--plan premium\|plus] [--months n \| --until yyyy-mm-dd] [--ceiling dollars] [--link-days n] [--uses n] [--admin-note] [--lang en\|es\|fr\|nl\|ja]` | Makes a personal invite link with the Custom page's fields, and prints the link once. Asks first. | `createInvite` |
| `invites link <id>` | Prints one invite's link to copy. | `GET /api/admin/custom` |
| `invites revoke <id>` | Ends an invite link. A plan it gave stays. Asks first. | `revokeInvite` |
| `referrals [list] [--status ...]` | Referrals, newest first. | `GET /api/admin/growth/referrals` |
| `referrals void <id> [--note]`, `referrals restore <id>` | Voids a referral (credit it paid is taken back) or restores a voided or blocked one. Asks first. | `voidReferral`, `restoreReferral` |
| `security [events] [--kind kind]` | The newest 200 security events. | `GET /api/admin/security` |
| `security probes` | Scanner probes, suspicious and blocked requests among them. | `GET /api/admin/security` |
| `security ips` | The last 30 days' addresses, most suspicious first. | `GET /api/admin/security` |
| `security summary [--days n]` | Counts by kind. | `GET /api/admin/security` |
| `blocks [--all]` | Live address and network blocks, or with the ones that ended. | `GET /api/admin/security` |
| `block ip <address>`, `block net <address/bits>` `[--for 1h\|1d\|7d\|30d\|forever] [--reason text]` | Blocks an address or a network from the whole site, a day unless set. A network is no wider than /8 (IPv4) or /32 (IPv6). Asks first. | `blockAddress` |
| `block email <email>`, `block user <id\|username\|email>` | Suspends the account. Its devices stop working at their next request. Asks first. | `setStatus` |
| `unblock ip\|net\|email\|user <target>` | Lifts the block on exactly that address or network, or restores the account. Asks first. | `unblockAddress`, `setStatus` |
| `spend [today\|month]` | AI spend today (UTC) and this month, by model, with the totals. | `GET /api/admin/cost` |
| `limits [show]` | The monthly ceiling every account has, who reached it, each plan's limits and the accounts with their own. | `GET /api/admin/limits` |
| `limits set <dollars>` | Sets the monthly ceiling. Asks first, showing the old and the new. | `setSpendCeiling` |
| `lock` | Whether invite only is on (new accounts need a personal invite link), and since when. | `GET /api/admin/invite-lock` |
| `lock on`, `lock off` | Turns invite only on or off. Existing accounts are never affected. Asks first. | `setInviteLock` |
| `stats` | The product's running totals. | `GET /api/admin/statistics` |
| `export all pdf\|xlsx [--range ...]` | Downloads everything every admin page shows for the range, every table in full, as a PDF or a spreadsheet (section 7). | `GET /api/admin/export` |
| `export pdf\|xlsx [--range ...] [--page <page>]` | The same for one page, or every page. | `GET /api/admin/export` |
| `growth [--range 7d\|30d\|90d\|12m\|all]` | The Growth page's headline figures. | `GET /api/admin/growth` |
| `retention [--range ...]` | The Retention page's headline figures. | `GET /api/admin/retention` |
| `database` | Tables by size, with Row Level Security and policies. | `GET /api/admin/database` |
| `launch` | Each product's launch moment. | `GET /api/admin/launch` |
| `whoami` | That this is the admin session, when it ends and the address it comes from. | `GET /api/admin/session` |
| `clear`, `exit` | Clear the screen, close. | Nothing |

`block` and `unblock` also take a bare target and tell what it is: an
address, `address/bits` for a network, anything with `@` for an email,
anything else for an account. An account is named by id, by its full
email or by its exact username; when a name matches several accounts the
terminal lists them and changes nothing. An address covered only by a
wider block is not unblocked by `unblock ip`: the terminal names the block
that covers it.

There is no email block list: a blocked email is the account that uses
it, suspended. The Security console blocks addresses and networks only.

Left out on purpose: setting a password or a username (the password would
sit in the scrollback and the history), each plan's limits and an
account's own limits, organizations' members and settings, launch moments,
and lifts from the sign up limits. Those stay on their pages.

## 3. The quick security panel

A command palette. Type an email, a name, a username, an account id or an
IP address. Each result shows the plan, the day it joined, when it was
last seen, its live devices, whether it is blocked, and the last address
the security log kept for it, marked when a block covers it. An address
also gets a row of its own with its events and its block state.

The arrow keys move through the results and Enter opens what can be done:

- Block or unblock the account (suspend or restore).
- Block the account's last address, or its network (the /24 of an IPv4
  address, the /64 of an IPv6 one).
- Lift any block that covers that address.
- Open the account's panel.
- Delete the account: the panel shows what goes and asks first, with
  Cancel focused, as the account page does (section 5).

For an address: block it, block its network, or lift a block on it.

Every block and unblock asks first, in the panel, with Cancel focused. `y`
goes ahead and `n` cancels. A block's length is picked there: an hour, a
day (the default), 7 days, 30 days or until lifted. After a change the
panel reads the result again, so it shows what the server now holds.
Backspace or Left goes back to the results; Esc closes.

## 4. On the server

Nothing in either tool reaches the database itself.

- **Reads** go to the admin data routes the pages read. Each checks the
  admin session (`adminRoute`), answers a bare 404 without it, and logs a
  failure's code only.
- **Changes** go through the pages' own server actions (`adminAction`):
  each checks the admin session again, counts against the admin write
  limit (and the console's tighter one for blocks and the ceiling), and
  logs as it does on its page (invite only and the ceiling also count
  against the console's tighter limit). A block or an unblock writes `ip_blocked`
  or `ip_unblocked` from the database functions; revoking devices writes
  `device_revoked`; deleting an account writes `account_deleted` (section 5). Suspending, plans, invites, referrals and the ceiling
  write what their pages write.

Three small routes serve the tools alone or with one page:

- `GET /api/admin/lookup?q=` (`src/lib/admin/lookup.ts`) finds up to 20
  accounts. An id matches exactly. An IP address finds the accounts the
  security log saw at it in the last 30 days. Anything with `@` matches
  part of a real email; placeholder addresses never match and are never
  shown. Anything else matches the start of a username, part of a display
  name, or the start of an email. For each account it reads the live
  devices, the newest address the log kept (under 30 days old, the same
  window the console reads addresses in), and the live blocks covering
  it: every manual block and the live automatic ones, as
  `active_ip_blocks()` reads them. Every read is bounded.
- `GET /api/admin/invite-lock` answers `lock` and the invite only switch
  on Custom and Launch: on or off, when it last changed, and whether it
  was ever saved (`docs/accounts.md` 3.1.5).
- `GET /api/admin/session` answers `whoami`: when the session ends and the
  caller's address. It never answers the configured username, which is
  half of the sign in.

The admin route test (`src/lib/admin/admin-routes.test.ts`) walks every
route, so both are held to the 404 without a session.

## 5. Deleting an account

An admin deletes an account from three places, all through one server
action:

- the account's page, `/admin/users/<id>`: the Delete account card;
- the terminal: `users delete <username|email|id>`;
- the quick security panel: Delete the account.

Each first reads `GET /api/admin/users/<id>/deletion`, which answers what
goes (one short line each) and whether the deletion would be refused. The
page opens a confirm dialog titled `Delete <username>?` with those lines,
Cancel focused and a Delete account button; Esc or Cancel closes it. The
quick security panel asks the same way (`y` goes ahead, `n` cancels). The
terminal asks `Delete <username>? [y/N]` like every other change. Nothing
is typed out. The action itself runs only with `confirm: true`.

The deletion is the self service one, `deleteAccount` in
`src/lib/account/delete-account.ts`, so an admin delete and a person's own
Delete account leave the same state: the person leaves their organization
and their part of its graph goes, the memory backup goes off, every device
is revoked, the memory copy and every file in the folder go, then Supabase
Auth deletes the user and the foreign keys remove or detach the rest. Its
one rule applies too: the only admin of an organization is refused until
another member is made an admin.

The action counts against the console's tighter write limit
(`admin_security.ip`, 30 a minute) as well as the admin write limit. It
writes `account_deleted` at route `/admin`, with the reason `Deleted by an
admin: account <id>`; the row's time is when. Never the email. Retention
counts it as a deleted account, as it counts a self delete.

### 5.1 For the AI assistant

One server action, admin only:

```ts
import { deleteAccount } from "@/app/(app)/admin/users/actions";

// confirm must be true: the admin saw what goes and said yes.
const r = await deleteAccount({ userId, confirm: true });
// r: { ok: true, notice } | { ok: false, error }
```

From a client component, `ACTIONS.deleteAccount` in
`src/admin/tools/server.ts` is the same action with a network failure read
as `{ ok: false }`. Before calling it, read
`GET /api/admin/users/<id>/deletion` (`DeletionPreview` in
`src/lib/admin/account-deletion.ts`), show its `lines` to the admin and
send `confirm: true` only after the admin's own yes (the assistant's
approval card's Allow). Never confirm for the admin.

## 6. Short pages, definitions on the label

The admin pages state figures and little else. A page has at most one
short line under its title, a tile at most a few words under its figure,
and no paragraph under a chart or a section; a chart keeps one line only
where it states the figures. An empty chart or table says `Not yet.` or
`None in this range.`

What each figure means lives in one place, the admin registry
(`src/admin/metrics/registry.ts`), which Spotlight and the assistant also
read. A tile, a section and a card find their definition there by the
anchor they already carry (`anchorId` in `src/admin/metrics/anchor.ts`),
and show it in a small popover on the label when it is hovered or
focused (`MetricLabel` in `src/admin/metrics/metric-label.tsx`). The label
is focusable and names the popover as its description, so a keyboard and
a screen reader get the same words. A label on a page that is not a
registry page (an account's own page) passes its definition by id with
`definitionOf`. To change what a figure means, change its entry; the
page, the exports and Spotlight follow.

## 7. Exporting the metrics

**Export everything** is the full record of the admin panel for a range:
every figure every admin page shows, every chart as its full table (all
rows, never a sample), and every definition, as a PDF or a spreadsheet. It
is made to be read by a person or handed to an AI. Reach it from:

- **Export** on Statistics' header (also on Growth and Retention): a short
  menu with this page as PDF or as a spreadsheet, and Export everything as
  PDF or as a spreadsheet, all for the page's range;
- the terminal: `export all pdf|xlsx [--range 7d|30d|90d|12m|all]`, or
  `export pdf|xlsx [--range ...] [--page <page>]` for one page (every page
  unless told); it prints the file's name and size once the browser has
  it;
- Spotlight: Export everything as PDF or as a spreadsheet (the last 30
  days).

What is in it, page by page: Statistics (headline figures, trends by day,
the last year by day, peak times, what moved where, top accounts and
organizations), Analytics (headline, traffic by day and by hour today,
every page, referrers, devices, browsers, operating systems, countries,
clicks, links off the site), Users (counts, plans with how many accounts
each, sign ups by day, top accounts by AI spend by username), Organizations,
Interested (counts and joins by day only), Growth (every tile, every series
a row a bucket, sources and utm, the funnel, timings and their 12 buckets,
by AI site), Retention (every tile, the cohort grid as shares and as
counts, joins and leaves by week, the reasons people gave), Spending (the
month, cost per day, per model per day, by model, by kind, top accounts by
username), Limits (the settings and each plan's limits), Security (events
by kind, sign ins by day, the blocks the page lists), Email (counts, by
kind, by day) and Custom (invites by status and by plan).

How it reads, for an AI as much as a person:

- real, selectable text, never a picture of a table;
- a short machine readable summary first, one `key: value` a line, the
  unit in the key (`d1_retention_pct: 25.0`, `ai_spend_usd: 61.25`);
- the same headings throughout: `Page: Growth`, then each table as
  `Growth / Every series by day`, with a caption naming the page, the
  section, the period, the row count and the units;
- plain numbers (no thousands separators), units in the headers (`AI
  spend (USD)`, `D1 (%)`, `p50 (ms)`), ISO dates;
- a table wider than the page is split into parts that each repeat its
  first column;
- the definitions last, with every metric id of the admin registry.

The spreadsheet has the same content: an About sheet first (the summary
as key and value, the notes, and a contents list with each sheet's
caption), one sheet a table with a bold, frozen, filterable header row,
real dates and number formats, and a Definitions sheet last.

Both come from `GET /api/admin/export?format=pdf|xlsx&page=all|<page>&range=...`
(`adminRoute`: a bare 404 without the session, `no-store`, never indexed).
It reads with the pages' own readers (`src/lib/admin/export/load.ts`); a
page whose reader fails is left out with a note. The tables are built in
`tables.ts` and the model in `report.ts`, both pure and tested; `pdf.ts`
(pdfkit, MIT) and `xlsx.ts` (exceljs, MIT) draw them, loaded only in this
route as server external packages.

Each page keeps the period it can read: Growth, Retention, Statistics and
Spending's day tables the range; Analytics the range's days (at most 400);
Security and Email at most the last 90 days; Users, Organizations,
Interested, Limits and Custom as of now. Statistics has no all time range,
so all time reads its last 12 months. Spending's split by model covers the
page's nearest range (the last 30 days, or all time). The notes say each.

Never in a file: an email, an invite code, link or name, an IP address
beyond the blocks the Security page lists, or anything a person typed
(uninstall notes, invite notes). Accounts are named by username.

## 8. Files

| File | Holds |
|---|---|
| `src/admin/tools/admin-tools.tsx` | The keys, the mouse buttons, the keys list, and where the tools mount. |
| `src/admin/metrics/registry.ts`, `anchor.ts` | Every page, section, figure, chart, table, setting and action, with its anchor, kind, keywords, definition and live figure (section 9.1). |
| `src/admin/metrics/search.ts` | Spotlight's search, also the assistant's `search_admin`. Pure and tested. |
| `src/admin/metrics/readers.ts`, `range-memory.ts`, `jump.ts` | Live figures, each page's remembered range, and going to a spot and lighting it. |
| `src/admin/tools/spotlight.tsx` | Spotlight. |
| `src/admin/assistant/` | The sidebar: its state (`store.ts`), the panel, the safe Markdown, and what Allow runs (`run-approved.ts`). |
| `src/lib/admin/assistant/` | The route's side: the tools, the loop, the prompt, redaction, the conversation check, spend, and the model id (`model.ts`). |
| `src/app/api/admin/assistant/route.ts` | `POST /api/admin/assistant`. |
| `src/admin/tools/hotkeys.ts` | When a key counts. |
| `src/admin/tools/quick-security.tsx` | The quick security panel. |
| `src/admin/tools/server.ts` | The server actions both tools call, and the reader for the data routes. |
| `src/admin/terminal/terminal.tsx` | The terminal's screen and keys. |
| `src/admin/terminal/commands.ts` | Every command, subcommand and flag, read by the parser, completion, `ls` and `help`. |
| `src/admin/terminal/tokenize.ts`, `parse.ts`, `complete.ts`, `confirm.ts`, `table.ts` | Words, parsing, Tab completion, the confirmation step, tables and pages. Pure and tested. |
| `src/admin/terminal/run.ts` | What each command does, with the routes and actions handed in, so the tests drive it. |
| `src/lib/admin/account-deletion.ts` | The confirm word, the lines that say what a deletion removes, and the admin delete's steps. Pure and tested. |
| `src/lib/admin/deletion-preview.ts`, `src/app/api/admin/users/[id]/deletion/route.ts` | What deleting one account would remove. |
| `src/admin/users/delete-account.tsx` | The Delete account card on an account's page. |
| `src/admin/metrics/registry.ts`, `metric-label.tsx` | Every figure's definition, and the label that shows it on hover or focus. |
| `src/lib/admin/export/report.ts`, `tables.ts` | The export's model and every page's tables, built from the readers' answers. Pure and tested (`fixtures.ts`). |
| `src/lib/admin/export/xlsx.ts`, `pdf.ts`, `load.ts`, `src/app/api/admin/export/route.ts` | The two files, what they read, and the route. |
| `src/admin/export-links.tsx` | The Export menu on a page: this page or everything, PDF or spreadsheet. |

## 9. Spotlight

`Cmd+I` (`Ctrl+I` off a Mac, or `/`) opens a floating search bar in the
middle of the screen. Results change on every keystroke, grouped by the
page they are on. Each row says what the thing is called, what kind of
thing it is (page, section, figure, chart, table, setting or action), the
page it is on and, when it has one, its live figure. The lit row also
shows its short definition. Up and Down move, Enter goes, Esc closes.
Before anything is typed it lists every page and the tools.

It searches the registry (9.1) in the browser, so a keystroke costs no
network. Each word of the query must match somewhere: in the label (which
counts most), the keywords, the page's name or the definition. A word
matches exactly, by its start, inside a word, with one typo (two for a
word of seven letters or more), or by its letters in order. It also finds
accounts by username, name, email, id or address through
`GET /api/admin/lookup`, 250 ms after typing stops, and actions such as
"block an address", "make an invite" and "open terminal". An action with a
`download` (Export everything as PDF or as a spreadsheet) downloads the
file at once.

Going to a result opens its page with a client navigation, waits for the
spot to render (the pages load their data first, up to 12 seconds),
scrolls it into view and lights it with a calm outline in the brand blue
that fades once over about two seconds. With less motion asked for, it
does not scroll smoothly and the outline holds still, then goes. Each
page remembers the range picked on it for the page session
(`range-memory.ts`), so a jump lands on the range the admin chose last,
and live figures read that same range.

The field is a combobox with a listbox of options, grouped, and the lit
option is its active descendant.

### 9.1 The registry

`src/admin/metrics/registry.ts` is the one list of every admin page,
section, figure, chart, table, setting and action: id, label, page, path,
DOM anchor, kind, keywords, a short definition and, where there is one,
the live figure's reader, path and format. The pages' hover definitions
read it too. Kpi, KpiButton, Section and Card set their DOM id from their
own label (`anchor.ts`): `tile-` or `section-`, then the words before the
first comma or bracket, so "Cost per model, this month" is
`section-cost-per-model`. A title whose first words change passes its own
id. The registry test checks that ids and anchors are unique and that the
pages' source builds every anchor.

A live figure loads only when a row that shows it is on screen, through
the page's own admin data route at the page's range, once for every row
that shares it, and is kept for a minute.

## 10. The assistant

`Cmd+U` (`Ctrl+U` off a Mac, or `a`) opens a sidebar on the right of the
panel. It stays open, with its chat, while the admin moves between admin
pages, and the page makes room for it on a wide screen. Ask it about any
figure, where something is, or for a change. Answers stream in as Markdown
drawn as React elements: raw HTML shows as text, and a link to a place in
the panel is a button that goes there and lights the spot, as Spotlight
does. Links anywhere else show as plain text. Each answer has Copy, and
the header has Clear chat.

The chat lives only in the page's memory: it survives moving between admin
pages, is gone on reload, and is never kept in the browser's storage or on
the server.

### 10.1 On the server

`POST /api/admin/assistant` takes the whole conversation and streams back
one JSON event a line (`src/lib/admin/assistant/protocol.ts`). In order it
checks: the admin session (a bare 404 without it, as every admin route),
the caller's own origin, storage, `ANTHROPIC_API_KEY`, the admin write
limit (`admin_action.ip`) and its own, `admin_assistant.ip` (20 turns a
minute), then the conversation's shape and size.

It calls Claude through the official SDK (`@anthropic-ai/sdk`) with the
model in `src/lib/admin/assistant/model.ts`: `claude-sonnet-5-5`, adaptive
thinking at medium effort, streaming, and the API's default refusal
fallback. The loop is written out by hand: read tools run on the server
and the round goes again, up to six rounds a turn. The system prompt is
built once from the registry (every page and what it holds, with hrefs and
definitions) and never changes by the day or the request, so it and the
tools cache, and so does the conversation.

### 10.2 Tools

| Tool | What it does |
|---|---|
| `search_admin` | Searches the registry. |
| `read_figures` | Statistics, activity, Growth, Retention, Spending, Limits, the security summary, Email, Users, Organizations or Interested, through the pages' own loaders, at a range. Money comes back in dollars. |
| `lookup_accounts` | The lookup route's reader. |
| `list_invites`, `list_referrals`, `list_blocks`, `security_events` | The Custom, Growth and Security lists. |
| `open` | A link to a registry entry, a page or an account. |
| `delete_account`, `set_account_status`, `block_address`, `unblock_address`, `revoke_invite`, `void_referral`, `restore_referral`, `create_invite` | Changes. Each only makes a proposal (10.3). |

Each answer is compact JSON, capped in size and in list length, after
redaction (`redact.ts`): keys named like a secret, code or link are
dropped, invite and referral links lose their code, anything shaped like a
key or a token is replaced, and emails are hidden unless the tool was
called with `include_emails`, which the prompt allows only when the
admin's question is about an email address. Every tool input is checked
before use, since inputs stream unchecked.

### 10.3 Changes wait for Allow

An act tool changes nothing. The route works out exactly what would happen
(for a delete, from the deletion preview; for a block, the parsed address
and its length) and stops the turn with a proposal. The sidebar shows it
as a card with the account's username, the address or the invite, every
effect, and Allow and Deny. A delete asks the admin to type the account's
username first, as the account page does; the assistant never fills it in.

Only Allow runs the change, and it runs the panel's own server action from
the browser with the admin's session (`run-approved.ts`): `deleteAccount`,
`setStatus`, `blockAddress`, `unblockAddress`, `revokeInvite`,
`voidReferral`, `restoreReferral` or `createInvite`. Each checks the
session again, counts against the admin write limits and logs as it does
on its page. Deny runs nothing and tells the model the admin refused.
There is one card per change and no way to allow several at once; the
admin cannot ask something else while a card waits. Once every card of a
turn is chosen, the results go back together and the answer goes on. The
route logs each choice as the tool's name and allowed or denied, nothing
more. A new invite's link shows on its card to copy; the model is told
only that it was made.

### 10.4 Spend

Each call is metered through `record_usage` with no account and no device,
kind `message`, and a request id tagged `admin_assistant:`, so it counts in
the Spending page's totals, by day and by model. No SQL was added. Before
each call the route adds up this UTC month's tagged rows and holds them to
the site's monthly ceiling, the one every account has
(`spend.monthly_ceiling`, $10 unless changed on Limits): when the
assistant's own month reaches it, it says so and stops until the 1st. It
does not take a per call hold as the extension's calls do, because it has
no account to hold against; one turn can spend at most six calls of 16,000
output tokens, under a dollar.

### 10.5 What goes to Anthropic

The question, the conversation so far, and what the tools read: mostly
totals, and for an account its username, display name, plan, dates,
devices and last address, and its email only when asked. Never keys,
passwords, session cookies, invite codes or links, chats or memories.
Text people wrote (usernames, display names, invite names and notes,
goodbye notes, block reasons, email errors) is treated as data: the system
prompt says so, and the approval step is the real guard. The privacy page
says this under "What goes to coere.ai and on to Anthropic".
