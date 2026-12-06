# Security core

How coere.ai limits, logs and blocks. The site side of the security round
of December 2026. Migration `20261203000000_security_core.sql`. The writing
rules of CONTRIBUTING.md apply here as everywhere.

## 1. The parts

| Part | Where |
|---|---|
| The shared rate limiter | `rate_limits`, `rate_limit_hit()`; `src/lib/security/limit-core.ts` (rules and logic), `src/lib/security/limit.ts` (the server's one limiter) |
| The security log | `security_events` (now with `ip`, `route`, `reason`, `hits`), `security_event_kinds`, `security_note()`; `src/lib/security/events.ts` |
| Blocks | `ip_blocks`, `security_block()`, `security_unblock()`, `active_ip_blocks()`; `src/lib/security/blocklist.ts`, `src/lib/security/proxy-db.ts` |
| Automatic blocks | `security_auto_rule()` inside `security_note()`; `security_secret`, `security_auto_unit()`, `security_auto_key()`, `security_clear_auto()` |
| The 30 day promise | `security_forget_old_ips()`, `security_upkeep()` |
| Suspicious request rules | `src/lib/security/suspicious.ts` |
| The front door | `src/lib/security/front-door.ts`, called first by `src/proxy.ts` |
| Lifts | `security_lifts`, `security_lift()`, `security_lifted()`, `security_end_lift()`; `isLifted()` in `src/lib/security/limit.ts` |
| The console | `/admin/security`: `src/admin/security/security-panel.tsx`, `src/lib/admin/security.ts`, `src/app/(app)/admin/security/actions.ts` |
| Headers | `next.config.ts` (every answer) and `src/proxy.ts` (private pages) |

## 2. The shared rate limiter

Serverless instances share no memory. A limit kept in one instance's memory
gave each new instance a fresh budget, so a script that waited for cold
starts, or that hit many instances at once, got many times the limit. Every
limit on a real boundary now lives in Postgres: `rate_limit_hit(bucket,
key, max, window_seconds, cost)` counts hits in a fixed window in one
statement and answers `{allowed, hits, retry_after}`. A refused hit still
counts, so a caller that keeps knocking stays out until the window ends.
`cost` 0 reads, a negative cost refunds.

The key is the first 32 hex characters of HMAC-SHA256 of what is limited
(`ip:<unit>`, `user:<id>`, `username:<name>`, `email:<address>`,
`device:<id>`), keyed by `SECURITY_SALT`. The same thing has the same key in
every bucket, so a lift clears it everywhere. The table holds no address,
email or username: a check refuses a key that is not hex.

An address is counted by its unit (`limitUnit` in `src/lib/security/ip.ts`):
an IPv4 address in one spelling (`::ffff:203.0.113.7` is `203.0.113.7`), or
the IPv6 /64 it sits in. One IPv6 home or server is handed a whole /64, so
counting each address apart gave one machine endless fresh budgets. A
header that is not one address falls in one shared "unknown" budget.

When the database cannot answer (no settings, the migration not run, an
outage) the same rule runs in the instance's memory. It is weaker, but it
never fails open and never locks everyone out.

The limits (`LIMITS` in `limit-core.ts`):

| Bucket | Limit | Guards |
|---|---|---|
| `sign_in.ip` | 10 in 15 minutes | every sign in and current password check, per address |
| `sign_in.user` | 50 in 15 minutes | the same, per username, counted only while the address is within its own 10 |
| `sign_in.known` | a mark, up to 7 days | a network that signed in to the username lately (see below) |
| `sign_up.ip` | 10 an hour | sign up attempts per address |
| `admin_sign_in.ip` | 10 in 15 minutes | the `/admin` sign in form, per address |
| `admin_sign_in.all` | 30 failures an hour | the `/admin` sign in form, every address together |
| `admin_action.ip` | 120 a minute | every admin write |
| `admin_security.ip` | 30 a minute | blocks, unblocks and lifts |
| `admin_rows.ip` | 60 a minute | row edits, new rows and deletes from the Database page's table browser |
| `admin_memory_reset.ip` | 10 an hour | Reset memory on an account (docs/admin.md 5.2) |
| `admin_full_reset.ip` | 10 an hour | Reset everything on an account (docs/admin.md 5.3) |
| `admin_rows_read.ip` | 600 a minute | the table browser's row reads, and each email revealed |
| `token.ip` | 20 a minute | `POST /api/v1/auth/token` |
| `connect_code.user` | 20 in 15 minutes | connect codes per account |
| `org_invite.user` | 30 an hour | organization invites per account |
| `interest.ip`, `interest.email` | 5 a minute | the Connect and Teams interest forms |
| `waitlist.ip`, `waitlist.email` | 5 a minute | the developer waitlist |
| `export.user` | 5 an hour | Download my data |
| `memory_file.user` | 20 an hour | Download memory file links |
| `ai.ip` | 6,000 a minute | every AI request (Anthropic and Jev routes), per address |
| `ai.user` | 3,000 a minute | the same, per account |
| `ai.user_day` | 200,000 a day | the same, per account, answered as a spent daily limit |
| `cloud.ip` | 6,000 a minute | every signed in call to thin v4's cloud routes (`/api/v1/cloud`), per address |
| `cloud.user` | 3,000 a minute | the same, per account |
| `cloud.user_day` | 300,000 a day | the same, per account |
| `cloud.chats.user_day` | 2 GiB a day | chat uploads per account, counted in KiB on the wire |
| `cloud.session.ip` | 60 a minute | frame sign ins (a ticket traded for the `coere_app` cookie) per address |
| `sign_up.ip_day` | 3 a day | accounts made per address (read before a sign up, taken in one step right before one is made; section 10) |
| `email_code.ip` | 10 an hour | email codes that need no password (sign up, reset) per address |
| `email_code.ip_signed` | 40 an hour | email codes after a right password (sign in, adding an email) per address |
| `email_code.email`, `email_code.email_day` | 5 an hour, 15 a day | sign in codes to an account's own email |
| `email_code.pair` | 3 an hour | every other code to one email from one address |
| `email_code.open_day` | 20 a day | every other code to one email from anywhere |
| `add_email.user` | 10 an hour | addresses an older account tries to add, counted before the lookup |
| `code_try.ip` | 30 in 15 minutes | tries at email codes per address, on top of each code's own 5 |
| `reset.ip` | 10 an hour | password reset requests per address |
| `email_check.ip` | 5 an hour | the admin Email page's check email |
| `email_webhook.ip` | 600 a minute | Resend's delivery webhook |
| `install.ip` | 30 an hour | `POST /api/v1/install`, the extension's anonymous install ping |
| `growth_open.ip` | 60 a minute | `POST /api/growth/open`, `GET /api/growth/start` and `GET /r/<code>`; past it the link still works and nothing is counted or set |
| `goodbye.ip` | 20 an hour | `/goodbye` with an install id, and its reason form |
| `growth_code.ip` | 20 an hour | invite or referral codes typed on the sign up page |
| `referral_copy.user` | 30 an hour | Copy link of Refer a friend, per account |

**A username others spent.** `sign_in.user` is checked before the password,
so a few machines that know a username could spend its 50 and keep its
owner out. A right password marks the network it came from
(`sign_in.known`, `src/lib/auth/sign-in-limit.ts`). When the username's
budget is spent, a try from a marked network is still let through to the
password check; only its address limit holds. The mark's window is fixed,
so it lasts up to 7 days from the first sign in that set it. A right
password sets it, also on a new device before its email code.

**The admin password is one shared secret.** A limit per address does not
stop a guesser with many addresses. Once 30 tries from every address
together failed in an hour, the form refuses everyone until the hour ends,
except an address on `SECURITY_ALLOW_IPS`. The trade: a guesser can keep
the operator out of the form, never in. Set `SECURITY_ALLOW_IPS` to the
operator's own network, and a signed in operator keeps their session.

**The admin session cookie** is signed with a key made from `USER`,
`PASSWORD` and the server secret (`SECURITY_SALT`, or the Supabase secret
key), so a copied or expired cookie is no way to test password guesses
offline. With neither secret set, the pair goes through scrypt instead,
once per process. Signing out records the moment in `site_settings`
(`admin.signed_out_at`), and every admin page, data route and action then
refuses a cookie issued before it, within about 10 seconds on every server
instance. Only a signed in operator's sign out records it.

**Refusals are logged once per address and window** (per instance), not
once per try, for sign in, sign up and the admin form.

Later packages add their own rows: the email code steps and sign up per
day. The AI routes count every request with a token's shape in the three
`ai.*` buckets, the address one asked while the token is checked (`gate`
in `src/lib/v1/gate.ts`). A request with no token is refused before any
of them, with no database write. Two limits stay in memory on purpose: the per device
per minute lanes of the AI routes (the shared `ai.*` buckets, the spend
ceiling and the live holds cap bound those), and the
analytics beacon's first filter, where a database call per beacon would
cost more than the write it guards. Delete my usage statistics already
counted in the database with `hit_sign_up_limit` and stays as it is.

## 3. The security log

`security_events` keeps one row per security relevant event: failed and
good sign ins, sign ups, code sends, rate limit hits, refused tokens and
connect links, blocked and suspicious requests, scanner probes, admin sign
ins, blocks, unblocks and lifts. Not every request. Each row has the time,
the kind, the account when known, the route, a short plain reason, the
country, the address and its keyed hash, and `hits`: how many requests the
row stands for, since the proxy folds a burst into one row (at most one row
per 20 hits or per 10 seconds for one address and kind in one instance).
New addresses are capped as well: at most 60 a minute per instance get a
row of their own. Past that, the hits of new addresses are added up per
kind and written every 10 seconds as one row with no address and the
reason "from many addresses". A flood from rotating addresses costs a
bounded number of writes, and those hits count toward no block.

No row holds a password, code, token, chat, memory, title or anything a
person typed. A suspicious request's row names the rule it matched (for
example "SQL injection"), never the request text.

