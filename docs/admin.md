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

By mouse, the sidebar's foot has **Search**, **Assistant**, **Terminal**,
**Security**, **Keys** and **Sign out** as six even outlined buttons in two
columns, each with its line icon on the left (a magnifier, a sparkle, a
terminal prompt, a shield, a keyboard and the way out). Each button's
tooltip names its shortcut, and its label names it for a screen reader. On
a phone the top bar's second row has the section menu, then Search,
Assistant, Terminal and Security as icon buttons with their names.

The frame (the sidebar, the phone's top bar and the tools) is drawn once
by the admin layout, not by each page, so moving between admin pages keeps
the sidebar's scroll, the open assistant and every tool's state. On a
fresh load the page's row is scrolled into view when it sits outside the
sidebar's visible part.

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
| `memory reset <email\|id\|username>` | Resets an account's memory so its first build starts over (section 5.2). Prints the account and what goes and stays, then asks first. | `GET /api/admin/lookup`, `resetMemory` |
| `reset all <email\|id\|username>` | Resets an account completely, so it starts over like a fresh install (section 5.3). Prints the account and what goes and stays, then asks first. | `GET /api/admin/lookup`, `resetEverything` |
| `emails [list\|problems\|setup] [--days n]` | The email log: the newest messages, the ones that bounced or failed, or how the site sends email. | `GET /api/admin/email` |
| `orgs [list]`, `orgs show <name\|slug\|id>` | Organizations with plan and totals, or one with its members. | `GET /api/admin/organizations`, `GET /api/admin/organizations/<id>` |
| `interested [developers\|connect\|teams]` | The waitlist and the interest lists, with each list's count. | `GET /api/admin/interested` |
| `invites [list]` | Every invite with its status, who claimed it (`no`, or the first account and its day, with `+n` for more), plan, uses, opens and dates. Never a link or a code. | `GET /api/admin/custom` |
| `invites new <name> [--note] [--company] [--plan premium\|ultra] [--months n \| --until yyyy-mm-dd] [--ceiling dollars] [--link-days n] [--uses n] [--admin-note] [--lang en\|es\|fr\|nl\|ja]` | Makes a personal invite link with the Custom page's fields, and prints the link once. Asks first. | `createInvite` |
| `invites link <id>` | Prints one invite's link to copy. | `GET /api/admin/custom` |
| `invites revoke <id>` | Ends an invite link. A plan it gave stays. Asks first. | `revokeInvite` |
| `inbox [list] [--status open\|new\|read\|replied\|archived\|all]`, `inbox show <id>` | Contact requests, open unless set, or one printed whole. | `GET /api/admin/inbox` |
| `access [list] [--status pending\|approved\|declined\|all]` | Access requests, pending unless set. | `GET /api/admin/access` |
| `access approve <email\|id> [--months n]` | Approves: a personal Coere Premium invite, emailed. Again resends a live one. Asks first. | `approveAccess` |
| `access decline <email\|id> [--email]` | Declines; sends nothing unless `--email`. Asks first. | `declineAccess` |
| `hiring [--role ...] [--status ...]` | Job applications by role and status. | `GET /api/admin/hiring` |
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
| `unblock device <device id>` | Lets a browser refused for accounts per browser sign up again: lifts it for 7 days and clears its count of accounts. The id is in the refused sign up's event. Asks first. | `liftDevice` |
| `spend [today\|month]` | AI spend today (UTC) and this month, by model, with the totals. | `GET /api/admin/cost` |
| `limits [show]` | The monthly ceiling every account has, who reached it, each plan's limits and the accounts with their own. | `GET /api/admin/limits` |
| `limits set <dollars>` | Sets the monthly ceiling. Asks first, showing the old and the new. | `setSpendCeiling` |
| `lock` | Whether invite only is on (new accounts need a personal invite link), and since when. | `GET /api/admin/invite-lock` |
| `lock on`, `lock off` | Turns invite only on or off. Existing accounts are never affected. Asks first. | `setInviteLock` |
| `dev on <id\|username\|email>`, `dev off <...>` | Makes an account a developer account, or an ordinary one again (section 15). Asks first. | `setDeveloper` |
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

Deleting an account frees its place in its browser's accounts per browser
count (`device_sign_up_accounts` goes with the auth user), so that browser
may make another. Reset everything keeps the account and the count.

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

### 5.2 Resetting an account's memory

When a person's build breaks and they cannot start it again, an admin
resets that account's memory, so the first build starts over. Three
places, one server action, `resetMemory` in
`src/app/(app)/admin/users/actions.ts`:

- the account's page, under More actions: the Reset memory card;
- the terminal: `memory reset <email|id|username>`;
- the AI assistant: `reset_memory`, an approval card (section 10.3).

The card opens a plain confirm with Cancel focused and two lines
(`RESET_LINES` in `src/lib/admin/memory-reset.ts`): what goes (the memory
copy on coere.ai, its build checkpoints and the memory in their browser; a
running build stops; the free first build opens again) and what stays (the account, plan,
devices, saved chats, settings, spend and usage). The terminal prints the
account and the same lines and asks `Are you sure? [y/N]`. The assistant's
card names the account by username and masked email with the same lines.
The action runs only with `confirm: true`.

On the server, `reset_account_memory` (migration 16, section M) locks the
profile and, in one transaction, deletes the `memory_files` row and the
account's `call_replay` rows, gives the free first build again as
`reset_first_build` does, and sets `profiles.memory_reset_at` with no
applied time. File 17 (section T15c) widens it to thin v4 in the same
transaction: the `memory_stores` row, the `cloud_call_replay` rows and a
page's memory writes waiting for a step (`memory_page_calls`) and
importing's waiting sends and receipts go,
an active run stops with `stop_class` `memory_reset` and its finish
counted as seen, and `account_leases` moves its fence on and ends, so a
build step under way saves nothing more. Saved chats and past runs with
their steps and events stay. Then the action removes the Storage files
(the copy, its index, anything staged and `memory/<id>/live/`) and the
account's part of its organization's graph, and writes `admin_reset_memory` at route `/admin` with the reason
`Memory reset by an admin: account <id>`. Spend, usage, holds and batches
stay: they are money already spent or held. The account, its plan, devices,
settings and every other account stay too. A second reset within a minute
is refused, and the action counts against `admin_memory_reset.ip` (10 an
hour) as well as the admin write limit.

The extension reads `memoryResetAt` in `GET /api/v1/account` at its start,
every 30 minutes and before a push. When it is newer than the reset it
applied last, it stops the build, wipes its memory and build state, shows
the first run's Start again and says so with
`POST /api/v1/account/memory/reset` (docs/accounts.md 6.11, 8.12). Until it
does, the card reads `Memory reset, waiting for the extension`, and a
backup upload or commit is refused, so a push already under way never
stores the old memory again. Then it reads `Reset applied`. The page reads
the account again every minute.

### 5.3 Resetting everything of an account

The owner's ask of 2026-12-05: "admin should have a way to reset a user
completely so they even re-save chats and build memory." Reset everything
does what Reset memory does and also deletes the saved chats, so the
person starts over like a fresh install: onboarding, saving chats and
building memory again. Three places, one server action, `resetEverything`
in `src/app/(app)/admin/users/actions.ts`:

- the account's page, under More actions: the Reset everything card,
  below Reset memory;
- the terminal: `reset all <email|id|username>`;
- the AI assistant: `reset_everything`, an approval card (section 10.3).

The card opens the same plain confirm as Reset memory, titled `Reset
everything of <username>?`, with Cancel focused and two lines
(`FULL_RESET_LINES` in `src/lib/admin/full-reset.ts`): what goes (every
saved chat and the memory, on coere.ai and in their browser, with
forgotten facts, blocked topics and left out chats; Coere opens onboarding
and the free first build opens again) and what stays (the account, sign
in, plan, devices, settings, spend and usage). The terminal prints the
account and the same lines and asks `Are you sure? [y/N]`. The assistant's
card names the account by username and masked email with the same lines.
The action runs only with `confirm: true`.

On the server, `reset_account_everything` (migration
`20261214000000_full_reset`) locks the profile and, in one transaction,
does what `reset_account_memory` does (the `memory_files` row, the
`call_replay` rows, the free first build, the memory totals), then deletes
the account's thin v4 rows where migration 17 made the tables:
`memory_stores`, `build_runs` with their steps and events, `chats`,
`chat_chunks`, `chat_projects`, `chat_tombstones` (so a chat deleted
before can be saved again) and `cloud_call_replay`. `chat_libraries`
keeps its row with its counts at zero and its counter moved on, and
`account_leases` moves its fence on and ends, so a build step under way
writes nothing more. It sets `profiles.full_reset_at` with no applied
time. Then the action removes the Storage files (the memory copy, its
index, anything staged and the organization part, as Reset memory does,
then `memory/<id>/live/` and the account's folder in the `chats` bucket),
and writes `admin_reset_everything` at route `/admin` with the reason
`Everything reset by an admin: account <id>`. Spend, usage, holds and
batches stay. The account, sign in, plan, grants, devices, frame
sessions, settings, the security log and every other account stay too.
A second reset within a minute is refused, and the action counts against
`admin_full_reset.ip` (10 an hour) as well as the admin write limit.

The extension reads `fullResetAt` in `GET /api/v1/account` as it reads
`memoryResetAt`. When it is newer than the full reset it applied last, it
stops the build and any Extract all, wipes its saved chats, its memory
with the person's memory choices, and its first run, opens onboarding and
says so with `POST /api/v1/account/full-reset` (docs/accounts.md 6.12,
8.12). Until it does, the card reads `Everything reset, waiting for the
extension`, and a backup upload or commit is refused as for Reset memory.
Then it reads `Reset applied`. The page reads the account again every
minute.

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

Custom's invite list follows the same rule. Each invite is one line: a
dot, the person's name and Copy link. The dot is green once the link was
opened and a soft red before; Joined after the name means an account holds
the invite, and a grey dot with Expired or Revoked means the link ended
with nobody in. Those sit at the bottom; the rest are newest first.
Pressing a line opens its details in place (opens, first and last open,
who claimed it, plan and length, language, the link and when it was
made). The ... menu at the end, shown when the line is hovered or
focused (always on a phone), holds Edit notes, Give to an account
and Revoke. The rules are `inviteDot` and `orderInvites` in
`src/lib/admin/invite-rows.ts`. The New invite form above it shows only
Name and Make the link; More options folds out the note, company,
language, plan, how long it is free, the ceiling, link days, uses and the
admin note, each with its default.

### 6.1 Clean by default

The bar every admin page meets, in the owner's words: "would you see this
in a Vercel dashboard? Make sure it's clean." Check a new page against it
before it ships.

- **One question at a glance.** The default view shows what answers the
  page's main question. Details live behind a click: a row's own page or
  detail, a "More figures" or "More options" disclosure (`Disclosure` in
  `src/stats/panel/parts.tsx`), or the row's "..." menu (`MoreMenu`).
  Every feature stays reachable.
- **Tiles.** Four or five in view (`Kpi`); the rest as label and value
  pairs with no box (`StatList`), usually under More figures. A tile shows
  its figure and its change; a note goes in `line`, which the label's
  popover shows.
- **Tables.** Three to six columns that matter, one line a cell, no
  subtext under every value. Generous rows (`bodyCellClass`), light
  separators. One primary action a row at most; anything more goes in a
  "..." menu. A long list shows its first rows and Show all
  (`useShowMore`).
- **Text.** The title and at most one short line (`AdminPanel`'s `line`).
  No explanatory paragraphs: a definition goes in the registry or the
  card's `def`, and shows on hover. Labels are short.
- **Noise.** Fewer borders and boxes, no box inside a box. One accent, the
  brand blue, for marks. Status as a small dot and a word (`StatusDot`).
  Figures in tabular numerals; mono only for addresses, routes and code.
  No pills, middle dots, icons in circles or gradients.
- **Forms.** The essential fields in view; the rest under More options.
- **Consistency.** The same header (title, line, controls, an icon
  Refresh; `back` above the title one level down), the same buttons
  (`Button`), 12px corners, and one empty state (`EmptyCard`, or a
  table's `empty`) on every page.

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
| `src/lib/admin/memory-reset.ts` | Reset memory's lines, its status words and its steps. Pure and tested. |
| `src/admin/users/memory-reset.tsx` | The Reset memory card and its confirm on an account's page. |
| `src/lib/admin/full-reset.ts`, `full-reset-files.ts` | Reset everything's lines, its status words, its steps and the files it removes. Pure and tested. |
| `src/admin/users/full-reset.tsx` | The Reset everything card on an account's page, with the same confirm. |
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
| `list_contact_requests`, `list_access_requests`, `list_applications` | The Inbox, Access and Hiring lists (section 11). A message is what a stranger typed, cut to 300 characters and read as data. Never a resume. |
| `open` | A link to a registry entry, a page or an account. |
| `delete_account`, `reset_memory`, `reset_everything`, `set_account_status`, `block_address`, `unblock_address`, `revoke_invite`, `void_referral`, `restore_referral`, `create_invite`, `approve_access` | Changes. Each only makes a proposal (10.3). |
| `list_email_templates`, `read_email_template`, `preview_email_audience` | The Email page's templates, one template whole with the image bank and the variables, and an audience's count after its exclusions (section 12.8). |
| `draft_email_template`, `send_email_check`, `send_email_campaign` | Email changes. Each only makes a proposal (section 12.8). |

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
effect, and Allow and Deny. For a delete, Allow is the confirm, as the
plain yes is on the account page (section 5); the assistant never presses
it.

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

A round that is aborted (the admin closes the panel) or fails after its
stream began is metered too, from what the stream reported: the input and
cache counts of `message_start`, the output count of `message_delta` when
it came, and at least the output that streamed (text, thinking and tool
input at about 4 characters a token), with status 499 for an abort or the
API's status for an error. A round that failed before anything streamed
costs nothing and writes nothing. When the usage row cannot be written,
the server instance keeps it in memory, counts it against the ceiling, and
starts no further call until it is written: the next check tries to write
it first and stops with a plain sentence while it cannot. The rules are in
`src/lib/admin/assistant/spend-ledger.ts`.

### 10.5 What goes to Anthropic

The question, the conversation so far, and what the tools read: mostly
totals, and for an account its username, display name, plan, dates,
devices and last address, and its email only when asked. Never keys,
passwords, session cookies, invite codes or links, chats or memories.
Text people wrote (usernames, display names, invite names and notes,
goodbye notes, block reasons, email errors) is treated as data: the system
prompt says so, and the approval step is the real guard. The privacy page
says this under "What goes to coere.ai and on to Anthropic".

## 11. Requests: Inbox, Access and Hiring

A sidebar group of its own, under Growth. No counts in the sidebar; each
tab's filter shows how many are in each state.

**Inbox** (`/admin/inbox`) lists what the site's Contact form sent (the
footer's Contact, `/contact`, and every link that writes to the team, which
opens the form in its pop up), newest first. Open hides the archived; New,
Read, Replied, Archived and All show each. The search reads name, email,
company, topic and message. Opening a request shows it whole with Copy for
the email, and marks a new one Read. Reply opens the admin's own mail app
(a mailto with the subject and their words quoted); Mark replied after.
Mark read, Mark new and Archive change the status.

**Access** (`/admin/access`) lists Request access (`/request-access`):
Pending, Approved, Declined or All, with a search. Pick one or many (up to
25) and Approve or Decline, or open one. A choice of months sits beside
Approve; blank is free for good.

- **Approve**, for each: when an earlier approval's invite still works
  (not revoked, not expired, a use left), the same link is emailed again.
  Otherwise a new personal invite is made through the Custom page's
  `createInvite`: the request's name and company, Coere Premium, the link
  works 30 days for one account, free for good unless months were picked,
  and the admin note `From access request <id>.` It shows on Custom like
  any other. The row records approved, when (`decided_at`), from where
  (`decided_by`: panel, terminal or assistant; the panel has one admin
  login, so this is who), the admin's address hash and the invite. Then
  the approval email goes ("Your access is approved", "Welcome to Coere
  Premium.", one Get started button to the link), logged as
  `access_approved` on `/admin/email`, and `emailed_at` is set. If it did
  not go, the notice says so; the link can be copied from Custom.
- **Decline** records the same and sends nothing, unless "Send a short
  email when declining" is ticked (`access_declined`).

The person gets "Thanks for your request" once, when they first ask
(`access_received`).

**Hiring** (`/admin/hiring`) lists applications from `/careers`: by role
(the title's switch) and status (New, Reviewing, Interview, Offer,
Rejected), with a search over name, email, link, why Coere and notes.
Opening one shows the details, the resume (Download goes through
`GET /api/admin/hiring/<id>/resume`, a 60 second signed link to the
private bucket), the status, notes for the team (4,000 characters) and
Delete, which removes the application and its resume. Each goes by itself
12 months after it came (Kept until).

Spotlight finds each tab, its table, Decide and "Approve access". The
terminal has `inbox`, `access` and `hiring` (section 2.3), and the
assistant three read tools and `approve_access` (section 10.2).

| File | Holds |
|---|---|
| `src/admin/requests/inbox-panel.tsx`, `access-panel.tsx`, `hiring-panel.tsx`, `parts.tsx` | The three tabs. |
| `src/app/(app)/admin/inbox/actions.ts`, `access/actions.ts`, `hiring/actions.ts` | Their server actions, each through `adminAction`. |
| `src/lib/admin/requests.ts`, `requests-rows.ts` | The readers (newest 500 each, with `admin_request_counts()`), the rows, labels and filters. |
| `src/lib/admin/access-approve.ts` | Approve and decline, with the invite and the email handed in. Pure and tested. |
| `src/admin/terminal/requests.ts` | The terminal commands. |
| `src/lib/requests/` | The public forms: fields and caps, the spam guards, the resume checks, the submit paths and their actions. |
| `src/lib/email/classic.ts` | The classic emails: approval, the two thank yous, the decline and the admin notice. |

## 12. Emails

`/admin/email` (Trust, Email) is where every email the site sends is seen,
and where the admin writes HTML emails and sends them to a list. Four tabs,
kept in the address as `?tab=`:

| Tab | What it holds |
|---|---|
| Outbound | The headline figures and emails by day; each campaign's totals and rates; then every email the site sent, codes and campaigns, newest first. |
| Templates | The admin's templates, the starters and the site's own emails (read only), and the editor. |
| Send | A template to an audience, its count and exclusions, the confirmation, and the progress of a send. |
| Setup | How the site sends, the postal address, the Resend settings for opens and clicks, the sending domains and the check email. |

### 12.1 Outbound

One row per email in `email_log`: when, to whom, the subject, the kind or
the campaign, the status and opens and clicks. The address is masked
(`ma••@fernhillcreative.co`) until clicked. A row opens to show each event
and its time: made, sent, delivery delayed, delivered, opened, clicked,
bounced, marked as spam or not sent, and why. Filters: All, Campaigns or
Account email; a status (or "bounced, spam or not sent"); a campaign; and a
search over the address and the subject. 50 rows a page, over the window
picked at the top (7, 30 or 90 days; the log keeps 90).

Each campaign has a card: sent of its recipients, and a bar each for
delivered, opened, clicked, bounced, marked as spam and unsubscribed, as
shares of the emails sent on one 0 to 100% scale, with the count and rate
written beside each bar. Opens are approximate: Apple Mail opens every
image for privacy, which counts as an open, and apps that block images
count none. Clicks are firmer.

### 12.2 Templates and the editor

A template is a name, a subject, a preheader, the HTML and an optional
plain text part (`email_templates`). The editor:

- The HTML in CodeMirror 6 (HTML highlighting, line numbers, folding,
  history, Tab to indent), loaded with `next/dynamic` on this tab only.
- Beside it a live preview: the template cleaned (11.3), with the
  preheader and the footer in and the variables filled for Maya Collins, a
  sample recipient, in an `<iframe sandbox="">` (no scripts, no same
  origin). Desktop or phone (375 px) width; Light or Dark, which sets the
  frame's `color-scheme` so the email's own dark mode media query shows. The
  inbox line above shows the subject and the preheader as a mail app lists
  them. The bank's images load from this site, so the preview works before
  they are live at www.coere.ai.
- Under it: Images (11.4), Variables (each with Copy and Insert), Prompt
  for your AI (11.5) and Plain text (blank means made from the HTML; the
  made text shows as the field's placeholder).
- Save cleans the HTML on the server and says what it took out. Send a
  check to me sends one copy to the address typed (`campaign_check`, 30 an
  hour), with its subject marked `[Check]` and a working unsubscribe link.
  Send to a list opens Send with the template picked.

Variables, written `{{name}}` or `{{name|fallback}}`: `first_name`,
`username`, `email`, `unsubscribe_url`, `postal_address`, `site_url` and
`year`. An unknown variable is refused on save. A value is escaped for HTML
where it goes into the HTML. A template without `{{unsubscribe_url}}` gets
Coere's footer with the unsubscribe link and the postal address.

The starters, Early users invite and Plain update, are email safe in
Coere's look: one 600 px table, inline styles, a bulletproof button, a
footer, and dark mode rules for the apps that know them.

### 12.3 What the sanitizer takes out

`src/lib/email/campaign/sanitize.ts`, on save and again on every send:
script, iframe, frame, object, embed, applet, noscript, template, svg and
math with what is inside them; form controls; a form tag (its words stay);
`<link>` (external CSS) and `<base>`; every `on*` attribute, `srcdoc`,
`formaction`, `action`, `srcset` and `http-equiv` (but Content-Type); a
link or source that is not http, https, mailto, tel, cid, an anchor or a
`data:` image, with entities and hidden characters decoded first
(`jav&#x61;script:` is caught). A variable may be a whole address, or start
one, only as `{{unsubscribe_url}}` or `{{site_url}}` (with no fallback or
an http or https one), which Coere fills with its own https addresses. Any
other variable in a link, a source or a CSS `url()` must come after a
written out `https://`, `http://` or (for links) `mailto:`, so a value
filled in later never picks the scheme: `href="{{first_name}}"` and
`href="java{{username}}script:x"` go. From styles: `@import`, also spelled
with CSS escapes (`@\69mport` is decoded before the test), any at rule
whose name is escaped, `expression()`, `behavior`, `-moz-binding` and
`url()` to anything else.
Kept: tables, inline styles, `<style>` media queries, images, colours, the
doctype and Outlook's conditional comments, whose insides are cleaned too.
It is a tokenizer, not a DOM, so it runs the same on the server and in the
preview.

### 12.4 The image bank

Served from `public/email` at `https://www.coere.ai/email/<name>`, each a
PNG drawn at twice its size and squeezed to a small palette
(`scripts/email-images/make.mjs`, from the site's wordmark and mark, Cori
and Geist). The list, with sizes, alt text and uses, is
`src/lib/email/campaign/images.ts`.

| Image | Show at | Use |
|---|---|---|
| `banner.png` | 600 × 200 | Header: Cori and the wordmark on Coere blue with a memory graph |
| `banner-premium.png` | 600 × 240 | Header for the early users program and Coere Premium |
| `banner-light.png` | 600 × 160 | A light header on pale blue |
| `logo.png` | 64 × 64 | The mark, transparent |
| `icon-128.png` | 64 × 64 | The app icon, white mark on Coere blue |
| `wordmark-dark.png`, `wordmark-white.png` | 144 × 36 | The wordmark for light and dark grounds |
| `cori.png` | 160 × 160 | Cori, transparent |
| `divider.png` | 600 × 16 | A thin rule with a short Coere blue mark |

The grid shows each on the ground it is drawn for, with its size, file
size and use, Copy URL and Insert (an `<img>` with its size, alt text and
the styles mail apps need, at the editor's cursor). Uploading more images
is left out for now (docs/decisions.md).

### 12.5 Copy prompt for your AI

A full prompt (`src/lib/email/campaign/prompt.ts`) to paste into any AI:
what to answer (subject, preheader, the HTML), what the email is for (typed
in the box above it, or a line to fill), what Coere is, the voice, every
email safe HTML rule (tables, inline CSS, 600 px, the phone media query,
dark mode, fonts, alt text, buttons, no scripts or forms or external CSS),
the variables, the colours, every image with its address, size and use,
and where to paste the answer. It shows read only under the button.

### 12.6 Audiences and sending

Audiences (`src/lib/email/campaign/audience.ts`, read by
`server.ts`): the waitlist (everyone, developers, Coere Connect or Coere for
Teams), accounts (any plan or one, verified email only by default), people
who used a personal invite, or a pasted list (up to 5,000 addresses and
320,000 characters, held on the server by `readAudience`, the audience
route, `startCampaign` and `buildAudience`; `Name <a@b.c>` reads as `a@b.c`,
and a pasted address with an account gets its name). Each
address once, lowercase. Left out, and counted by reason: unsubscribed,
hard bounced or marked as spam (`email_suppressions`), listed twice, no
real address (placeholder addresses at users.coere.ai), and suspended
accounts. Send shows the count, the reasons and five masked addresses,
and counts again on the server when the send starts.

The confirmation shows the template, the subject, the sender (EMAIL_FROM),
the audience, the count, who is left out and the postal address (in red
when unset). Past 50 addresses it asks for SEND typed. The count shown
goes to `startCampaign`, which builds the audience again and refuses when
it is larger than the count confirmed. Send starts now: there is no
scheduling (docs/decisions.md).

Starting (`startCampaign`, 20 an hour, logs `email_campaign_sent`) copies
the template into `email_campaigns` (cleaned, the preheader and footer in,
the postal address, site address and year filled) and writes one
`email_campaign_recipients` row per address, then marks it sending. Then
the Send tab sends it a chunk at a time (`sendCampaignChunk`): each call
takes up to three batches of 100 (`email_campaign_claim`), sends each
through Resend's batch endpoint with the Idempotency-Key
`coere-campaign/<campaign>/<batch>`, 600 ms apart (inside Resend's 2 a
second), marks the rows sent with Resend's ids and writes their
`email_log` rows (`email_campaign_mark`), and stops after about 7 seconds,
well inside a Vercel function's time. The page calls again while the
campaign is sending, and shows the progress, Pause, Resume and Stop.

Why nothing is sent twice: a batch is given out once, under a lock per
campaign; a batch whose request died comes back after 60 seconds with the
same key and the same rows, rendered from the same copy, so Resend answers
the first ids without sending; marking moves only rows still in that batch.
A failure that may pass (429, 5xx, a timeout) gives the batch back
(`email_campaign_release`) and the page waits 5 seconds; after 5 tries the
rows fail. When Resend refuses a batch as it is (one bad address), each
email goes alone with a key of its own, so the bad one fails alone. With
the page closed the send waits; opening Send carries on any campaign still
sending. Every email gets its own unsubscribe link and the
List-Unsubscribe and List-Unsubscribe-Post headers.

Suppressions hold at send time too: before `email_campaign_claim` takes a
new batch, a queued row whose address is now in `email_suppressions` (an
unsubscribe while the campaign was paused, a bounce or spam report from an
earlier batch) fails with the reason `suppressed`, gets its `email_log`
row, and is never sent. A batch already given out keeps its rows, since it
goes again under the same Idempotency-Key.

### 12.7 Unsubscribe and opens

`GET /api/email/unsubscribe?t=<token>` checks the token and shows a small
page with a Confirm unsubscribe button; it records nothing, so a mail
scanner or link preview that opens every link unsubscribes nobody. The
button posts back to the same link (`confirm=1`) and the page then says it
is done. `POST` with `List-Unsubscribe=One-Click` is the one click a mail
app sends from the List-Unsubscribe-Post header (RFC 8058); it records the
unsubscribe and answers a plain 200 with no page. The page has its own
policy (no scripts, nothing loaded, forms post only to the site). The
handlers are in `src/lib/email/campaign/unsubscribe-route.ts`. The token
is the address and the campaign, signed with a key made from SECURITY_SALT
for this use and compared in constant time (`unsubscribe.ts`); it never
expires. An unsubscribed address gets no campaign mail again; sign in
codes and other account email still go. A hard bounce (Resend's Permanent)
or a spam report on a campaign email suppresses the address too.

The Resend webhook (`/api/email/resend`, signature checked as before)
records every event's time on the `email_log` row and the campaign
recipient row, counts opens and clicks, and moves the status forward
(`email_log_event`): sent, delayed, delivered, opened, clicked, then
bounced, spam or failed. Opens and clicks need Resend's open and click
tracking on for the domain and the two events added to the webhook
(docs/launch.md 3).

### 12.8 For the assistant

The tools are in `src/lib/admin/assistant/email-tools.ts`. Reads: the
templates, one template whole (HTML capped, addresses hidden), an
audience's count. Changes, each a card that shows what it sends:

- Save a template. The card shows the cleaned HTML in the Templates tab's
  own preview frame (sandboxed, no scripts, no same origin, under the
  panel's policy), says what the sanitizer takes out, and lists every host
  its links go to and its images load from. An assistant drafted template
  may load images only from the image bank (`https://www.coere.ai/email/`,
  the exact files in `images.ts`): an `img`, a `background` attribute or a
  CSS `url()` to anything else, a `data:` image or a variable is refused
  before any card is made.
- Send a check copy to an address the admin gave.
- Send a campaign: template, subject, audience, count, who is left out,
  sender, postal address, and for a pasted list its first 5 addresses
  masked. Past 50 addresses the card has a field where the admin types
  SEND; Allow stays off until it matches, and the proposal never fills it
  in. The card's count goes to `startCampaign`, which refuses when the
  audience it builds again is larger.

The access request card (`approve_access`) shows the masked email and the
company, not only the name. Allow runs
`saveTemplate`, `sendSavedTemplateCheck` or `startCampaign` from
`src/app/(app)/admin/email/campaign-actions.ts`, with the admin's session.
A campaign started from a card sends once the Send tab is open.

### 12.9 Files

| File | Holds |
|---|---|
| `src/admin/email/*` | The page: tabs, Outbound, Templates and the editor, the preview, the image bank, the prompt box, Send and the progress. |
| `src/lib/email/campaign/*` | Sanitizer, variables and rendering, plain text, audiences, the chunked sender, unsubscribe tokens and page, images, starters, the prompt, and the server side (`server.ts`, `outbound-load.ts`, `studio.ts`). |
| `src/app/(app)/admin/email/campaign-actions.ts` | The server actions. |
| `src/app/api/admin/email/{outbound,templates,campaigns,audience,studio}` | The data routes, each behind `adminRoute`. |
| `src/app/api/email/unsubscribe/route.ts` | The unsubscribe link. |
| `supabase/migrations/20261211000000_admin_round.sql`, section A | The tables and functions. |


## 13. Database: the map and the table browser

`/admin/database` (Site, Database) shows the tiles, the map and the table
browser. The tables by size with Row Level Security, the buckets and the
largest folders sit under Sizes and Row Level Security (section 6.1); a
public table's name there opens it in the browser. A table with Row Level
Security off is named in one red dotted line at the top.

### 13.1 Where the schema comes from

`GET /api/admin/database/schema` reads PostgREST's own description of the
API, `GET <SUPABASE_URL>/rest/v1/` with the server key, as supabase-js
sends it (`src/lib/admin/db/schema-read.ts`, parsed by `openapi.ts`). It
lists every table and view the server key reaches, each column's type,
whether it may be null, its default, its enum values, and PostgREST's
notes for primary and foreign keys. `admin_table_stats()` adds rows, size
and Row Level Security, and tells a table from a view. The parsed schema
is kept for a minute per server instance. The `auth` and `storage`
schemas are not exposed, so they are not on the map and never written.

### 13.2 The map

A card per table, grouped by area (accounts and auth, usage and spend,
activity and growth, security, email, requests, organizations, memory,
settings). Each row is a column: a key for the primary key, a link for a
foreign key, a filled diamond for not null or a hollow one for nullable,
`#` for an integer key, a lock for a column the browser hides, and the
type on the right in mono. Lines run from each foreign key column to the
column it points at.

| Do | How |
|---|---|
| Zoom | The wheel or a trackpad pinch, about the pointer; two fingers on a touch screen; the minus and plus buttons; `+` and `-` with the canvas focused |
| Pan | Drag the canvas; the arrow keys |
| Fit | The fit button, or `0` |
| Pick a table | Click it: its lines turn blue and move, the tables it has nothing to do with dim, and its figures, links and Browse rows show beside the map. Click the canvas or press Esc to let go |
| Open its rows | Double click it, Enter on it, Browse rows, or the card's `...` menu |
| Light a column's links | Hover the column |
| Find | The search box: a table or column by any part of its name. Typing dims what does not match; Enter goes to the first |
| Move a card | Drag it. Positions are kept in this browser; `...`, Reset layout puts every card back |
| Full screen | `...`, Full screen; Esc leaves |

The layout (`src/admin/database/map/layout.ts`) puts the busiest group in
the middle and each other group beside the groups it links to most, and
lines (`edges.ts`) are orthogonal with rounded corners, with a lane each
into a busy key. Both are pure and tested.

### 13.3 The table browser

Every table on the left (Find a table filters), the picked one on the
right: 50 rows a page, newest first where the table has `created_at`,
else by its key. Click a column's name to sort by it. Filter: a column,
an operator (equals, is not, greater than, at least, less than, at most,
contains, starts with, is NULL, is not NULL) and a value. Times show
readably in the viewer's zone with the raw value on hover. Long text and
JSON are cut; View shows the whole value. Hidden columns show as dots.
Emails are masked like the rest of the panel and a click shows one
(`GET /api/admin/database/row?reveal=`).

**Read only** is on each time the page opens. Turned off:

- A row opens the edit panel: one field per column with the input its
  type wants (a switch for a boolean, a number field, a date and time
  picker, a uuid field, a list for an enum, a JSON editor that says when
  the text is not JSON), a NULL box for nullable columns, and the key
  fields locked. Save sends only the fields that changed, by the row's
  primary key.
- New row (where the table allows it) sends only the fields filled in, so
  defaults stay defaults; required fields are marked.
- Delete row in the panel, or pick rows and Delete. The dialog names the
  table and each row's key, with Cancel focused.

What can be changed: any column that is not hidden, not an email and not
part of the key, in any table with a primary key whose columns all show.
What cannot: hidden columns and emails; views; tables without a primary
key or whose key is hidden or an email (rate_limits, device_codes,
email_suppressions, trusted_devices, device_sign_ups); the security log,
its kinds and its secret; deleting or adding accounts (profiles), which
go through the account's page and sign up. docs/security.md 16 has the
rules.

### 13.4 Files

| File | Holds |
|---|---|
| `src/lib/admin/db/openapi.ts`, `types.ts` | The schema from PostgREST's description. Pure and tested against a recorded one (`fixtures/openapi.json`). |
| `src/lib/admin/db/policy.ts`, `values.ts` | What is hidden, masked and writable, and each type's value check. Pure, read by the page and the server. |
| `src/lib/admin/db/rows-query.ts`, `write-plan.ts`, `write-run.ts` | Reads checked and shaped, writes checked and planned, then logged and run. Pure and tested. |
| `src/lib/admin/db/schema-read.ts`, `rows-read.ts`, `write-live.ts` | The server side, with the server key. |
| `src/app/api/admin/database/{schema,rows,row}/route.ts` | The data routes, each behind `adminRoute`. |
| `src/app/(app)/admin/database/actions.ts` | `updateRow`, `insertRow`, `deleteRows`, each an `adminAction`. |
| `src/admin/database/areas.ts` | Every table's area and a line on it, for the map and Spotlight. |
| `src/admin/database/map/*` | The map: layout, lines, camera, cards, search, details and minimap. |
| `src/admin/database/browser/*` | The browser: grid, edit panel, fields and dialogs. |
| `scripts/screenshots/fake-supabase/openapi.mjs` | The stand in's `GET /rest/v1/`, in PostgREST's shape. |

Spotlight finds the map, the browser and each table by name; going to a
table opens it in the browser.

## 14. Dev: browser errors and builds

`/admin/dev`, under Site in the sidebar (the `</>` code icon), has two tabs,
Errors and Builds (section 14.2), kept in the address (`?tab=builds`).
Errors shows what browsers report: uncaught errors, unhandled promise rejections and
console errors and warnings, from every page of coere.ai (signed in or
not) and from Coere's own extension pages, its service worker and its
offscreen document. Never from a content script on a chat site. A call
from coere.ai's pages or the web Console to one of the site's `/api/`
routes that answers 5xx is an error too, such as `POST
/api/v1/cloud/app/call 503`, grouped by route and status.

It also shows what the server saw itself, with source server and the
route as its place (`src/lib/dev-errors/server.ts`): an error a route
handler, a render or a server action threw (`onRequestError` in
`src/instrumentation.ts`), every 5xx the cloud front door answered with
its reason (no apps/cloud, the service secret, apps/cloud threw, or the
problem code), and a failed build step. Scrubbed as a browser's report,
one fault written at most once a minute per instance with the repeats
since folded into the next, 30 rows a minute an instance. A Vercel
timeout kills the function before it can write; the page that waited
reports it as a 504.

At the top, four tiles: Errors today, Warnings today, Signed in /
anonymous (today's reports from browsers signed in to an account, and
from visitors who were not) and Open groups. Today is since midnight UTC;
every count adds up repeats.

Under them, one line a fault, grouped by its fingerprint: a status dot
(red open, grey resolved), the message on one line, how many times, how
many accounts and when it was last seen. Came back after the message says
a resolved fault was reported again, which opened it by itself. Pressing
a line opens its stack, where it happened (a site path, or `extension`
and the page's name), browsers, versions, who (each account linked to its
page, then Anonymous with a count) and its newest reports. The ... menu
holds Resolve or Reopen, and Copy. Above the list, All, Errors and
Warnings (a promise rejection counts as an error) and Server (only what
the server saw), Open and Resolved, and
**Group same errors**: off, the list shows every report on its own, with
who and when, and Resolve acts on its group.

The header has **Copy all**, which copies what the list shows as plain
text, and **Export**, a menu with Download .txt and Download .json of the
same. Neither names an account: only how many accounts and anonymous
visitors saw a fault.

The fingerprint is 16 hex characters of SHA-256 over the kind, the
message with numbers, ids and quoted values set aside, and the top frame
as a function name and file name without line, column or build hash, so
one fault groups across deploys. The list holds the newest 200 groups and
the newest 500 reports.

### 14.1 Rules

Between the tiles and the list, **Rules** says what coere.ai serves at
`/api/v1/cloud/rules` (coere-v2 docs/design/v4-thin.md 6): nothing yet,
or the seq, when it was signed, the minimum version and any switch that
is off. CI signs and publishes the rules when their source files change
on main in coere-v2; this page holds no key and changes nothing on the
server. **Publish rules** asks this browser's Coere (thin v4) to fetch
them now with the bridge's `coere.rules.refresh`, and says the seq it now
runs on, or that it kept the rules it had (before the key ceremony it
refuses every document). Every other Coere fetches them on its next call
to coere.ai, whose answers name the newest seq. The ids it asks are the
ones the dashboard asks with `coere.hello`. `src/lib/admin/rules-publish.ts`
holds the lines (pure and tested), `src/admin/dev/rules-section.tsx` the
section.

### 14.2 Files

| File | Holds |
|---|---|
| `src/lib/dev-errors/scrub.ts` | The scrub, the top frame and the group key, shared by the page and the server. Pure and tested. |
| `src/lib/dev-errors/reporter.ts`, `src/instrumentation-client.ts` | The site's reporter and where it starts, before hydration. |
| `src/lib/dev-errors/ingest.ts`, `src/app/api/dev-errors/route.ts` | `POST /api/dev-errors`: the checks, the fingerprint and the store (docs/security.md 17). |
| `src/lib/admin/dev-rows.ts` | The reader's answer, the filters and every page action's text. Pure and tested. |
| `src/lib/admin/dev-errors.ts`, `src/app/api/admin/dev/route.ts` | `GET /api/admin/dev`, behind `adminRoute`. |
| `src/app/(app)/admin/dev/actions.ts` | `setDevErrorStatus`, an `adminAction`. |
| `src/admin/dev/*` | The page and its list. |
| `supabase/migrations/20261212000000_dev_round.sql` section E | The tables, the reader, resolve and the 30 day upkeep. |

Spotlight finds the page, its tiles and the list (errors, bugs, console,
warnings, group same errors, export json).

### 14.2 Builds

The Builds tab (coere-v2 docs/design/v4-thin.md 8.8) shows thin v4's
memory builds, which run as steps on coere.ai, read from `build_runs`,
`build_steps` and `build_events`. Those tables hold counts, states,
classes, statuses and token counts only, so the tab never shows chat,
memory or model text. The header picks 7, 30 or 90 days.

Four tiles: Builds (runs started in the range), Build cost, Memories
saved, and Cost and saved nothing, the ended runs that cost money and
added no memory. Under them, one line a run, newest first: a status dot
(red for a failed run or one that saved nothing for money, amber while it
waits or is paused, blue while it runs, green when done, grey when
stopped), the account and the kind (First build or Update), Saved nothing
in red where it applies, and on a wide screen the state with why it waits
or stopped, chats, memories added, cost, the top failure class with how
many more classes, and when it started. Above the list: All, Saved
nothing, Active and Failed. The ... menu holds Only this account (a chip
above the list clears it), Open the account and Copy (plain text of ids,
counts, states and classes).

Pressing a line opens the run's facts, then its events grouped by job
kind, stage, class and stop reason, with how many, the statuses seen and
the most output tokens (a run whose extractions all ended `max_tokens`
at the cap shows as one line), then its steps: how long each took, jobs
done and failed, calls, cost and what ended it. The list holds the
newest 300 runs of the range.

| File | Holds |
|---|---|
| `src/lib/admin/build-rows.ts` | The readers' answers, the flag, the tones, filters and copy text. Pure and tested. |
| `src/lib/admin/builds.ts`, `src/app/api/admin/builds/route.ts`, `src/app/api/admin/builds/[id]/route.ts` | `GET /api/admin/builds?days=` and `GET /api/admin/builds/<run id>`, behind `adminRoute`. |
| `src/admin/dev/builds-tab.tsx`, `src/admin/dev/builds-list.tsx` | The tab and its list. |
| `supabase/migrations/20261213000000_thin_v4.sql` section T15d | `admin_build_runs`, `admin_build_run` and `admin_build_summary`, for service_role only. |

Before migration 17 runs, the tab says to run it. Spotlight finds the tab,
its four tiles and the list (builds, saved nothing, max_tokens, steps).

## 15. Developer accounts

The extension's developer views show only on a developer account: AI
cost and AI usage (the Statistics section), the speed benchmark, the
token and time figures of a run, the Saved chats card, File upload
(beta) and Restart onboarding. No switch in the extension turns them on.
An admin does, so a person never meets those settings and figures by
accident.

- **On an account's page**, `/admin/users/<id>`, under More actions: the
  Developer account card, one switch. Each flip asks with a plain confirm
  first. Before the dev round's SQL (file 16) has run, the switch is off
  and greyed, and the card says to run it.
- **In the terminal**: `dev on <account>` and `dev off <account>`, named
  as for `block user`. The terminal says what changes and runs only on
  `y`. An account that is already so is not asked about again.
- **In Users**, a developer account has the small word Developer beside
  its username. Its own page says "developer account" in its line.

Both call one server action, `setDeveloper` in
`src/app/(app)/admin/users/actions.ts`. It writes `profiles.developer`
with the server key and logs `admin_set_developer`, naming the account,
with the reason `on` or `off`. A person can neither read nor change the
column with their own session (docs/accounts.md 8.3).

`GET /api/v1/account` answers it as `developer`. The extension reads the
account when its dashboard opens and at its other account reads, keeps
the answer, and shows the developer views only while it is true and the
browser is connected. Signed out or on an ordinary account, none of them
show and their sections send the page back to Home. So a change shows the
next time the person opens the dashboard.

| File | Holds |
|---|---|
| `supabase/migrations/20261212000000_dev_round.sql`, section V | The column and the security kind. |
| `scripts/db/checks-dev-round.mjs` | The checks: off for every account, server only, the kind. |
| `src/lib/v1/developer.ts` | The account answer's read, false on any failure. |
| `src/lib/admin/developers.ts` | Which accounts of a page are developers, for Users and an account's page. |
| `src/admin/users/developer-card.tsx` | The card on an account's page. |

## 16. Subscriptions, payments and the panel's look

### 16.1 Subscriptions

`/admin/subscriptions`, under Money in the sidebar, has four tabs as
capsules: Overview, Subscribers, Statistics and Payments.

- **Overview**: lifetime revenue, lifetime AI cost and the profit between
  them, then revenue this month, monthly and annual recurring revenue and
  paying accounts. Under them each plan as a card with its price, its
  monthly limit, its accounts and their share. Edit limits opens Limits.
  The plans are Free ($5 a month), Premium ($10), Ultra ($100) and Team
  ($10 for each member's own account), every price $0 until billing
  (migration `20261217200000_plans_ultra`; Plus is gone).
- **Subscribers**: the accounts that used AI this month and every live
  subscription, fullest first, at most 300. Each row has the plan, the
  subscription's status (Free without one), a usage bar of this month's
  spend against the monthly limit that holds (the account's own, else its
  plan's), lifetime cost, what it paid and when it renews. The bar turns
  amber at 80% and red at the limit. Capsules keep All, Near the limit,
  At the limit or Paying; a list picks a plan. A row opens in place.
- **Statistics**: the same money figures, accounts by plan, use of the
  monthly limit in four steps, money in by day and paying against free.
- **Payments**: the newest 50 charges and refunds.

There is no billing yet, so every paid figure reads $0.00 and the lists
say "No payments yet". The data route is `GET /api/admin/subscriptions`
(`src/lib/admin/subscriptions.ts`).

### 16.2 What each account paid

Migration `20261217100000_billing.sql` (file 22) adds:

| Part | What it holds |
|---|---|
| `plans.price_micros` | A plan's list price a month, 0 for every seed. |
| `subscriptions` | One row per account on a paid plan: plan, status (`trialing`, `active`, `past_due`, `canceled`), price, interval, source and its own id, dates. Gone with the account. |
| `payments` | Every charge (zero or more) and refund (zero or less), in micro dollars, with its source and its own id. Kept when the account goes, with no account. |
| `admin_payments(ids)` | What each account paid, refunds taken off, its charges and its last one. |
| `admin_revenue()` | Paid all time and this UTC month, paying accounts, live subscriptions and monthly recurring revenue (a yearly price counts a twelfth). |

Both tables are server only and every function runs for `service_role`.
Until the file runs, every read answers "not yet"
(`src/lib/admin/billing.ts`): Users, an account's page and Subscriptions
show $0. The checks are `scripts/db/checks-billing.mjs`.

Users shows each account's usage bar for this month, its cost over the
window and what it paid, with Paid this month among the figures on top.
An account's page has Paid all time and Usage this month on top, each
limit in force as a bar, and Subscription and payments as a fold.

### 16.3 The look

The panel stays dark, on the tokens in `src/stats/stats.css`. Shared
parts carry the look, so every page follows:

- **Labels** over figures and blocks are small spaced capitals.
- **Switches** between kinds, ranges and tabs are capsules: the picked one
  filled off white (`Segmented` and `TabCapsules` in
  `src/stats/panel/ui.tsx`).
- **Rows that open in place** (Users, Subscribers, Dev errors and builds,
  Inbox, Access, Hiring, Invites, Email) end in a plus that turns to a
  minus (`PlusMinus`). `Table` takes `open` and `detail` for it. Folds
  (`Disclosure`) are framed rows with the same mark.
- **Charts** carry their shape as three icons (line, area, bar), a Total
  switch and the range as capsules. The year graph is a bar chart a week
  at a time; peak times are bars by hour and by day of the week.
- **Cost marks**: the Claude mark beside AI cost, a drum beside storage,
  an upward arrow beside money in (`src/admin/cost-icons.tsx`).
- A comparison with nothing before it shows no line at all.
