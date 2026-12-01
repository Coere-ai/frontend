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
| Automatic blocks | `security_auto_rule()` inside `security_note()` |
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
(`ip:<address>`, `user:<id>`, `username:<name>`, `email:<address>`,
`device:<id>`), keyed by `SECURITY_SALT`. The same thing has the same key in
every bucket, so a lift clears it everywhere. The table holds no address,
email or username: a check refuses a key that is not hex.

When the database cannot answer (no settings, the migration not run, an
outage) the same rule runs in the instance's memory. It is weaker, but it
never fails open and never locks everyone out.

The limits (`LIMITS` in `limit-core.ts`):

| Bucket | Limit | Guards |
|---|---|---|
| `sign_in.ip` | 10 in 15 minutes | every sign in and current password check, per address |
| `sign_in.user` | 50 in 15 minutes | the same, per username, counted only while the address is within its own 10 |
| `sign_up.ip` | 10 an hour | sign up attempts per address |
| `admin_sign_in.ip` | 10 in 15 minutes | the `/admin` sign in form |
| `admin_action.ip` | 120 a minute | every admin write |
| `admin_security.ip` | 30 a minute | blocks, unblocks and lifts |
| `token.ip` | 20 a minute | `POST /api/v1/auth/token` |
| `connect_code.user` | 20 in 15 minutes | connect codes per account |
| `org_invite.user` | 30 an hour | organization invites per account |
| `interest.ip`, `interest.email` | 5 a minute | the Connect and Teams interest forms |
| `waitlist.ip`, `waitlist.email` | 5 a minute | the developer waitlist |
| `export.user` | 5 an hour | Download my data |
| `memory_file.user` | 20 an hour | Download memory file links |

Later packages add their own rows: the email code steps, sign up per day,
and the AI routes. Two limits stay in memory on purpose: the per device
per minute lanes of the AI routes (the spend gate and the live holds cap
bound those; the AI route limits are their own package), and the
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

No row holds a password, code, token, chat, memory, title or anything a
person typed. A suspicious request's row names the rule it matched (for
example "SQL injection"), never the request text.

The raw address is kept 30 days. After that `security_forget_old_ips()`
sets it to null and only the keyed hash stays, for the 25 months the row is
kept (section 15 of docs/accounts.md). It also deletes blocks and lifts that
ended more than 30 days ago. It runs now and then from `security_note()`
and from the console's reader, so it needs no scheduler.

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

The block list is held in memory per instance and read from
`active_ip_blocks()` at most every 30 seconds. There is no database read per
request. A new instance waits at most 1.5 seconds for its first list; the
request that finds the list stale waits at most 250 ms for the fresh one,
then the stale list answers. If the database cannot answer, the site stays
open. So a new block or unblock holds everywhere within about 30 seconds.

A block covers one address or a range. A range wider than /8 (IPv4) or /32
(IPv6) is refused, by the form and by a check in the table.

Automatic blocks: `security_note()` counts each address's events of one
kind with the shared limiter. Past the rule it blocks the address for an
hour, or a day once it was blocked automatically twice in the last 7 days.
The address is blocked on the hit after the number below.

| Kind | Hits | In |
|---|---|---|
| `scanner_probe` | 20 | 10 minutes |
| `suspicious_request` | 20 | 10 minutes |
| `sign_in_failed` | 20 | an hour (the sign in limit allows 10 in 15 minutes, so this is an address that keeps failing at the limit) |
| `admin_sign_in_failed` | 8 | 15 minutes |
| `rate_limited` | 60 | 10 minutes |
| `token_rejected` | 120 | 10 minutes |
| `connect_refused` | 60 | 10 minutes |

Two ways past a block: an address on `SECURITY_ALLOW_IPS` (never blocked,
by hand or automatically, and never counted toward an automatic block),
and a valid admin session on the admin paths only, so the operator can
always reach the console to lift a block that caught them. The console also
refuses a block that covers the operator's own address.

The address is the first entry of `x-forwarded-for`, or `x-real-ip`. On
Vercel the platform sets these and drops what the client sent. Behind any
other host they can be forged, and blocks and per address limits would be
easy to dodge there.

## 5. The console

`/admin/security`, with one window switch (7, 30, 90 days) for the counts:

- Tiles: sign ins, failed sign ins, rate limit hits, scanner probes,
  suspicious requests, blocked requests, addresses blocked, refused tokens,
  revoked devices, connect refusals, spend limit hits, deleted accounts,
  failed admin sign ins, admin memory views. Folded rows count every hit.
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
  block form.
- **Lifts**: lift a device or an address from the sign up limits for 1, 7,
  30 or 90 days with a reason, and end a lift early. A lift also clears
  every limiter window of that key and lifts a block of exactly that
  address.
- Blocks that ended in the last 30 days, the sign ins and failures chart,
  the operator's own memory views, and any table with Row Level Security
  off.

Before the migration runs the console says so and shows the counts.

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
- Blocks are by address. A botnet or a large VPN pool has many.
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
  the weight keeps the automatic rules exact.
- **Raw addresses 30 days.** Long enough to see and block a pattern; after
  that only the keyed hash. Blocks hold the address only while live and 30
  days after.
- **Admin bypass on admin paths only, plus SECURITY_ALLOW_IPS.** So a
  mistyped password or an automatic block can never lock the operator out
  of the page that lifts it.
- **No HSTS preload.** Preloading is hard to undo; the owner can add it
  later (docs/launch.md).
- **The analytics beacon keeps its memory filter.** A database hit per
  beacon would double the writes it guards.

## 9. Contract for the other packages of this round

- Add limits as rows of `LIMITS` and call `hitLimit(name, subject)`.
- Add kinds with the insert in section 3 and to `SecurityKind` in
  `src/lib/security/events.ts`.
- One account per device and sign ups per address a day call
  `isLifted("device", deviceSubject(id))` and `isLifted("ip",
  ipSubject(address))` before refusing.