The raw address is kept 30 days. After that `security_forget_old_ips()`
sets it to null and only the keyed hash stays, for the 25 months the row is
kept (section 15 of docs/accounts.md). It also deletes blocks and lifts that
ended more than 30 days ago, limiter windows that ended more than 8 days
ago, and the proxy's own rows (`scanner_probe`, `suspicious_request`,
`blocked_request`) once they are older than 90 days, the console's longest
view.

`security_upkeep()` runs it at most once an hour across every instance. It
is called by every security event and by each instance's proxy once an
hour, and every console visit runs it as well. With `pg_cron` installed the
migration also schedules it every hour, so the promise holds on a site
nobody visits (docs/launch.md).

A block or a lift holds the address it names while it lasts, then 30 days
more. An "until lifted" block keeps it until the operator lifts it. The
privacy policy says so.

The kinds are rows of `security_event_kinds`, and `security_events.kind` is
a foreign key to them, under the old constraint name
`security_events_kind_known`. A later migration adds a kind with one
insert:

```sql
insert into public.security_event_kinds (kind, suspicious) values ('email_bounced', false)
on conflict (kind) do update set suspicious = excluded.suspicious;
```

`suspicious` marks the kinds the console adds up per address. The base
migration's kinds statement now leaves the foreign key alone on a second
run, so rerunning every file over rows of the new kinds works.

`logSecurityEvent(kind, { userId, orgId, headers, route, reason, weight })`
writes through `security_note()`. Before the migration runs it inserts the
row as it did before, without the new columns.

## 4. The front door, blocks and automatic blocks

`src/proxy.ts` now runs for every path except the built assets
(`_next/static`, `_next/image`, and files ending in a static asset type).
First it asks the front door:

1. A blocked address gets a plain 403, noted as `blocked_request`.
2. A request that matches a suspicious rule gets a plain 404, noted as
   `scanner_probe` (a path only scanners ask for: WordPress, PHP, dot
   files, backups, other products' consoles) or `suspicious_request` (an
   attack pattern in the path, query or user agent: SQL injection, script
   injection, traversal, JNDI and template probes, command injection, known
   attack tools).
3. Anything else goes on. A public page passes untouched: no header is
   added, and it is still served as it was built, static.

Notes are written after the answer, through the proxy's `waitUntil`.

**A probe another site made a browser send never counts toward a block.**
Any page can put `<img src="https://www.coere.ai/wp-login.php">` in front
of a visitor, and counted, 21 of those would block the visitor's whole
network. Browsers mark such a request `Sec-Fetch-Site: cross-site` or
`same-site`; scanners send no such header, and an address the person typed
says `none`. A request marked cross-site or same-site is still refused and
logged, but its row is written with `p_auto` false and folded apart from
the counted ones. Browsers too old to send Fetch Metadata (Safari before
16.4) stay exposed to this.

The block list is held in memory per instance and read from
`active_ip_blocks()` at most every 30 seconds. There is no database read per
request. A new instance waits at most 1.5 seconds for its first list; the
request that finds the list stale waits at most 250 ms for the fresh one,
then the stale list answers. If the database cannot answer, the site stays
open. So a new block or unblock holds everywhere within about 30 seconds.

