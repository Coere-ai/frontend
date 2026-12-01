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

**A username others spent.** `sign_in.user` is checked before the password,
so a few machines that know a username could spend its 50 and keep its
owner out. A right password marks the network it came from
(`sign_in.known`, `src/lib/auth/sign-in-limit.ts`). When the username's
budget is spent, a try from a marked network is still let through to the
password check; only its address limit holds. The mark's window is fixed,
so it lasts up to 7 days from the first sign in that set it. The email
code step of the next package can replace this with a trusted device.

**The admin password is one shared secret.** A limit per address does not
stop a guesser with many addresses. Once 30 tries from every address
together failed in an hour, the form refuses everyone until the hour ends,
except an address on `SECURITY_ALLOW_IPS`. The trade: a guesser can keep
the operator out of the form, never in. Set `SECURITY_ALLOW_IPS` to the
operator's own network, and a signed in operator keeps their session.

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
  every limiter window of that key, lifts a block of exactly that address
  or its IPv6 /64, clears its automatic counters, and keeps the automatic
  rules off it while it lasts.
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
