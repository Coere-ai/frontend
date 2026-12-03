# Decisions

Earlier site decisions live in coere-v2's `docs/decisions.md`, as the
"coere.ai (...)" entries. From the growth round on, the site logs its own
here. Newest first.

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