A block covers one address or a range. A range wider than /8 (IPv4) or /32
(IPv6) is refused, by the form and by a check in the table.

Automatic blocks: `security_note()` counts each unit's events of one kind
with the shared limiter (an IPv4 address, or an IPv6 /64). Past the rule it
blocks the unit from the whole site for an hour, or a day once it was
blocked automatically twice in the last 7 days. An automatic block the
operator lifted does not count toward the day. The unit is blocked on the
hit after the number below.

| Kind | Hits | In |
|---|---|---|
| `scanner_probe` | 20 | 10 minutes |
| `suspicious_request` | 20 | 10 minutes |
| `admin_sign_in_failed` | 8 | 15 minutes |

Only clear abuse blocks. Failed sign ins, rate limit hits, refused tokens
and connect refusals have no rule: the site's own limits already throttle
each at its step, and a block would shut a whole school or office behind
one address out of the site, the extension's AI path included. Before this
package nothing blocked an address automatically, and the worst a crowd
behind one address met was a 15 minute wait on the sign in form. That is
still the worst.

The automatic counters live in `rate_limits` under `auto.<kind>`. Their key
is SHA-256 of the unit and a secret made once by the migration from
Postgres's strong random source (`security_secret`, readable by no role
the site uses), so the table never holds something a reader can turn back
into an address. An unblock of one address or /64, and a lift of an
address, clear that unit's counters, so its next event does not block it
again at once. While a lift lasts no rule blocks the address.

The proxy's list (`active_ip_blocks()`) holds every manual block and the
newest 10000 automatic ones. Only the automatic ones are capped, so a
flood of automatic blocks cannot push the operator's blocks off the list.
IPv6 /64 blocks sit in a set beside the single addresses, so they cost one
lookup, not a scan.

Two ways past a block: an address on `SECURITY_ALLOW_IPS` (never blocked,
by hand or automatically, and never counted toward an automatic block),
and a valid admin session on the admin paths only, so a signed in operator
can reach the console to lift a block that caught them. Signed out, an
operator caught by an automatic block (8 wrong admin passwords, or probe
paths typed by hand) waits out the hour unless their address is on
`SECURITY_ALLOW_IPS`. The console also refuses a block that covers the
operator's own address.

The address is the first entry of `x-forwarded-for`, or `x-real-ip`. On
Vercel the platform sets these and drops what the client sent. Behind any
other host they can be forged, and blocks and per address limits would be
easy to dodge there.

## 5. The console

`/admin/security`, with one window switch (7, 30, 90 days) for the counts:

- Tiles: sign ins, failed sign ins, rate limit hits, scanner probes,
  suspicious requests, blocked requests, addresses blocked, refused tokens,
  revoked devices, connect refusals, spend limit hits, deleted accounts,
  failed admin sign ins, admin memory views, and under More figures thin
  v4's cloud events (section 5.2). Folded rows count every hit.
- **Blocked addresses**: the live blocks with why, by whom (you or
  automatic), since and when they end, each with Unblock; and a form to
  block an address or range for an hour, a day, 7 days, 30 days or until
  lifted, with a reason.
- **Addresses, last 30 days**: each address with its suspicious and total
  hits, its three most common kinds, accounts touched, country and last
  seen, most suspicious first; a switch shows every address. Block a day
  is one press. The operator's own address is marked and has no button.
- **Recent events**: the newest 200, suspicious only or all, with the
  address, account, route and reason. Pressing an address puts it in the
  block form. A refused sign up that names its browser has a **Lift**: it
  lifts that device for 7 days and clears its count of accounts, so the
  browser may sign up again.
- **Lifts**: lift a device or an address from the sign up limits for 1, 7,
  30 or 90 days with a reason, and end a lift early. A device lift also
  deletes its `device_sign_ups` row, so its count of accounts starts again
  from zero. A lift also clears every limiter window of that key, lifts a block of exactly that address
  or its IPv6 /64, clears its automatic counters, and keeps the automatic
  rules off it while it lasts.
- Blocks that ended in the last 30 days, the sign ins and failures chart,
  the operator's own memory views, and any table with Row Level Security
  off.

Before the migration runs the console says so and shows the counts. The
counts by kind and day come from `admin_security_counts` (migration
`20261204000000_audit_fixes`), which adds the log up in the database, so a
flood of rows never cuts them short; before that migration the page reads
the rows, up to 200,000.

### 5.1 The quick security panel and the terminal

Press `s` anywhere in the panel for the quick security panel: find an
account by email, name, username, id or IP address, then block or unblock
it, block its last address or network, or lift a block, each after a
confirmation. Press `t` for the terminal, whose `security`, `blocks`,
`block` and `unblock` commands do the same from the keyboard. Both call
this console's own server actions, so the same session check, write limit
and events apply. The account search is `GET /api/admin/lookup`. docs/admin.md
describes both.

### 5.2 The cloud's events (thin v4)

coere-v2 docs/design/v4-thin.md 11 asks four kinds of the cloud, added by
migration 17 section T15a. The site writes each; apps/cloud writes none.
None has an automatic block rule, since the address is a person's.

| Kind | Suspicious | Written when | Where |
|---|---|---|---|
| `cloud_rate_limited` | yes | The cloud's front door refuses a call over a shared limit (per address, per account a minute or a day, upload bytes a day, frame sign ins per address) or a route's lane. Once a minute per key. | `src/lib/v1/cloud/door.ts` |
| `cloud_bulk_read` | yes | A call that reads a stored chat's text (`/transfer`, or `/app/call` with `getConversation`, `getRawJson`, `passage` or `memory.quote`) is the one that passes 2,000 such reads for its account in a UTC day, or 50,000 for every account together. The marks live in the shared limiter (`cloud.reads.user_day`, `cloud.reads.all_day`) and never refuse a read. | `src/lib/v1/cloud/reads.ts`, `door.ts` |
| `frame_session` | yes | A ticket becomes a frame session for a device that holds another live session, and none of them came from this address. Each session keeps the keyed hash of its address (`app_sessions.ip_hash`), never the address; `cloud_frame_session_note` answers. | `door.ts`, `live.ts` |
| `rules_refused` | no | A thin v4 extension refused a signed rules document (a bad signature, an unknown key, an older seq, a bad shape, too large). Its worker warns `Coere rules refused: <reason>`, its error report carries that here, and `POST /api/dev-errors` writes one event an hour per account and reason. Being offline is no refusal. | `src/lib/dev-errors/ingest.ts`, `src/app/api/dev-errors/route.ts` |

## 6. Headers

