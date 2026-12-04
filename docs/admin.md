# The admin panel's keyboard tools

Two tools sit over every signed in page of `/admin`: a terminal and a
quick security panel. Both only read and change what the panel's own
pages already read and change. The pages themselves are described in
docs/accounts.md section 9 and docs/security.md section 5.

## 1. Keys

| Key | What it does |
|---|---|
| `t` | Opens the terminal. |
| `s` | Opens the quick security panel. |
| `?` | Shows the list of keys. |
| `Esc` | Closes whichever is open. |

A key counts only when the person is not typing: never while the focus is
in a text field, a text area, a select or anything editable, never with
Ctrl, Cmd or Alt held, never as a held key repeats, and never while a
dialog is open. The rules are `src/admin/tools/hotkeys.ts`.

By mouse, the sidebar's foot has **Terminal**, **Security** and **Keys**,
each with its key beside it, above Sign out. On a phone the top bar has
Terminal and Security.

Both tools load on first use (`next/dynamic`), so no admin page grows
until a key opens one. Each is a dialog with a label. Focus stays inside
it while it is open and goes back to where it was when it closes. The
page behind does not scroll.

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
asks for the username typed out instead (section 5). Enter on its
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
| `users delete <username\|email\|id>` | Deletes an account for good (section 5). Prints what goes, then asks `Type the username to confirm:` and runs only on an exact match. | `GET /api/admin/users/<id>/deletion`, `deleteAccount` |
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
| `export pdf\|xlsx [--range ...] [--page all\|growth\|retention\|statistics]` | Downloads every metric of those pages as a PDF or a spreadsheet (section 7). | `GET /api/admin/export` |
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
- Delete the account: the panel shows what goes and asks for the username
  typed out, as the account page does (section 5).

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
goes (one short line each), the word to type and whether the deletion
would be refused. The admin types the account's username. An account with
no username takes its email, and one with neither takes its id. The button
reads Delete account and works only on an exact match; the terminal asks
`Type the username to confirm:` and runs only on an exact match. The server
checks the match again.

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

// confirm: the account's username, else its real email, else its id.
const r = await deleteAccount({ userId, confirm });
// r: { ok: true, notice } | { ok: false, error }
```

From a client component, `ACTIONS.deleteAccount` in
`src/admin/tools/server.ts` is the same action with a network failure read
as `{ ok: false }`. Before calling it, read
`GET /api/admin/users/<id>/deletion` (`DeletionPreview` in
`src/lib/admin/account-deletion.ts`), show its `lines` to the admin and
have them type `confirmWord`; `confirmMatches(typed, preview)` checks it
the way the server does. Never fill in the confirm for the admin.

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

Growth, Retention and Statistics each have **Export PDF** and **Export
spreadsheet** beside the range, for that page and that range. The
terminal's `export pdf|xlsx [--range 7d|30d|90d|12m|all] [--page
all|growth|retention|statistics]` makes the same files, every page unless
told; it prints the file's name and size once the browser has it.

Both come from `GET /api/admin/export?format=pdf|xlsx&page=...&range=...`
(`adminRoute`: a bare 404 without the session, `no-store`, never
indexed). It reads with the pages' own readers and builds one report
(`src/lib/admin/export/report.ts`, pure and tested), which two writers
draw:

- **The spreadsheet** (`xlsx.ts`, exceljs, MIT). An About sheet first: the
  range, when it was made (UTC), notes, then every definition of the pages
  in it. Then one sheet a table: each page's headline figures, the series
  behind each chart, sign ups by utm source, the funnel, timings, by AI
  site, cohorts, joins and leaves, uninstall reasons, activity by day,
  what moved where, and the top lists. Each sheet has a bold, frozen,
  filterable header row, real dates and number formats (counts, dollars,
  shares as percent).
- **The PDF** (`pdf.ts`, pdfkit, MIT), drawn on the server in the PDF's
  own Helvetica, so nothing is fetched: the Coere wordmark, the range and
  the time, each page's headline figures as tiles, every chart as a static
  chart on a light ground with a line that states its figures, the other
  tables as tables (40 rows and the columns that fit; the spreadsheet has
  all), and the definitions at the end. A4, with page numbers.

Both libraries load only in this route, on demand, as server external
packages (`next.config.ts`), so no page's bundle grows.

Aggregates only. No email is ever in an export; the top accounts are
named by username, as Statistics shows them. The goodbye page's free text
notes stay on Retention and are left out of the files. Statistics has no
all time range, so all time reads its last 12 months, and the report says
so. Cohorts cover 26 weeks.

## 8. Files

| File | Holds |
|---|---|
| `src/admin/tools/admin-tools.tsx` | The keys, the mouse buttons, the keys list, and where the two tools mount. |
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
| `src/lib/admin/export/report.ts` | The export's tables, built from the readers' answers. Pure and tested. |
| `src/lib/admin/export/xlsx.ts`, `pdf.ts`, `load.ts`, `src/app/api/admin/export/route.ts` | The two files, what they read, and the route. |
| `src/admin/export-links.tsx` | Export PDF and Export spreadsheet on a page. |