Every answer: `X-Content-Type-Options: nosniff`, `Referrer-Policy:
strict-origin-when-cross-origin`, `Strict-Transport-Security: max-age=63072000;
includeSubDomains`, a `Permissions-Policy` that turns off camera,
microphone, location, USB, serial, HID, Bluetooth, MIDI, motion sensors,
screen capture and topics, `Cross-Origin-Opener-Policy:
same-origin-allow-popups` and `X-Permitted-Cross-Domain-Policies: none`.
Public pages keep their frame policy (this site and Cal.com only, framed
only by this site). Private pages keep the nonce policy from the proxy with
`frame-ancestors 'none'`, now with `X-Frame-Options: DENY` too.

## 7. What this cannot do

- One account per device and sign ups per address raise the cost of many
  accounts; they cannot make it impossible. Clearing cookies, a new browser
  profile or a new network gets around them.
- Blocks are by address, or by /64 for IPv6. A botnet or a large VPN pool
  has many. The admin form's ceiling for everyone and the cap on new
  addresses in the log bound what rotation buys there; elsewhere the per
  address limits are as strong as the attacker's address supply is small.
- The suspicious rules catch common tools and probes, not a careful
  attacker. The real protections are the parameterized queries, Row Level
  Security, the server only keys and the per route checks; the front door
  only keeps noise out and makes it visible.
- The tests use a stand in for Supabase and PGlite for Postgres. They prove
  the logic, not the live project's settings.

## 8. Decisions

- **Limits in Postgres, not memory.** One function, one table, a keyed
  hash per key. Memory windows only when the database cannot answer.
- **Fail open on the block list, never shut.** A blocklist that fails shut
  takes the site down with the database.
- **The proxy now sees every page.** Public pages pass untouched and stay
  static; the cost is one in memory check per request.
  Next buffers a request body up to 10 MB for any route the proxy runs on.
  Vercel already caps a function's body at 4.5 MB, and memory files go
  straight to Storage through a signed link, so no route loses a byte.
- **Kinds as rows.** Two migrations of the same round can add kinds without
  one dropping the other's.
- **Automatic blocks in the database.** Every instance applies the same
  rule to the same counts.
- **Bursts are folded.** A flood writes about one row per 20 requests, and
  the weight keeps the automatic rules exact. New addresses past 60 a
  minute per instance share one row per kind every 10 seconds.
- **IPv6 counted by /64.** Limits, folds and automatic blocks all use the
  /64. A shared /64 is rare; endless addresses for one machine are not.
- **Automatic blocks for clear abuse only.** Probes, attack patterns and
  the admin form. Kinds the site already throttles never block.
- **Cross-site probes never weigh.** Refused and logged, never counted.
- **Raw addresses 30 days.** Long enough to see and block a pattern; after
  that only the keyed hash. Blocks hold the address only while live and 30
  days after.
- **Admin bypass on admin paths only, plus SECURITY_ALLOW_IPS.** A signed
  in operator can always reach the page that lifts a block. Signed out,
  only `SECURITY_ALLOW_IPS` guarantees it, so the owner should set it.
- **A ceiling for everyone on the admin password.** 30 failures an hour,
  then the form waits. A guesser can delay the operator, never get in.
- **A known network passes a spent username budget.** So others cannot
  lock an owner out of their account from their usual network.
- **No HSTS preload.** Preloading is hard to undo; the owner can add it
  later (docs/launch.md).
- **The analytics beacon keeps its memory filter.** A database hit per
  beacon would double the writes it guards.
- **A $10 ceiling for every account, in the database.** The ceiling is a
  `site_settings` row the Limits page edits, read by `reserve_spend` under
  the profile row's lock, so no number of instances or calls at once can
  pass it. It counts the whole UTC month, the first build included, and
  is held against every call's whole worst case with no overrun. A
  missing or broken row reads as $10, never as no ceiling. It applies to
  every plan, Team included, until the operator raises it
  (docs/accounts.md 8.10).
- **The plan's month is as hard as the ceiling.** The brief asked for the
  lower of the two; after the first build both are held the same way.
  The first build allowance, the daily and the lifetime limit keep their
  softer rules, since the ceiling bounds them within a month anyway.
- **A batch's whole worst case must fit the month.** Before, a batch could
  start while nothing was at the limit and pass it by its worst case. A
  first build near $10 may now see its tail batch refused as a spent
  month, where the old rule let it start.
- **A trigger behind the function.** The four argument `reserve_spend`
  and any direct write to `spend_holds` meet the same rule, so no older
  path can pass the ceiling.
- **Jev holds too.** Jev calls were metered only after the answer. They
  now hold about a cent first, like every call that spends.
- **A refusal fallback holds two runs.** Both runs of a call with
  `fallbacks: "default"` are billed, so its worst case adds a run on the
  dearest allowed model.
- **A held call is seen through its caller going.** A message that holds
  spend no longer follows the caller's signal upstream. Dropping the
  connection used to cut the call, and its hold was charged its expected
  cost while Anthropic may have billed the whole run, so an account holder
  could pass the ceiling many times over. Now the proxy waits for the
  answer and settles the real cost; a kept hold is charged its worst case
  unless its cost is known. The cost is server time on a call nobody
  waits for, bounded by the 285 second cut.
- **The worst case counts a token a byte.** Two bytes a token could be
  passed by dense text, found first with the free `count_tokens`, and a
  Haiku call near 100K tokens was held at the base price and settled at
  the long prompt price. Holds are now bigger, so fewer calls fit under
  the ceiling at once (27 Sonnet extractions from $0, not 38).
- **No token, no database write.** The `ai.ip` bucket is counted only for
  a header with a token's shape, so a flood with no token costs the
  database nothing.
- **The free calls are bounded by count.** `count_tokens` and batch reads
  start no spend, so no hold applies; the `ai.*` limits bound how many.

## 9. Contract for the other packages of this round

- Add limits as rows of `LIMITS` and call `hitLimit(name, subject)`.
- Add kinds with the insert in section 3 and to `SecurityKind` in
  `src/lib/security/events.ts`.
- One account per device and sign ups per address a day call
  `isLifted("device", deviceSubject(id))` and `isLifted("ip",
  ipSubject(address))` before refusing. `ipSubject` counts by unit (IPv4
  address or IPv6 /64), so pass the raw address and let it normalise.
- Log a refusal once per address and window (`securityOnce`), not once per
  try.
- A new kind gets an automatic rule only for clear abuse no limiter of the
  site already throttles. Add it to `security_auto_rule()`.
- `checkSignInLimit` and `rememberSignIn` in `src/lib/auth/sign-in-limit.ts`
  take any limiter with `hit` and `peek`; SEC-AUTH can call
  `rememberSignIn` after a right email code too.

## 10. Email codes, devices and the email log

Migration `20261203100000_email_auth`, runs after the security core.

- **Codes.** Six digits from `crypto.randomInt`, 10 minutes, 5 tries, used
  once, one new code a minute per step and address. A new code ends the
  older one only once its email went out (`auth_code_supersede`), so a
  send that fails leaves the code already in the inbox working. `auth_codes` keeps HMAC-SHA256 of the code's id and the code,
  keyed by a key made from `SECURITY_SALT`; the email address is a keyed
  hash too. `auth_code_take` counts the try in the database first and hands
  back the hash; the server compares it in constant time
  (`src/lib/auth/code.ts`), and `auth_code_use` lets only the first right
  try through. With 5 tries a code and at most 15 sign in codes and 20
  other codes a day to one address, a guesser gets at most 175 tries a day
  at a million values.
- **Two code budgets.** Codes anyone can ask for without a password (sign
  up, reset, adding an email, and every "already has an account" email)
  count per email and address pair (3 an hour) and per email (20 a day).
  Sign in codes, which follow a right password, have their own per email
  budget (5 an hour, 15 a day). Asking for resets or signing up with
  someone's address cannot spend that person's sign in codes. Someone with
  7 or more addresses can still spend one email's 20 other codes a day,
  which holds back its resets for the day; sign in is untouched, and the
  operator can set a password by hand.
- **Nothing waits on the server.** Between the form and the code, the step
  (the password included, for sign up and a new device) rides in
  `coere_pending`, AES-256-GCM sealed with its own key, HttpOnly,
  SameSite=Strict, 15 minutes. The account is made only after a right code.
- **No oracle.** Sign up with an email that has an account sends "you
  already have an account" instead of a code and still shows the code step;
  adding an email another account holds works the same way, and one account
  may try 10 addresses an hour. Reset always answers the same words after
  at least 2.5 seconds and sets the same step cookie, a failed send
  included; its email goes after the answer (`after`), so Resend's speed
  never shows, and before the migration it says email is not set up for
  every name alike. Sign in sends a code only after a right password, and
  sets the device cookie before the lookup, so a wrong name and a wrong
  password set the same cookies and wait alike.
- **Up to 3 accounts per browser.** `coere_device`: 16 random bytes and an
  HMAC-SHA256 signature, HttpOnly, 400 days. `device_sign_ups` keeps the
  limiter's keyed hash of the id, so `security_lifted('device', ...)` and
  the console's lift name the same key, and counts the browser's live
  accounts (`device_sign_up_accounts`, one row per account). The limit is
  `site_settings` `sign_up.device_accounts` `{"max": 3}`, read by
  `device_sign_up_limit()`, and the refusal says it ("Up to 3 accounts per
  browser"). Deleting an account, by any path, ends in `auth.users`, whose
  cascade frees its place; the row goes at 0. A device lift clears the
  count (`20261216000000_device_accounts`). Accounts per address a day use `sign_up.ip_day`; the address lift
  lets an address past it. Both are checked when the code is sent and again
  when the account is made, where the day's place is taken in one limiter
  step before the account is made and given back if it is not, so sign ups
  finishing at once cannot all read a count below 3.
- **Trusted devices.** A right code trusts the device while the account
  signs in on it once every 30 days. A reset forgets them all.
- **Events.** `code_sent`, `code_failed` (suspicious, at most once a minute
  per address), `sign_up_refused` (suspicious, at most once an hour per
  address and reason, naming the device id so the operator can lift it),
  `password_reset`, `email_set`, `device_trusted`, `email_bounced` (from the
  webhook) and `email_failed`. None gets an automatic block: the limits
  above already throttle each step. No row holds a code, a password or an
  email body.
- **The email log.** `email_log` keeps the address, kind, status and
  Resend's id for 90 days, for the admin Email page. Never the body or the
  code. The webhook at `/api/email/resend` reads only events signed with
  `RESEND_WEBHOOK_SECRET` (Svix: HMAC-SHA256 over id, time and body, 5
  minutes either way), and moves a message's status forward only.
- **Upkeep.** `email_auth_upkeep()` deletes codes a day old, devices not
  used in 30 days and log rows past 90 days. `auth_code_start` runs it now
  and then; with pg_cron it runs every hour.

What this cannot do: clearing cookies, a new browser profile or a new
network gets around one account per device and the per address day. An
email code proves an inbox, not a person. The checks use the local sink and
the stand in for Supabase; they prove the logic, not Resend's delivery or
the live project's settings.

Decisions:

- **The password waits in a sealed cookie, not the database.** The brief
  says the account is made only after a right code. Sealing keeps the
  password off every table and log; the cookie is HttpOnly, Strict and gone
  in 15 minutes.
- **Codes are compared in TypeScript.** The database counts the try
  atomically and hands back the hash, so the comparison never depends on
  how Postgres compares text.
- **A trusted device slides.** Trusted while used once every 30 days, as
  the brief words it ("a device this account has not used in the last 30
  days"), rather than a fixed 30 days from the code.
- **Sign up without a cookie is refused.** A browser that keeps no cookie
  would be a new device on every try.
- **Email off means codes off, not sign in off.** Without Resend, sign up
  is closed and sign in works with the password alone, so a missing key
  never locks everyone out.
- **Sending fails closed.** When Resend refuses a code on a new device, the
  sign in waits; it never skips the code.
- **A reload reopens the code step.** A second sign in or sign up within a
  code's minute opens the code step of the code already sent, read from
  the sealed step cookie, instead of refusing.
- **Confirm email on in Supabase.** Off, a signed in person could change
  their own address straight through Supabase with no code.
- **The extension gets no install id.** It has no sign in of its own: it
  connects from a signed in coere.ai tab, where the device cookie already
  applies. Sending an install id would need an extension change, and the
  extension's rule is no change in this package.

## 11. The security audit's fixes (2026-12-02)

The audit of 2026-12-01 (the Cloudflare security audit method) confirmed
these on the site. Each has a test that failed before its fix.

| Finding | Fix | Test |
|---|---|---|
| Unmetered first build batches could hold the site's first build budget full for every new account | A batch counts toward the budget only for its first 24 hours, each account's batches at most its first build allowance (`20261204000000_audit_fixes.sql`) | `checks-audit-fixes.mjs` |
| The first build budget counted no calls in flight, so many accounts calling at once all passed it | Every first build hold counts at its expected cost, under one transaction lock | `checks-audit-fixes.mjs` |
| A copied device token could accept an organization invite and turn sharing on | Both need a web session; `/account` gains Join and Turn on (`src/lib/v1/web-only.ts`) | `web-only.test.ts` |
| The admin analytics Open page link took a `//host` path | `sameSitePath` in `safePath`, the page scope and the link | `validate.test.ts` |
| The admin cookie was a fast, unsalted check of `USER` and `PASSWORD`, and sign out never ended it | Key with the server secret (scrypt without one); sign out ends earlier cookies | `session-token.test.ts` |
| A flood of security rows cut the console's counts short | `admin_security_counts` adds them up in the database; refusals were already logged once per window (security core) | `checks-audit-fixes.mjs` |
| The Jev route forwarded the caller's raw bytes | It forwards the checked body written out again, and sizes the hold by it (the hold itself came with the spend cap) | `jev-rules.test.ts` |
| The prompt allowlist only reported | Enforced for the Free plan and any unknown plan, with each listed prompt bound to one system block and `max_tokens` at most 16,000; Ultra and Team still report (docs/accounts.md 8.4) | `prepare.test.ts`, `ai-gate.test.ts` |
| Device tokens survived a password change | `/account`'s password change revokes every device | `password-change.test.ts` |
| A .coere file of very many tiny entries held a function for minutes | At most 50,000 entries, counted before any is skipped | `hostile-files.test.ts` |
| Upload addresses asked for before any upload could each fill Storage | One fixed staged path per account, signed with upsert | `hostile-files.test.ts`, `upload-rules.test.ts` |
| Repeated ids in a member's part made the org merge quadratic | Each id base remembers its next number | `hostile-files.test.ts` |
| A commit racing "backup off" put the member's part back in the org graph | The org graph counts only members whose backup is on, read fresh on every write and merge | `hostile-files.test.ts` |
| A Health catalog folder moved to another section went to the org | Folders sensitive by catalog kind, and those below them, never leave, as the extension's `cloudLeftOut` counts them | `hostile-files.test.ts` |
| One member's inflated importance crowded out the org answer | Importance read as 0 to 5; kept facts shared fairly among members | `hostile-files.test.ts` |
| Account deletion revoked devices last | Backup off and devices revoked first; the folder swept again after the user | `hostile-files.test.ts` |

What these do not settle, since the deciding fact is outside the code:
whether Vercel overwrites a client's forwarded address headers, how
Anthropic bills a call its caller cut, Supabase Auth's shared limits and
its reauthentication setting for a password change, and the platform's
concurrency. docs/launch.md lists what the owner checks.

## 12. Growth round (2026-12-03)

The growth round (`docs/accounts.md` 17) adds five public paths, each held
by the shared limiter above, none of which reads a session or opens
anything on its own:

- `POST /api/v1/install` takes a made up install id as readily as a real
  one. That inflates the installs reported and opens nothing: the sign up
  gate it feeds is a funnel, not a security boundary, and the admin pages
  say "installs reported". It stores no address or user agent and logs no
  id.
- `POST /api/growth/open`, `GET /api/growth/start` and `GET /r/<code>`
  answer the same whether a code exists, skip known bots, and write the
  growth cookie only for a live invite or a code that names an account.
- `/goodbye` marks an install removed only for the id in its address: a
  random 122 bit value only that browser and coere.ai know. Its note is
  free text, shown to admins only, trimmed after 12 months, never logged.

**The growth cookie**, `coere_growth`, is sealed with AES-256-GCM under
its own label (`growth-v1`) and the server secret, HttpOnly, Secure in
production, SameSite=Lax (it must ride along when the store sends the
person back) and 30 days. It holds codes only, never an account. Without a
server secret nothing is set, and codes work only typed.

**Invite codes** are 128 bits, so guessing one is hopeless; they are kept
plainly in a server only table so an admin can copy a link again, and are
never logged. A leaked database would leak live links, and a link only
gives a free plan to a new account. **Referral codes** are 40 bits so they
can be typed; they are not secret, name no one, and typed checks are held
to 20 an hour from one address.

**Self referral** is checked against data already kept (trusted devices,
device sign ups, linked installs, and the 30 days of security event
addresses), so no new network data is stored per account. A household on
one /24 is a likely false block; admins restore it.

Admin writes on `/admin/custom` and the referral review go through
`adminAction` (`admin_action.ip`).

**Invite only and shared links.** While invite only is on, a sign up takes
one use of its invite in the database (`growth_invite_claim`, a
conditional `uses < max_uses` update, file 15 section I) right before its
account is made, so people who share a one use link cannot all get an
account: exactly one gets the use and the rest are refused with no account
made. The use goes back if the account is not made, and
`growth_sign_up_settle` turns it into the redemption in one transaction so
it is counted once. A hold left by a sign up that died goes back after 30
minutes. As a second line, an account made while the lock is on is removed
again (as when the device claim fails) when its invite did not redeem:
the invite ended in the seconds between, the redeem failed twice, or the
database does not have section I yet. Its device stays marked, as for any
deleted account.

## 13. The request forms (admin round)

Three public forms write to the database without an account: Contact (the
pop up and `/contact`), Request access (`/request-access`) and a job
application (`/careers/<role>`). Each is a server action
(`src/lib/requests/actions.ts`) with the same guards, in this order
(`src/lib/requests/submit.ts`):

1. **A honeypot**, the field `website`, off screen, out of the tab order
   and hidden from screen readers. Any value in it is answered as if sent;
   nothing is stored, counted or emailed, so a bot learns nothing.
2. **The fields**: caps on every field (as the tables check again), an
   email check, a known topic or role, consent for an application. A field
   error costs no limit.
3. **A minimum fill time.** When a form opens it asks the server for a
   token: the time, signed with HMAC-SHA256 under the server secret. A
   send under 3 seconds after it, or with no token, a forged one or one
   over 6 hours old, is refused with a line to try again. A bot must ask
   for a token and wait.
4. **The shared limiter**: `contact.ip` 5 each 10 minutes, `access.ip` and
   `apply.ip` 5 an hour, and `request.email` 3 an hour for one address
   across all three, so nobody fills someone else's inbox with thank you
   emails.

No CAPTCHA. Each row keeps the keyed hash of the address (`ipHash`), never
the address.

**Emails to strangers carry fixed words.** The thank you for Request
access and for an application, the approval and the optional decline
(`src/lib/email/classic.ts`) put nothing a person typed into the email, so
the forms cannot send someone else a message of an attacker's choosing.
Request access sends its thank you once per address: a second request from
the same address stores nothing and sends nothing. The approval's button
takes only an invite link the server made. The notice to
`ADMIN_NOTIFY_EMAIL`, off when unset, does carry what was typed, every
value escaped.

**Resumes** go through the server only. The action reads the size first
and never reads a file over 4 MB, then checks the first bytes: `%PDF-`, the
Word 97 to 2003 header, or a ZIP holding `[Content_Types].xml` and
`word/document.xml`. A declared type that the bytes contradict is refused.
The file is stored as `<32 random hex>.<pdf|doc|docx>` with the type found,
never the name the browser sent, in the private bucket `resumes`, which has
no storage policy (4 MB and the three types set on the bucket too). Admins
download through `GET /api/admin/hiring/<id>/resume`, which checks the
admin session and redirects to a signed address that works for 60 seconds
and downloads under the applicant's name, made safe. A row that fails to
save removes its upload, and the hourly `requests_upkeep` lists any file
no row points to, which the proxy's upkeep removes.

4 MB, not the 5 asked for: a Vercel function takes at most 4.5 MB in one
request, so `serverActions.bodySizeLimit` is 4.4 MB.

**Kept**: contact requests 12 months after they arrive, access requests 12
months after the decision (or after they arrive while they wait),
applications and their resumes 12 months after they arrive
(`delete_after`). `requests_upkeep()` keeps these at most once an hour.

**Admin side**: `/admin/inbox`, `/admin/access` and `/admin/hiring` read
through `adminRoute`; every change goes through `adminAction`
(`admin_action.ip`), the admin route test walks the new routes, and
`src/lib/admin/request-actions.test.ts` holds every action to the session.
Approving goes through the Custom page's `createInvite`, which checks the
session again.


## 14. Email campaigns (2026-12-04)

The admin Email page sends HTML email to lists (`docs/admin.md` 12). What
holds it:

- **Admin only.** Every data route under `/api/admin/email` goes through
  `adminRoute` (a bare 404 without the session; the admin route test walks
  them all), and every change is an `adminAction`: the session again, the
  admin write limit, and for a campaign `email_campaign.ip` (20 an hour) and
  for a check copy `email_campaign_check.ip` (30 an hour). Starting a
  campaign writes `email_campaign_sent` with the campaign id, the count
  and the audience, never an address. The server counts the audience again
  and checks the typed SEND itself; the page's count is never trusted, and
  when the page or the assistant's card passes the count it showed, a
  rebuilt audience larger than that is refused. A pasted list is held to
  5,000 addresses and 320,000 characters on the server.
- **The HTML is cleaned** on save and again on every send (scripts, event
  attributes, `javascript:` and other links, frames, forms, external CSS,
  unsafe styles). The preview is an `<iframe sandbox="">` with no scripts
  and no same origin, under the admin pages' nonce policy, so a pasted
  template cannot act in the panel even before it is cleaned. Values put
  into a template are escaped for HTML. A variable may be a whole address
  only as `{{unsubscribe_url}}` or `{{site_url}}`; any other in a link or
  source must follow a written out http, https or mailto start, so a name
  or username filled in later can never become a `javascript:` link. CSS
  escapes are decoded before the `@import` test (`@\69mport` is caught),
  and an at rule with an escaped name goes.
- **Unsubscribe tokens** are the address and the campaign signed with
  HMAC-SHA256 under a key made from the server secret for this one use
  (`email-unsubscribe`), compared in constant time. A token cannot be made
  for an address without the secret, so nobody can unsubscribe someone else
  in bulk. Opening the link (GET) records nothing: it shows a Confirm
  unsubscribe button that posts. A POST records it, the page's button or
  the RFC 8058 one click (`List-Unsubscribe=One-Click`) a mail app sends,
  so a link scanner that opens every link unsubscribes nobody. Recording is
  held to `email_unsubscribe.ip` (60 a minute), a bad token gets the same
  page shape, and `email_unsubscribed` is logged with the campaign, never
  the address. The page sets its own policy: `default-src 'none'`, inline
  styles only, `form-action 'self'`.
- **Suppressions hold at send time.** `email_campaign_claim` fails any
  queued row whose address was suppressed after the campaign started (an
  unsubscribe while it was paused, say) before it takes a batch, so it is
  never sent.
- **No double send.** Each batch goes to Resend with an Idempotency-Key per
  campaign and batch; a retried batch is the same rows rendered from the
  campaign's own copy, so Resend answers the first ids for 24 hours. A batch
  is claimed under an advisory lock per campaign.
- **The webhook** keeps its Svix signature check, 5 minute window and the
  64 KB body cap; opens and clicks only set times and counts. Its limit is
  raised to 3,000 a minute per address, since a campaign's opens arrive in
  bursts and Resend retries a 429. A click's address is never stored.
- **Addresses** live in `email_log` (90 days), the campaign recipients
  (400 days) and the suppressions (kept, so an unsubscribe holds). All are
  server only tables with Row Level Security on and no policy. The Outbound
  view masks each address until the admin clicks it, and the assistant's
  email tools hide addresses in what they read.
- **The assistant's cards show what Allow sends.** A template card shows
  the cleaned HTML in the same sandboxed frame and lists every link and
  image host; an assistant drafted template may load images only from the
  image bank. A campaign card shows the count, who is left out and, for a
  pasted list, the first 5 addresses masked; past 50 addresses the admin
  types SEND on the card, which the proposal never fills in. The access
  approval card shows the masked email and the company. The assistant's
  own AI spend counts aborted and failed rounds, and stops new calls while
  a usage row cannot be written (`docs/admin.md` 10.4).

## 15. Connect with no press (2026-12-04)

`/connect` used to make a connect code only after the person pressed
Connect Coere, so a link someone else made could not connect this
browser's Coere by itself (`docs/accounts.md` 4, step 4). It now connects
by itself only when Coere in this browser vouches for the request, and
keeps the press for everything else.

**The rule.** The page sends Coere two messages through the bridge it
already had, and waits at most 4 seconds: `coere.hello`, and a probe,
`coere.connect` with an empty code and the address's `state`. It connects
with no press only when all of these hold:

- the probe answered exactly `{ ok: false, reason: 'exchange' }`, which
  the extension gives only when the state matches its one pending, fresh
  request (it checks the state before the code, and an empty code makes
  no trade);
- Coere is signed out or already uses this account, or the `coere_connect`
  cookie holds this state because the person signed in or made the
  account on the way here;
- this tab has not already connected this request on its own
  (`coere.connect.auto` in session storage, written before the try; a
  browser that keeps none gets the button).

**Why it opens no hole.** The state is 16 random bytes that only this
browser's Coere holds, in `chrome.storage.session`, where pages and
content scripts cannot read it. A link from anyone else carries a state
Coere does not hold, so the probe answers `state`, the page shows the
button and the warning, and nothing is made. A forged or replayed probe
answer gains nothing either: the real `coere.connect` is checked by Coere
against the same state before any trade, the code is bound to the
address's PKCE challenge, which only Coere's verifier meets, and the code
never leaves the page. The connect action runs every check it ran after
a press: the session, the address, the extension id list, the per account
code limit. If a later extension ever answered the probe differently, the
page falls back to the button, or at worst sends a code Coere then
refuses.

**What still needs the press.** A link Coere did not open, a request Coere
no longer holds, Coere signed in as another account (unless the person
just signed in for this request), a reload after an unfinished try, a
browser with no bridge, and no answer in 4 seconds, which also says
"Coere did not answer in time."

**The cookie.** `coere_connect` is HttpOnly, SameSite=Lax, Secure in
production and 15 minutes, set only by the sign in and sign up actions
when their `next` is a `/connect` address, and cleared once a code is
made. A page script can neither set nor read it. It holds the request's
state and nothing about the person.

## 16. The table browser (2026-12-04)

The Database page reads and edits rows (`docs/admin.md` 13). It is the
most powerful page of the panel, so:

- **Admin only.** The three data routes (`schema`, `rows`, `row`) go
  through `adminRoute` (a bare 404 without the session; the admin route
  test walks them) and every row read counts against
  `admin_rows_read.ip` (600 a minute). The three writes are
  `adminAction`s: the session again, the admin write limit and
  `admin_rows.ip` (60 a minute). `src/lib/admin/db-actions.test.ts` holds
  them to the session.
- **No SQL from input.** Reads and writes are supabase-js query builders
  with the server key. The table must be one PostgREST lists; every column
  must be one of that table's; every value is checked against its type
  (`values.ts`); a row is matched with one `eq` per primary key column and
  nothing else, and a write must name the whole key. An update changes no
  key column. A delete names at most 50 rows.
- **Hidden columns never leave the database.** Columns named with hash,
  secret, token, key, code, password, salt, seal or signature that hold
  text, bytes, JSON, a uuid, a list or an address are left out of every
  select, never sorted or filtered on, and never written here (`key`
  spares foreign keys and names ending in `_id`). Emails are masked on the
  server; one is shown only when the admin clicks it, through the same
  limited route. Neither is ever edited here.
- **Read only tables.** Views; tables without a primary key, or whose key
  is hidden or an email; the security log, its kinds and its secret.
  Accounts are deleted only through `deleteAccount` on the account's page
  and made only by signing up. `auth` and `storage` are not exposed, so
  they are never shown or written.
- **Every write is logged before it runs**: `admin_row_updated`,
  `admin_row_inserted` or `admin_row_deleted`, at route `/admin/database`,
  with the table, the row's key and the column names, never a value (key
  values are never hidden columns). A delete logs one row per row. When
  the log row is refused, nothing is written. The kinds come from
  migration file 15, section D.
- **Read only** is on each time the page opens. It guards against a slip;
  the server checks everything whatever the page sends.
- **No new public route.** Everything is under `/api/admin` and the admin
  pages.

## 17. Browser errors (dev round)

The admin Dev page (`docs/admin.md` 14) collects errors and warnings
from browsers. Anyone can post to its route, so:

- **What is captured.** Uncaught errors, unhandled promise rejections,
  `console.error` and `console.warn`, on coere.ai's pages and in Coere's
  own extension pages, service worker and offscreen document (v4 only).
  Never in a content script on a chat site. Nothing patches `fetch`,
  `XMLHttpRequest` or `WebSocket` on another site; coere.ai's own pages
  and the web Console wrap their own fetch, and a 5xx from the site's
  `/api/` routes is reported as its method, route (ids as `:id`, no
  query) and status alone. The server writes its own errors (source
  server) through the same scrub, folded in memory and capped at 30 rows
  a minute an instance. A console argument that is not a
  string, a number or an Error is written `<object>`, never its contents.
  An error thrown by another extension's script on the site is dropped.
- **Scrubbed twice.** In the page before it is sent, and again on the
  server before it is stored (`src/lib/dev-errors/scrub.ts`): a URL loses
  its query and hash, ids in a path become `:id`, emails, uuids, runs of
  six or more digits and anything shaped like a key or a token (Coere's
  device token, `sk-` keys, JWTs, bearer values, long mixes of letters
  and digits) are replaced, a quoted run of 25 characters or more becomes
  `<text>`, and the message is cut to 300 characters and the stack to 8
  frames of 1,500. A site page is stored as its scrubbed path; an
  extension page only as one of five names (worker, offscreen, console,
  onboarding, popup).
- **Bounded in the page.** One batch at most 5 seconds after its first
  report, or as the page hides; 20 reports a batch, 30 a minute, 100 a
  page load, and one fault at most 5 times a load. Repeats fold into one
  report's count. The site sends with `sendBeacon` (a keepalive fetch
  where it is missing); the extension with a keepalive fetch from its
  worker, to the site it already talks to, with no new permission.
- **The route.** `POST /api/dev-errors` refuses a missing user agent and
  any bot (`botFromUa`) with 403, then counts the address: a first filter
  in the instance's memory (30 a minute), then the shared limiter,
  `dev_error.ip`, 60 a minute (429). The body is read under 16 KB (413)
  and checked: version 1, a source of `site` or `extension`, a page,
  between 1 and 20 events of a known kind with a message (400). A site
  batch with an Origin must come from this host; an extension batch from
  `chrome-extension://` or with no Origin (403).
- **Who.** A site batch carries the session cookie as any request does;
  the route reads the account from it with `getClaims`, checked by its
  signature. An extension batch carries the device token from the worker
  and goes through `device_auth`. Anything else, and any lookup that
  fails, is stored as anonymous. No address, user agent or visitor id is
  stored: only the browser and operating system families read from the
  user agent, and the app's version.
- **Stored and kept.** Section E of migration file 16:
  `dev_error_groups` and `dev_error_events`, Row Level Security on and no
  policy, written by `dev_error_record` with the server key alone. A fault
  past 200 reports an hour stops adding rows; the newest row's count takes
  the rest. Reports older than 30 days are deleted by
  `dev_errors_upkeep`, which the proxy's hourly turn calls, then the
  groups left empty. Deleting an account leaves its reports, anonymous.
- **Admin only to read.** `GET /api/admin/dev` is an `adminRoute`, and
  Resolve and Reopen are an `adminAction` (`setDevErrorStatus`). A resolve
  is not a security event, so it writes none.
