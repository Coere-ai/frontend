# Coere v4: accounts at coere.ai

Status: **the contract for the first build.** The coere-v2 repository holds
the extension side. The coere.ai website (the `frontend` repository) holds the
site side. Both repositories keep a copy of this file: here as
`docs/design/v4-account.md`, and in the frontend repository as
`docs/accounts.md`. When one copy changes, change the other one too.

This replaces the parts of coere-v2's `docs/design/hosted-service.md` that it
names. An account is a username, an email and a password, through Supabase
Auth, and coere.ai sends its own 6 digit codes by email through Resend. It is not Google through Auth.js. The site is the separate Next.js repository, not an `apps/web`
workspace in coere-v2. The extension gets its token from a coere.ai tab,
not from `chrome.identity`.

The writing rules of CONTRIBUTING.md apply to every line here.

## 1. What v4 is

v4 is v2 with no API key in the build. Every model request goes to
coere.ai, which checks the person's token, adds Coere's own key, forwards
the request and counts the usage. The person's account lives on coere.ai.
The dashboard moves there too.

| | v2 and v3 | v4 |
|---|---|---|
| Build switch | `COERE_VERSION=2` or `3` | `COERE_VERSION=4` |
| Who pays for Claude | The person, with the key in `.env` | Coere, under the person's account |
| Where the key lives | The engine worker's bundle | Only on the coere.ai servers |
| Who the person is | Nobody | A coere.ai account (email) |
| Claude requests go to | `https://api.anthropic.com` | `https://www.coere.ai/api/v1/anthropic` |
| Jev requests go to | `https://api.typesafe.ai` | `https://www.coere.ai/api/v1/jev` |
| Dashboard | `console.html` in the extension | `https://www.coere.ai/dashboard`, with the local pages it cannot hold |
| Memory copy | None (v2), the person's own server (v3) | A `.coere` file in the person's folder of a Supabase Storage bucket |
| v3 access layer and Apps | v3 only | Not in v4 |

v1, v2 and v3 do not change. A v1 build stays byte identical. v4 has no
Teams edition yet.

The site always uses `https://www.coere.ai`. The apex `coere.ai` answers
with a 308 to www, and a browser drops the `Authorization` header when a
redirect crosses origins, so the extension must never call the apex.

## 2. Names and formats

| Thing | Format |
|---|---|
| Site origin | `https://www.coere.ai`. A build may name another with `COERE_SITE_URL` (for `next dev`, `http://localhost:3000`). |
| API base | `<site>/api/v1` |
| Device token | `coere_dev_` followed by 43 base64url characters (32 random bytes). The counted logger already refuses the prefix. |
| Connect code | `coere_code_` followed by 43 base64url characters (32 random bytes). Lives 5 minutes, works once. |
| Stored token or code | The lowercase hex SHA-256 of the whole string. The plain value is never stored on the server. |
| Token hint | The last 4 characters of the token, shown in the device list. |
| PKCE | `verifier` is 43 base64url characters (32 random bytes). `challenge` is base64url(SHA-256(verifier)) with no padding. |
| `state` | 22 base64url characters (16 random bytes). |
| Extension id | `chrome.runtime.id`, 32 letters a to p. |
| Money | Integer micro dollars (`*_micros`), 1 USD = 1,000,000. |
| Months | The first day of the month in UTC, as a `date`. |
| Install id | A lowercase UUIDv7 the v4 extension makes on install (`xxxxxxxx-xxxx-7xxx-[89ab]xxx-xxxxxxxxxxxx`): its first 48 bits are the millisecond it was made, the rest random. Kept in `chrome.storage.local['coere.install']`. Sent only in the install ping (8.13), the connect address (`i`, section 4), the goodbye address and the `coere.hello` answer. |
| Invite code | 22 characters of base62 (16 random bytes, 128 bits). The only key to an invite. Link: `https://www.coere.ai/welcome/<code>`. Stored plainly in a server only table, so an admin can copy the link again; never logged. |
| Referral code | 8 characters of lowercase Crockford base32 (no `i`, `l`, `o`, `u`; 40 bits). Not a secret: it names no one. Link: `https://www.coere.ai/r/<code>`. Typed codes are read with `o` as `0` and `i`, `l` as `1`. |
| Growth cookie | `coere_growth`: the invite or referral a browser opened and the link's campaign, sealed with AES-256-GCM (label `growth-v1`), HttpOnly, SameSite=Lax, 30 days or until an account is made with it. |

## 3. Sign in on the site

All of it runs on the server. The browser never talks to Supabase, so the
site's rule that only the server connects still holds, and the content
security policy keeps `connect-src 'self'`.

### 3.1 Ways in

An account is a username, an email and a password. coere.ai sends its own
6 digit codes by email through Resend (section 12); Supabase sends no mail.
A code comes from the operating system's strong random source, lasts 10
minutes, allows 5 tries and works once, and only a keyed hash of it is
stored (`auth_codes`, migration `20261203100000_email_auth`), compared on
the server in constant time. A new code for the same step and address can
be sent once a minute. Once a new code's email has gone out the older one
stops working; a send that fails leaves the older one working.

1. **Create an account.** `/sign-up` asks for a username, an email and a
   password typed twice (at least 10 characters). The server checks the
   username is free, the device and network rules (3.1.1), and sends a code
   to the email. The step waits in `coere_pending`, a sealed, HttpOnly,
   SameSite=Strict cookie that lasts 15 minutes; nothing but the code's
   hash is stored. Only a right code makes the user, with the secret key:
   `auth.admin.createUser({ email, password, email_confirm: true,
   user_metadata: { username } })`. `email_confirm` marks the address
   confirmed, since the code just proved it, so Supabase sends no
   confirmation whatever its Confirm email setting, and the signup trigger
   sets the profile's username and counts the sign up. The server then signs
   the person in with `auth.signInWithPassword` through their own session
   client, trusts the device, and goes on to `next` or `/dashboard`. An
   email that already has an account gets an email saying so instead of a
   code, and the form goes on to the code step all the same, so the form
   never says which addresses have accounts. A taken username is said
   plainly, since a person has to pick a free one. Sending the same form
   again within the minute, after a reload, opens the code step of the
   code already sent.
2. **Sign in.** `/sign-in` asks for a username or an email, and the
   password. The server finds the account in `profiles` with the secret
   key. On a device the account signed in on in the last 30 days (3.1.2),
   it calls `auth.signInWithPassword` as before. On any other device it
   checks the password on a throwaway client that keeps its session in
   memory and signs it out again, then sends a code to the account's email;
   only a right code signs the browser in and trusts the device. A code is
   sent only after a right password. A name nobody has and a wrong password
   get the same answer after the same wait and set the same cookies (the
   device cookie is set before the account is looked up), so the form
   never says which usernames or emails exist. A second sign in within the
   minute, after a reload, opens the code step of the code already sent.
   `next` must be a path on this site: it is
   parsed the way a browser reads it and only a same origin path is kept.
3. **Accounts made before email codes.** They hold a placeholder address,
   `<username>@users.coere.ai`, a domain that receives no mail. At the next
   sign in, after a right password, the person adds their email and
   confirms it with a code; the server then sets it with
   `auth.admin.updateUserById(id, { email, email_confirm: true })`, and the
   trigger on `auth.users` keeps `profiles.email` in step. An address
   another account holds gets an email saying someone tried to add it,
   instead of a code, and the step goes on the same way, so it never says
   which addresses have accounts; its code step only answers that the code
   is wrong. One account may try 10 addresses an hour. A placeholder is
   never shown and never accepted as an email to sign in with or to add.
4. **On `/account`.** The person changes their username (checked unique on
   the server with the secret key; it writes `username_set`) and their
   password (through their own session with `auth.updateUser`; it writes
   `password_set`, then revokes every Coere browser of the account and
   writes `device_revoked`, so a device token copied before the change
   stops working; the page says Coere must connect again). Each asks for
   the current password first: a session
   lives 400 days, so a browser left signed in must not be enough to lock
   the owner out. The server checks it with `auth.signInWithPassword` on a
   throwaway client, so the browser's own session is not touched, and the
   check counts against the sign in limits below. Supabase's Secure
   password change must be off, since it would email a code. Should
   Supabase still ask for a recent sign in, the page says to sign in again.
5. **A forgotten password.** `/reset-password` takes a username or an
   email and always answers "If an account has that username or email, we
   sent a code to its email", after the same wait and with the same step
   cookie, whether or not one does. The email goes after the answer, so
   neither a send that fails nor how long Resend takes shows in it.
   A right code with a new password typed twice sets it
   (`auth.admin.updateUserById`), forgets every device the account trusts,
   writes `password_reset`, and signs this browser in; Supabase ends the
   account's other web sessions. An account still on its placeholder gets
   no code: its owner writes to the contact address and the operator sets a
   new password on `/admin/users` (**Set a new password**, which writes
   `admin_set_password`), as before. The account's Coere browsers stay
   connected either way, so after a takeover the operator also uses
   **Revoke every device**. **Set the username** works the same way and
   writes `admin_set_username`.

#### 3.1.1 Up to 3 accounts per browser

A device is the browser's `coere_device` cookie: a random id signed by the
server, HttpOnly, kept 400 days. A browser may have made up to 3 live
accounts (`site_settings` `sign_up.device_accounts`; `device_sign_ups`
keeps a keyed hash of the id and the count, `device_sign_up_accounts`
which accounts). Deleting one of them frees its place. One network makes at most 3 accounts a day (an IPv6 /64 counts
as one network; the day's place is taken in one step right before the
account is made, so sign ups finishing at once cannot pass it together). A
browser that keeps no cookie cannot sign up. The
operator lifts a device or an address on the Security page (a device lift
also clears its count); the refusal, "Up to 3 accounts per browser", shows
the device id for the person to quote. These raise the cost of making
many accounts; they cannot make it impossible. Clearing cookies, a new
browser profile or a new network gets around them.

#### 3.1.2 Trusted devices

A right code trusts the device for the account (`trusted_devices`, the
account and the device id's keyed hash). It stays trusted while the account
signs in on it at least once every 30 days; past that the next sign in
there asks for a code again. A password reset forgets every trusted device
of the account. The extension never signs in on its own: it connects from a
signed in coere.ai tab (section 4), so the site's device rule covers it.

#### 3.1.3 Without email set up

Without `RESEND_API_KEY` and `EMAIL_FROM`, or before the migration runs,
sign up says email is not set up, reset says to write to the contact
address, and sign in works with the password alone. Nothing else breaks.
Local and check runs use an email sink that writes each message to a local
folder; it never runs in production or on Vercel.

#### 3.1.4 Install Coere first

Creating an account needs the extension installed, a live invite, or an
admin's grant (an approved access request for the email). The sign up
action checks this when the code is sent and again right before the
account is made (`signUpPass`, `src/lib/growth/sign-up-gate.ts`); a post
with none of the three makes no account and sends no code, and the form
turns into Request access with the email typed. An invite that lets a sign
up in takes its use as invite only does (3.1.5). Without an installed
Coere and with no invite in this browser, `/sign-up` is Request access
(the `/request-access` form, filled from `?name=` and `?email=`, "Coere is
in early access", and Install Coere for those who want it first). With an
invite saved, or a stale or removed install id, the page keeps Install
Coere first as below. `/sign-up` shows its
form only with the id of an installed Coere: from `?i=`, or from `i`
inside `next` when `next` is a `/connect` address, which is how a new
install's connect tab arrives (section 4). The id passes when the site
knows it from the install ping (and it was not removed), or when it is well
formed and made in the last 24 hours (or up to a day ahead, for a computer
whose clock runs fast). When the database cannot answer, any well formed
id passes, so the gate never locks sign up out. Otherwise the page says
why, with Add to Chrome (`COERE_STORE_URL`, else `/install`): Install
Coere first (no id, or a malformed one); Open Coere to make your account
(an id too old to check: open Coere and press Sign in, or add it to
Chrome again); Add Coere to Chrome again (the id's install was
removed). It also asks `coere.hello`, once, of this browser's connected
Coere and of `COERE_EXTENSION_IDS` for an install id. The id that answer
names goes to the server (`passOnInstall`), which takes it as an update's
install ping would (made since 2026, at most a day ahead, not removed, 30
an hour from one address under `install.ip`) and records it
(`growth_install_ping`, reason `hello`). Only when the server took it
does the page open sign up again with it, marked `h=1`; a marked visit
never asks again, so the page reloads itself at most once and never loops.
A page script can pass on any id this way, but no more than it could
already make known with an update ping, so the gate lets nothing new
through. The sign up action checks the id again; the page's answer is
never trusted. Each refusal writes a `signup_gate_shown` growth event, at
most once an hour per address.

This is a funnel step, not a security boundary: anyone can type a fresh
UUIDv7. Email codes, one account per device and the 3 a day per network
limit remain the real limits.

The form also takes an invite or referral code typed by hand ("Have an
invite or referral code?"). It must name a live invite or an account's
referral code, checked at most 20 times an hour from one address
(`growth_code.ip`), and replaces the cookie's code of the same kind. The
install id, the codes and the campaign are kept in the pending step when
the code email goes out (`signup_started`), and used once the account is
made (section 17).

#### 3.1.5 Invite only

An admin switch, **Invite only. New accounts need a personal invite
link.**, at the top of `/admin/custom` and under the countdowns on
`/admin/launch` (the same switch on both), and `lock`, `lock on` and
`lock off` in the admin terminal. It is off unless an admin turns it on.
Turning it either way asks first and says what changes. It is stored in
`site_settings` under `signup.invite_only` as `{"on": true|false,
"changedAt": "<ISO time>"}`, so it needs no migration; the save goes
through `setInviteLock`, an admin action under the tighter console limit,
like the monthly ceiling, and writes one server log line with the new
state.

While it is on, making an account needs a live invite: the one the growth
cookie holds (set by opening `/welcome/<code>`) or a code typed on sign
up. Live means `growth_invite_status` answers `live`: an expired, revoked
or used up invite does not count, and neither does one the database
cannot check. A referral link or code alone is not enough; beside an
invite it still applies. The checks run in this order: invite only, then
the install gate (3.1.4), so a visitor without an invite is never sent to
install Coere for an account they cannot make.

- **The page.** Without a live invite, `/sign-up` shows no form: "Coere is
  invite only for now" and "Ask for an invite." (or, when the invite this
  browser holds has ended, that it no longer works), with **Ask for an
  invite** (the contact pop up) and, folded under **Have an invite code?**,
  one field that takes an invite code or a whole invite link
  (`enterInvite`). A live code goes into the growth cookie, as opening its
  link would, under the typed code budget (`growth_code.ip`, 20 an hour
  from one address), and the page renders again with the next step. It
  counts no open. Each refusal writes a `signup_gate_shown` growth event
  with reason `invite_only`, at most once an hour per address.
- **The server.** The sign up action checks it again before the code
  email goes out, with the cookie's invite or the typed one, and again
  after a right code, just before the account is made: the switch may
  have been turned on, or the invite used up, in between. A post made
  without the page meets the same rule. Two sign ups finishing at the same
  moment on a one use invite can both pass the last check; the database
  still redeems the invite once (17.2), and the second account is made on
  the free plan.
- **The cache.** Sign up reads the switch through a 10 second cache per
  server instance, so a change reaches every instance within 10 seconds,
  and the instance that saved it at once. Without Supabase, or before
  anyone saved it, it is off. A read that fails keeps the last value that
  instance read, and with none reads as on.

Existing accounts are not affected: they keep signing in, connecting
Coere and using it as before. Every use of Coere needs an account, so
gating account creation is what keeps the product to invited people.
Admin **Give to an account** and making and revoking invites work as
before. The only code that makes an account is the sign up action's code
step (`auth.admin.createUser`, 3.1); Supabase's own sign up is off (12),
there is no other provider, and the extension's connect flow and the API
only connect to an account that already exists, so nothing makes an
account around the switch.

Usernames are 3 to 24 characters of `a-z`, `0-9` and `_`, stored lowercase,
unique.

Every sign in, sign up and current password check counts against the
network address and the username: 10 tries in 15 minutes for each
address (an IPv6 /64 counts as one address), and 50 for each username. A
try from an address past its own 10 is refused there and does not count
against the username, so one machine cannot lock anyone out; many machines
aimed at one account get 50 guesses in 15 minutes. Usernames are public to
an organization's members, so someone with five or more addresses can
spend one username's 50. A right password marks the network it came from
for up to 7 days, and a marked network still reaches the password check
when the username's 50 are spent, so the owner is not locked out of their
usual network. A refusal is logged once per address and window, not once
per try. Failed sign ins never block an address from the site: only the
form's own wait applies, so a school or office behind one address meets at
worst a 15 minute wait on the form. A wrong username or password waits
at least 800 ms and about 1.5 seconds in all, like the admin guard.
The email steps add their own. A sign in code follows a right password and
goes to the account's own email: 40 an hour from one address, and 5 an hour
and 15 a day to one email. Every other code (sign up, reset, adding an
email, and the emails saying an address already has an account): 10 an
hour from one address (40 for adding an email), 3 an hour from one address
to one email, and 20 a day to one email. Asking for resets or signing up
with someone's address so never spends that person's sign in codes. Then
30 tries at codes in 15 minutes from one address, and 10 password reset
requests an hour from one address. A press inside a code's minute, or a
send that fails, costs no place in those budgets. These limits,
and sign up's own (10 tries an hour and 3 accounts a day from one address,
since each new account gets a first build on Coere's key), are held in the
shared limiter in Postgres (`rate_limit_hit`, docs/security.md in the
frontend repository), so they hold across every server instance. When the
database cannot answer, the same rules run in each instance's memory. The
site wide first build budget (section 8.10) bounds what many addresses can
spend.
Supabase's own refusals (its shared sign in limit, an outage) read the same
to the person, so the form never says which usernames exist, and the
server logs their code. Each outcome writes a `security_events` row
(section 8.9).

#### 3.1.6 Continue with Google

Sign in and sign up show **Continue with Google** above the form while the
server has `GOOGLE_AUTH=1` (section 12). It uses Supabase Auth's Google
provider with the basic scopes only (`openid`, `email`, `profile`), so
Google shares the name, email and profile picture, and the privacy policy
says so.

- The button posts to the server, which seals where to go next and the
  install id the sign up page carried into a 10 minute, SameSite=Lax cookie
  and asks Supabase for Google's address (`signInWithOAuth`, PKCE, the
  verifier in the session cookies). Google sends the person back through
  Supabase to `/auth/callback`, which trades the code for the session
  cookies (`src/lib/auth/google.ts`, `google-steps.ts`).
- An email Google has not verified signs in to nothing, and a user made
  for it just now is deleted again.
- An email with an account signs in to it. Supabase links the Google
  identity to the account with the same email only when both emails are
  verified, which every account's is (the server confirms it when it makes
  the account). Google proved the email, so the browser becomes a trusted
  device (3.1.2) with no code.
- A new email makes an account only under the sign up rule (3.1.4): an
  installed Coere (the install id the sign up page carried, checked again),
  a live invite in the browser, or an approved access request for the
  email, and while invite only is on (3.1.5) a live invite. One account per
  device and the 3 a day per network still hold. The account gets a free
  username from the email, the Google name as its display name, and its
  invite, referral and install as a sign up by code does. Without a pass
  the new Google user is deleted on the server at once, the browser is
  signed out, and the page is Request access filled with the Google name
  and email. Nothing is left in `auth.users` or `profiles`.
- An email held by an account Supabase did not link (an address never
  confirmed) makes no second account: the new user is deleted and the
  page says to sign in with the password.
- Supabase's **Allow new users to sign up** must be on for a new email to
  reach the callback at all (`docs/launch.md` 15). Off, only existing
  accounts can use Google, and a new email lands on Request access empty.

The profile picture: each Google sign in stores Google's picture address
(`user_metadata.avatar_url`, else `picture`) in `profiles.avatar_url`
(migration 20261215000000_google_avatar), only from
`https://lh3.googleusercontent.com/`, written only by the server. A small
round picture shows on `/account`, in the web Console's Account card, and
in the admin Users list, user page, quick security search, Spotlight, Dev
page accounts and Builds rows, each as a plain `img` with a set size and
no referrer, and the initials when there is none or it does not load. The
pages' image policy allows that one host.

### 3.2 The session

`@supabase/ssr` keeps the Supabase session in cookies. The cookies are
httpOnly, `sameSite=lax`, secure in production, and live 400 days, which is
Chrome's ceiling. Supabase refresh tokens do not expire on their own, so a
person stays signed in until they sign out or the session is revoked.
`src/proxy.ts` refreshes the session on the private paths only, so public
pages stay static.

A second cookie, `coere_signed_in=1`, is readable by scripts and holds
nothing else. The navbar reads it on the client to show "Dashboard" instead
of "Sign in". It is set on sign in and cleared on sign out, together with
`coere_ext` (section 4). It grants nothing.

The visitor's cookie choice is the necessary cookie `coere_consent`:
version, site statistics 0 or 1, booking calendar 0 or 1, and the time in
epoch seconds, joined by dots. It lasts 180 days, is Secure and SameSite
Lax, and is readable by the page, which writes it from the cookie banner or
Cookie settings (footer, `/privacy#cookies`, `/account`). Global Privacy
Control and Do Not Track (`Sec-GPC: 1`, `DNT: 1`) refuse everything
optional and show no banner. Until a choice, nothing optional runs: the
site statistics beacon stores no id and sends nothing, and Cal.com loads
only after booking consent or a press on Load Cal.com. `/api/site/track`
drops every beacon without site statistics consent or with either signal.
After a yes, counting starts with the next page view: the page where the
choice was made sends nothing more. The visitor id is `site.vid` in
localStorage, `{ id, at }`, replaced after 395 days and deleted at once when
site statistics are turned off. An id deleted that way is never sent again,
even by a page still open. The older `coere_vid` key is left alone until a
choice: a yes moves it into `site.vid`, and a no or either signal deletes it.
Every cookie and storage key is listed in `src/site/content/cookies.ts`,
drawn on `/privacy#cookies`.

### 3.3 Pages

| Path | What it is |
|---|---|
| `/sign-in` | A username or email and a password, then a code on a new device, or an email to add for an older account. A signed in person goes to `next` or `/dashboard`. |
| `/sign-up` | Create an account with a username, an email and a password, then the code sent to the email. Only with an installed Coere's id, a live invite or an admin's grant (3.1.4); without Coere and an invite it is Request access. |
| `/get-coere` | Download Coere: where the web Console sends a signed in account that never connected Coere. One line, Download Coere (`COERE_STORE_URL`, else `/install`) and Reload. |
| `/reset-password` | A username or email, then the code and a new password. A signed in person goes to `/account`. |
| `/sign-out` | Where the Console in its own tab goes after Sign out (section 6.9). It signs this browser's session out as it loads when `Sec-Fetch-Site` is `none` or `same-origin`, and waits for its Sign out button on a visit from another site. A signed out visitor goes to `/sign-in`. |
| `/connect` | Hands a connect code to the extension (section 4), by itself when Coere in this browser says the request is its own. A signed out visitor goes to `/sign-up`. |
| `/account` | The steps a device token may not take, signed in on the site (section 7): the display name, username and password, Sign out, the browsers with Revoke, the backup switches, an admin's invites, deleting the account. |
| `/dashboard/...` | The person's dashboard (section 7). |
| `/admin/...` | The operator's panel (section 9). It keeps its own USER and PASSWORD guard, separate from accounts. |
| `/welcome/<code>` | A personal invite (section 17), in five languages. `noindex`. |
| `/r/<code>` | A friend's referral link: keeps the code in the growth cookie and goes home, or to `/install` with `?to=install` (section 17). |
| `/goodbye` | The page Chrome opens when the v4 extension is removed, `?i=<install id>`: marks the install removed and asks why (section 17). Five languages; the extension opens the English one. |

No email carries a link: every email carries a code, typed on the page that asked for it.

Every private path is `noindex`, left out of the sitemap and disallowed in
`robots.txt`. The site tracker does not run on them.

## 4. Connecting the extension

The extension holds no Supabase session and never sees a password. It gets
a device token through a coere.ai tab.

1. **The extension starts.** On install, on a toolbar click while signed
   out, or on "Sign in" anywhere in the extension, the background makes
   `state`, `verifier` and `challenge`, keeps `{state, verifier, at}` under
   `coere.connect.pending` in `chrome.storage.session`, and opens
   `<site>/connect?ext=<chrome.runtime.id>&state=<state>&challenge=<challenge>&v=<extension version>&i=<install id>`.
   A pending record younger than 30 minutes is reused. `i` is the install
   id (section 2), added when the extension has one; the site keeps it only
   when it is well formed and drops a bad one without refusing.
2. **The site checks the address.** `/connect` refuses an `ext` that is not
   in `COERE_EXTENSION_IDS` (comma separated, set on the server). With the
   list unset, any id passes outside production and none passes in
   production. A malformed `state` or `challenge` is refused too. A
   refusal writes `connect_refused`.
3. **Sign up or sign in if needed.** Signed out, `/connect` redirects to
   `/sign-up?next=<the whole /connect address>`, with or without `i`, so a
   new install reaches account creation in one step. The page's "Already
   have an account? Sign in" goes to `/sign-in` with the same `next`. When
   this browser's device cookie already made an account
   (`device_sign_up_taken`), it goes to `/sign-in?next=...` instead. Sign
   up takes the install id from `i`, or from Coere's `coere.hello` answer
   when the address has none (3.1.4). A sign in or sign up whose `next` is
   a `/connect` address sets the `coere_connect` cookie (HttpOnly, 15
   minutes) to that address's `state`. The connect action links the
   install to the account (`growth_install_link`), never moving it from
   another account.
4. **The page connects, by itself when it is safe.** The page shows the
   account's username, and first asks Coere in this browser two things at
   once, waiting at most 4 seconds for each: `coere.hello`, and
   `coere.connect` with an empty `code` and this address's `state` (the
   probe). Coere checks the state against its pending record before it
   reads the code, so it answers `{ ok: false, reason: 'exchange' }` only
   when the state is its own pending, fresh request, and `state` otherwise;
   an empty code makes no trade and changes nothing. The page then:
   - **connects with no press** when the probe answered exactly
     `{ ok: false, reason: 'exchange' }`, and the account is the one Coere
     expects: `coere.hello` says Coere is signed out or already uses this
     account, or `coere_connect` holds this `state` (the person signed in
     or made the account on the way here), and this tab has not already
     connected this request on its own (`coere.connect.auto` in session
     storage, set before the try). Steps 5 and 6 then run as they would
     after a press.
   - **shows Coere is connected** when the probe answered `state` and
     `coere.hello` names this account: a reload after connecting.
   - **shows the Connect Coere button** in every other case, with "Coere
     in this browser will use this account. Only connect if you opened
     this page from Coere.": a link Coere did not open, a request Coere no
     longer holds, Coere on another account ("Coere in this browser uses
     another account now."), a request this tab already tried, a browser
     with no bridge, or no answer within 4 seconds ("Coere did not answer
     in time."). Nothing is made until the press.

   Why this is safe: the `state` is 16 random bytes that only this
   browser's Coere holds, in `chrome.storage.session`. A link someone else
   made carries a state this Coere does not hold, so the page shows the
   button and makes no code; even after a press, Coere refuses the code
   for its state and the code never leaves the page. The connect action
   runs every check it runs after a press. What the press guarded, a link
   connecting this browser by itself, still needs one.

   The extension keeps three things for this: it checks the state before
   the code in `coere.connect`; it answers the probe with no side effect
   (no trade, no tab change, no onboarding: those follow only `{ ok: true }`);
   and `coere.hello` keeps `signedIn` and `userId`.
5. **The site makes a code.** A server action checks the session again,
   stores `device_codes(code_hash, user_id, challenge, extension_id,
   device_name, expires_at = now + 5 min)` and returns the code to the page.
6. **The page hands it over.** The page calls
   `chrome.runtime.sendMessage(ext, { type: 'coere.connect', code, state })`.
   With no `chrome.runtime` (another browser, or Coere not installed) the
   page says to open it in Chrome with Coere installed. On `{ ok: true }`
   it says "Coere is connected. Your setup opens in Coere." That state is
   complete on its own: Coere may move or close the tab at once. "Not
   you? Use another account" disconnects Coere (`coere.sign_out`) and
   signs the site out.
7. **The extension trades it.** The background checks that the sender's
   origin is the site and its path is `/connect`, and that `state` matches
   the pending record. It then calls `POST /api/v1/auth/token` with
   `{ code, verifier, extensionId, extensionVersion, name }` and gets
   `{ token, device, user }`.
8. **The extension keeps it.** It writes `coere.account` (section 6.2),
   clears the pending record, answers the page `{ ok: true }`, and pushes
   the token to the engine worker. If onboarding is not done it turns the
   connect tab into `onboarding.html` with `chrome.tabs.update`.
9. **The site exchange** finds the code by hash, checks it is unused, not
   expired, that `extensionId` matches, and that base64url(SHA-256(verifier))
   equals the stored challenge. It marks the code used, makes a `devices`
   row, writes `device_connected`, and answers. Any failure answers the same
   `400 invalid_grant`.

The site remembers the extension id in a `coere_ext` cookie (readable by
scripts, 400 days) so the dashboard can talk to the extension later.

## 5. The bridge between the site and the extension

The v4 manifest has `externally_connectable.matches` set to the site's
origins, so pages there can send one off messages with
`chrome.runtime.sendMessage(extensionId, message)`. The background handles
them in `chrome.runtime.onMessageExternal`. It accepts a message only when
`sender.origin` is one of the site origins. It answers with a small object
and never with chat text, memory text or the token.

| Message | Allowed from | Answer | What it does |
|---|---|---|---|
| `{type:'coere.hello'}` | any site page | `{ok:true, version, build:4, signedIn, userId, installId}` | Lets the site know Coere is installed and which account it uses. `installId` is the install record's id, or null; the sign up gate reads it (3.1.4). |
| `{type:'coere.connect', code, state}` | `/connect` | `{ok:true}` or `{ok:false, reason:'state'\|'exchange'}` | Section 4. With an empty `code` it is the page's probe: `exchange` means the state is Coere's pending request. |
| `{type:'coere.open', target}` | `/dashboard` and below | `{ok:true}` | Opens a local page. `target` is one of `library`, `memory`, `home`, `cori`, `settings-folder`, `settings-import`, `settings-logs`, `settings-transfer`. |
| `{type:'coere.backup'}` | `/dashboard` and below | `{ok:true}` | Pushes the memory file now (section 6.5). |
| `{type:'coere.settings'}` | `/dashboard` and below | `{ok:true}` | Pulls the synced settings now (section 6.6). |
| `{type:'coere.sign_out'}` | any site page | `{ok:true}` | Disconnects Coere in this browser, as Settings' Disconnect does (the token revoked, the record cleared). The navbar's and `/account`'s Sign out send it, to the id in the `coere_ext` cookie, and wait at most 3 s before signing the site out (section 6.9). |

Anything else answers `{ok:false, reason:'unknown'}`, and a page off the
site gets no answer at all.

The bridge never runs the Console's own requests. The dashboard on
coere.ai is the extension's own `console.html` in a frame (section 6.8),
which talks to the service worker as any extension page does, so the site
needs no way in. An earlier build had one (`coere.rpc` and a
`coere.console` port), and it let any script on coere.ai read and delete
the local library and start Browser Use; it is gone.

## 6. The extension side

### 6.1 Build

- `COERE_VERSION=4`, `pnpm build:v4`, folder `chrome-mv3-v4`, fake build
  `chrome-mv3-fake-v4`, `version_name` "1.1.3 Coere v4".
- The build reads no `ANTHROPIC_API_KEY` and no `TYPESAFE_API_KEY`.
  `virtual:coere-claude` carries the model settings with the key fields set
  to the placeholder `coere-account`, so the memory runtime builds its
  clients as it does in v2.
- `host_permissions` gets the site origins (`https://www.coere.ai/*` and
  `https://coere.ai/*`, or the `COERE_SITE_URL` origin) and neither
  `api.anthropic.com` nor `api.typesafe.ai`. Holding the site as a host lets
  the worker call it without a CORS preflight, so the site sends no CORS
  headers.
- `externally_connectable.matches` lists the same site origins and nothing
  else.
- Every v3 gate (`>= 3`) becomes `=== 3`, so v4 has no access layer, no Apps
  and no loopback host. Gates on `>= 2` stay, so v4 keeps memory, Actions,
  voice and Cori.
- The memory runtime's batch size cap is 4 MiB in v4 (24 MiB in v2 and v3),
  because the site's host refuses a request body over 4.5 MB.
- v4 sends no batch for a click or a Settings choice, and Settings has no
  Large reads choice. A batch's reservation holds its whole worst case
  until it is read, which refuses every other call meanwhile, and a first
  build must land chat by chat (2026-11-11). One exception (2026-12-01,
  cost/batch-tail): in a first build, after 20 of its chats have memory
  and while 10 or more extraction jobs wait, v4 sends extraction
  (extract_short and extract_long) by batch through coere.ai, one batch at
  a time, with a worst case under $3 at the site's rates. The direct lane
  reads every other job meanwhile. A later build goes direct. A batch's
  requests and results stay at Anthropic until the batch is read and
  deleted, up to 29 days if it is never read. After a restore, batches the
  old device left are read through coere.ai a day after they end, then
  deleted. The memory setting `batch_tail` set to `off` sends every job
  direct. The site prices a batch at batch rates: the create's worst case,
  its hold and reservation, and the metered results. Every call to Claude starts through one budget
  (`runtime/ai-budget.ts`, the speed overhaul of 2026-11-24): at most 100
  in flight, a start rate of 6 a second with a burst of 16, and a class
  each for Sonnet (32 in flight at first, up to 100) and Haiku (32, up to
  64), so a Haiku limit never holds Sonnet back. Haiku sorts 32 chats at
  once, since the site has no Jev key. The extension waits 330 s for a
  call, the route's 300 s and 30 s for the proxy.
- `tools/lint-manifest` and the build scans learn the v4 rules: no model
  host, no key, no fake key, no v3 marker, `externally_connectable` only in
  v4 and only with the site origins, and the one web accessible entry that
  lets the site frame `console.html` (section 6.8) only in v4.

### 6.2 The account record

`chrome.storage.local` key `coere.account`:

```ts
{ v: 1, token: string, deviceId: string, userId: string,
  email: string, username: string | null, at: number }
```

`email` is the account's email, or for an account made before email codes its placeholder address (section 3.1), and is never
shown; pages show `username`. A rename on coere.ai reaches the record the
next time the background reads `GET /api/v1/account` for the Account card:
when `user.username` differs, it writes the new one back.

Only the background writes it. "Disconnect" in Settings calls
`POST /api/v1/auth/revoke` and then removes it. `restartOnboarding` leaves
it alone.

### 6.3 The account fetch

`apps/extension/src/engine/account/fetch.ts` wraps the worker's fetch at the
two places it is handed to the memory core and the lab. It changes nothing
else, so no request builder changes.

- `https://api.anthropic.com/<rest>` becomes `<site>/api/v1/anthropic/<rest>`,
  query kept. That includes a batch's absolute `results_url`.
- `https://api.typesafe.ai/<rest>` becomes `<site>/api/v1/jev/<rest>`.
- It deletes `x-api-key` and `anthropic-dangerous-direct-browser-access`,
  and sets `Authorization: Bearer <device token>`, replacing Jev's own.
- With no token it answers a local
  `401 {type:'error', error:{type:'authentication_error', message:'signed_out'}}`
  and sends nothing.
- On a 401 from the site it tells the background, which removes
  `coere.account`.
- Every other address passes through untouched.

The build speed benchmark's scratch memories (evals-page.md 11) get the
same account fetch, behind a meter that reads only each request's address
and each answer's status and `x-coere-limit`, so their calls reach the
site exactly as a build's do, only on the person's Start. The benchmark
also reads `GET /api/v1/account` for the plan's room and the site's own
count, read only.

The background pushes the token to the worker with an `account.token`
engine call on startup, on install and whenever `coere.account` changes.
The worker also asks for it when it starts, since the worker restarts on
its own. Jev's key function returns the device id, so a new sign in lifts
Jev's refusal.

Cori's route waits longer in v4, since each call goes through the site:
Jev 4 s and Haiku 20 s in `memory.route`, and 35 s for `cori.ask`, with the
thinking beat shown and a "Still working on it." line after 8 s. With no
gates (the site has no Jev key, or Jev failed or was refused), act@1 is
asked beside route@2 and code picks one (`cori-route/no-gates.ts`): a
command that changes something wins, a plan of a kind Coere has wins over
no command, an answer in words (unless the line asks how or what) or a
read tool on a line not about the chats, and an `other` plan answers when
route@2 settled nothing, so Cori says what it cannot do yet rather than
"I don't write". A Jev call that fails or runs out of time rests five
minutes for Cori (`jev-cool.ts`). A Haiku 429 whose retry-after fits is
tried once more, and a refusal for the spend limit makes Cori say so
(`site-haiku.ts`). The route's abort cancels the request.

A mail line the notes would answer, such as "gmail please", goes to the
route first, and a line that only asks for an email gets the Gmail draft
offer when the route planned none (`cori/engine/route/mail.ts`). When an
email plan cannot start (Browser Use off, no leave for Gmail, a refusal),
the service worker writes it anyway with `memory.act.context` and
`memory.act.write` on the person's thinking model, on the message
`actions.draft`, and the chat shows it as a card to edit and copy
(`DraftBlock` in `AllowBlock.tsx`, `DraftCard` in `AllowCard.tsx`). The
card lives at the end of files every Actions build already holds, with
their imports, so v2 and v3 keep their bytes. Nothing is typed on a page
and nothing is sent. A plan that names nobody and nothing asks for that
instead.

### 6.4 Signed out

The memory status gains a `signed_out` state, checked before `no_key`. Its
copy says Coere is not connected to coere.ai, and its action is **Sign in**,
which starts section 4. A new token clears a stored `key_refused` or
`forbidden` stop and restarts the queue.

Until the first connect, the toolbar click opens the connect page the way a
missing onboarding record opens onboarding, and onboarding does not start
the first build.

### 6.5 Memory push

**Thin v4** (coere-v2 docs/design/v4-thin.md, the v4 that ships) has no
memory push: memory is built and kept on coere.ai (v4-thin.md 9.1), so the
thin build holds no local memory and `engine/cloud` leaves it. What follows
is today's v4 build (`pnpm build:v4`).

`apps/extension/src/engine/cloud/memory-push.ts`, wired beside the v3
access hook at `memory.changed`.

- It exports with `{format:'coere', version:'2.0', quotes:true,
  sensitive:<includeSensitive from the account>, chats:false,
  documents:true, forgetKeys:false}`. Chat text and forget keys never leave
  the browser.
- It runs 5 minutes after the last `memory.changed` (at most 30 minutes
  after the first), 10 seconds after `memory.built`, an import, a forget or
  a chat deletion, at browser start when the last push is over 24 hours
  old, and on the bridge's `coere.backup` and after a backup switch the
  Console set. It also runs 10 seconds after the account read every 30
  minutes finds a switch changed, or the stored copy gone while the backup
  is on.
- It skips when the manifest's `digest` equals the one the site holds
  (from `GET /api/v1/account`, kept up to date by its own commit and skip
  answers), when the person turned the backup off, or when the file is over
  50 MiB (the site's cap, section 8.10).
- Steps: `POST /api/v1/memory/upload`, then a `PUT` of the zip to the
  signed URL it returns, then `POST /api/v1/memory/commit`.
- How it reads a refusal at any step: `401` signs out; `409` turns its copy
  of the backup switch off and waits; `412 sensitive_off` means its copy of
  the account is older than the site's, so it reads `GET /api/v1/account`
  again and exports once more with the current `includeSensitive` (a
  second `412` in the same push backs off); `413`, from the site or from
  Storage's `PUT`, waits for a smaller file; `400` and `403` wait for the
  next change. A `404` at the commit, a `429`, a `503`, any other Storage
  refusal or no answer at all back off.
- Failures back off from 1 minute, doubling to 30 minutes. The browser's
  `online` event ends that wait: the push goes 10 seconds later.
- A build's checkpoints push too: each time its progress moves on (a
  slice or a stage), the push goes in 10 seconds, and at most once every 5
  minutes while the build runs. A dirty mark in the memory file's
  `setting` table (`cloud_dirty`), set at each change and checkpoint and
  cleared once the site holds the file, makes the next start push soon
  whatever the stored copy's age, so a close before the 5 minute wait
  loses nothing.
- The build checkpoint (W2-RESUME-CLOUD): the copy carries one more
  entry, `chats/.work/checkpoint.txt`, listed and sealed by the manifest
  like every file, so a changed checkpoint is a changed file. For each
  chat the copy's own source records keep, it holds the chat's sorting
  state, its pieces as message offsets and hashes with their sorting
  labels (catalog ids, fixed enums and numbers; a route only once its
  extraction ended), and its settled message ranges (hashes). For the
  build it holds whether it was asked for, the person's Pause or Stop, and
  counts of what is left. It holds no chat text, no title, no queue row
  and no chat id the copy does not already name; every string in it is a
  token with no space, which the reader checks. It follows the same cut as
  the copy: with sensitive memories off, a chat with any piece filed under
  Health, Money or Beliefs is left out whole and is read again on a
  restored device, and a chat only a held fact came from is not in the
  copy's sources at all. Every reader of a 2.0 file passes `chats/` text
  files over unread, so an older extension and the site take the file as
  before.
- The restore at sign in: when the site holds a copy (`digest` not null)
  that this device never stored or merged (the digests it did are kept in
  `setting.cloud_seen`), the worker reads it (`GET /api/v1/memory`, then
  the download address it answers) and imports it. Into an empty memory
  the import also seeds the checkpoint into the work tables, so a chat
  that Extract all saves again with the same messages plans no job, a
  copy with a new capture time is sorted with every unchanged piece known
  (no AI call for those), only what was not yet read goes to extraction,
  and the build goes on with no click unless the person had paused it.
  The planner waits for the restore, 2 minutes at most. A memory that is
  not empty merges the copy instead, and the push after stores the union,
  so a new device never writes over another device's copy. A push checks
  the same before it uploads. Forget keys stay home, so a fact forgotten
  on one device can come back from another device's copy.
- One account's memory (from 2026-11-26): the account a memory last
  restored, merged or pushed for is kept in `setting.cloud_owner` (the
  account's id from `GET /api/v1/account`, never sent anywhere). When
  another account signs in on the same browser and the memory is not
  empty, the worker neither merges that account's copy nor pushes over
  it: the backup waits until the memory's own account signs in again, or
  the memory is empty, when the copy restores as on a new install. So one
  account's memory never flows into another's. A memory from before this
  rule belongs to the first account that signs in. After a restore, the
  Memory page's live build and the onboarding build view say "Restored
  your memory from coere.ai. Coere picks up the build where it stopped."
  for a day.

### 6.6 Settings sync

**Thin v4.** The synced keys live on the server: the Console on coere.ai
reads and writes them through `/app/call`'s `settings.get` and
`settings.set` over the same `user_settings` row, and the harness keeps the
copy the strip and capture read before an answer comes. Every other key
stays in the browser.

`apps/extension/src/background/account/settings-sync.ts`.

- **Synced keys.** `coere.prefs`, `coere.run.settings`, `coere.ais`,
  `coere.memory.prefs`, `coere.memory.capture`, `coere.memory.corepack`,
  `coere.memory.recall`, `coere.memorylinks`, `coere.stripdisplay`,
  `coere.fileupload`, `coere.devtools`, `coere.voice`, and
  `coere.browser_use` with only `level`, `model` and `blocked`. The
  `on` and `grantedAt` fields never sync: turning Browser Use on stays
  something the person does in this browser. `coere.anysite` (Add memory on
  any website, 6.10) does not sync either, for the same reason.
- **Pull.** On startup, every 30 minutes, after a connect and on the
  bridge's `coere.settings`, it calls `GET /api/v1/settings` and writes each
  key whose value differs. A write it made itself is not pushed back.
- **Push.** A change to a synced key in `chrome.storage.local` is pushed
  with `PUT /api/v1/settings` after 3 seconds. The newest write of a key
  wins. A changed key's name (never its value) waits under
  `coere.account.settingsPending` in `chrome.storage.local` until the site
  has it, so a change made while coere.ai cannot be reached outlives the
  service worker. Each pull pushes what waits first, so it never writes
  the site's older value over it.
- **First connect.** If the server has no settings, it pushes every synced
  key once.

### 6.7 Usage events

The background counts feature use and sends the counts every 10 minutes
with `POST /api/v1/events`. It sends counts and token numbers only, never
text. The kinds: `extract_chat`, `extract_all`, `transfer`,
`context_import`, `memory_search`, `cori_chat`, `action_run`, `rewrite`,
`voice`, `file_upload`, `memory_built`, `onboarding_done`.

A `context_import` or a `transfer` also carries `tokensSaved`: the tokens
the person would have pasted by hand (the raw chats, as the local
Statistics counts them) minus the tokens Coere sent. The site adds it to
the person's running total (section 15).

While the person shares usage statistics, v4 also sends timings and sizes
in an optional `measures` array beside `events` (8.9): a chat save (ms and
characters), an Extract all run (ms, chats and failures), a memory build
(ms, chats, memories and whether it was a first build), a context import
(source tokens, injected tokens and memories) and a chat transfer (tokens
moved), each kept per kind, AI and UTC hour with a 12 bucket timing
histogram (edges in ms 0, 100, 250, 500, 1000, 2000, 4000, 8000, 15000,
30000, 60000, 120000). Numbers only. No measure is billing, so none is kept
while usage statistics are off.

Add memory on any website (6.10) has no kind yet. The site's events
parser refuses a whole batch when one kind is unknown, so a new kind sent
before the site knows it would drop every other count with it. A kind can
be added once the site takes it, holding only that it happened and how
many memories went, never a host name.

### 6.8 The dashboard

**Thin v4** turns this around (v4-thin.md 3): coere.ai serves the Console
itself at `/dashboard` and onboarding at `/welcome` (the web Console, once
`COERE_WEB_CONSOLE` is `1`), and the extension's `console.html`,
`popup.html` and `onboarding.html` frame those pages with a one time ticket
(`?shell=ext` or `?shell=popup`). Nothing frames the extension. The frame
of `console.html` below is today's v4 build.

coere.ai's `/dashboard` frames the extension's own `console.html`
(section 7). The Console runs there as the extension itself, with every
feature it has in its own tab. Nothing of it is copied, forked or
restyled.

**Who may frame it.** The v4 manifest adds one `web_accessible_resources`
entry once the build is done: `console.html` and exactly the files it
loads (its chunks and fonts, read from the built folder by
`build/console-resources.ts`), with `matches` the site origins of
`host_permissions` and `use_dynamic_url: false`. `tools/lint-manifest`
allows that entry in v4 alone, with no wildcard, no other page and no
`extension_ids`, and refuses a site origin in any other version. A thin
v4 build (coere-v2 v4-thin.md 2.3) has no such entry: its pages frame the
site, so the site frames none of them, and `tools/lint-manifest` refuses
the entry in a thin folder. When the
page is framed (`window.top !== window`), it renders only if every entry
of `location.ancestorOrigins` is a site origin. Otherwise it shows one
line, "Open Coere from its own button in the Chrome toolbar.", and loads
nothing else (`console/embed/guard.ts`). The check runs before anything
else the page loads, the Allow page and the section sheets included, and
the Allow page never renders framed at all: framed, it shows the same
line. An extension cannot send a
`frame-ancestors` header for its own pages and a meta tag cannot carry
one, so this check of every ancestor is the refusal; the site's own policy
keeps other sites from framing `/dashboard`. Every other page on coere.ai
answers `frame-src 'self'; frame-ancestors 'self'` and
`X-Frame-Options: SAMEORIGIN` (`next.config.ts`), so a script slipped into
a public page cannot frame the Console either.

**Framed by the site.** Links and `console.open` that open other
extension pages use their usual routes, a new tab. Four things need the
extension's own page, since Chrome refuses them in a frame on another
site, and open it in a tab: the folder picker (`console.open` for
`folder` with `local: true`), the microphone for voice (`settings` with
`local: true`), and Browser Use's Allow, from the Settings switch (the
Allow page `console.html#allow-browser-use`) or from a Cori chat (the
worker's Allow page for the run, as an AI site's corner chat does).
**Manage on coere.ai** opens `<site>/account`, in the frame too.

**From the site.** The Console reaches coere.ai's account data through
the background, which holds the device token: an `account.site` message
names one call (`lib/account-calls.ts`), and the background makes it and
answers `{ok:true, status, body}` or `{ok:false, status, reason, detail}`,
where `reason` and `detail` come from a `409 refused` (section 8). A page
never names a path of its own. Deleting the account, or revoking this
browser, then removes `coere.account`.

- **Statistics**, the original section, shows in v4's rail without the
  Dev Tools switch.
- **Benchmarks** shows while Dev Tools is on and holds the build speed
  benchmark (evals-page.md 11). Evals stays out. LoCoMo and LongMemEval
  need a model key, which v4 does not have.
- **The Account card** in Settings: the username, **Manage on coere.ai** and
  **Disconnect**, then the connected browsers with **Revoke**
  (`GET /devices`, `POST /devices/{id}/revoke`), the switches **Back up
  memory to coere.ai** and **Include sensitive memories** (read from
  `GET /account`, set with `POST /account/memory`; turning one on shows
  the site's refusal line, since only `/account` turns them on),
  **Download memory file** and **Delete memory copy** (`GET` and
  `DELETE /memory`), and **Delete account**, a line and **Delete on
  coere.ai**, which opens `<site>/account`, all built from the Settings
  panel's own rows, buttons and dialog. Revoke, turning the backup off and
  Delete memory copy each ask first in that dialog.
- **Organization**, a v4 section after Library, made only of the
  Console's own cards, rows and buttons and the Memory page's graph, with
  no sheet of its own: the organization's totals, the shared graph from
  `GET /org/index`, the members, and for admins invites, roles, access and
  the organization's settings (`GET /org/page`, `POST /org/{action}`). A
  role change and **Remove** ask first. An invite and making an admin
  show the site's refusal line, since only `/account` does those. With
  no organization, the person's pending invites with **Accept** and
  **Decline**.

**`console.open`** stays the one way in. In v4:

| Asked for | Opens |
|---|---|
| `home` or no section | `<site>/dashboard` |
| `memory` | `<site>/dashboard/memory` |
| `statistics` | `<site>/dashboard/usage` |
| `settings` with no part | `<site>/dashboard/settings` |
| `organization` | `<site>/dashboard/organization` |
| `library`, `cori`, Settings parts `folder`, `import`, `logs`, `transfer`, `ais` | the local `console.html` as today |
| any section with `local: true`, sent by voice and by the framed Console for what needs the extension's own page | the local `console.html` |
| anything while `navigator.onLine` is false | the local `console.html`, so the dashboard still opens offline |

Signed out, any of the site ones opens the connect page instead. The
toolbar popup's dashboard button goes through `console.open`, so it lands
on the site. In v4 the memory settings drop the monthly spend cap, since
the plan on coere.ai sets the limit. The Logs page's Memory table shows
this month's spend with no limit beside it, since the person never sees a
limit (section 8.10).

### 6.9 Onboarding on coere.ai, the live build and Sign out

The owner's report of 2026-11-11 asked for three things: the onboarding
and its memory build on coere.ai with every detail, a build that can be
watched, stopped and continued, and an easy Sign out.

**Onboarding at `/welcome`.** The same `web_accessible_resources` entry
holds `onboarding.html` beside `console.html`, with every file either page
loads (`framedResources` in `build/console-resources.ts`);
`tools/lint-manifest` allows those two pages and no other. The onboarding
page runs the Console's frame check (`console/embed/guard.ts`) before it
mounts. While the browser is online, a v4 build never opens the local
onboarding page: install, the toolbar click, the tab after Connect Coere
and any reopening of an unfinished onboarding open
`https://www.coere.ai/welcome` (`lib/welcome.ts`), and an open welcome tab
counts as the onboarding tab. Offline, the local page opens as before.
v1 to v3 and v5 local keep their local page. The tab after Connect Coere
is worked out when Connect ends, so a worker that started offline still
opens `/welcome` once the browser is online. The finish screen's Open the
dashboard and the tour go to `https://www.coere.ai/dashboard` (with
`?tour=1` for the tour), framed or not, while online. When a build
onboarding started ends with its page closed, the finish screen opens at
`https://www.coere.ai/dashboard/memory?finish=1` while online; the host
page passes `finish=1` to the framed Console and drops it from its own
address. Offline it opens the local Console as before.

**One choice, then a background build.** The owner's ask of 2026-11-23
streamlined it: v4's onboarding asks only which AIs, with every
recommended setting on and a line that they can be changed later in the
dashboard. The form has no switch or other choice beyond the nine AI
cards, Choose all, Clear and Start. Start writes the choices with Cori on
and Always show Cori off, also over an Always show Cori the person turned
on in Settings, and runs Extract all as Save did, then makes the build
step's calls in its order (the stored checklist, Automatically save new
chats on and Add my context to chats in Auto mode, written over any stored
choice with the other context switches kept, the finish owed,
`memory.control` build from onboarding), so memory reads each chat as it
is saved. Auto adds memories, and saved chat excerpts until memory exists,
on the person's own Enter. Tests pin these defaults
(`onboarding/stream/start-build.test.ts`, `stream-onboarding.test.tsx`).
The page goes straight to "Coere is saving your chats and
building your memory." with "You can close this tab or keep browsing.
We'll let you know when it's ready.", Open the dashboard, and a small live
card of the chats saved and memory's step that counts from the first
second. It plays the finish screen if it is still open when the build
ends. While the finish screen is owed the worker gives chats memory holds
for a click the same build call, and the finish tab waits for Extract all
to end, since memory can finish one round before the last chats land
(`background/account/onboarding-build.ts`). Until it ends, Recall's search
as you type runs whatever its switch says (`recall/while-building.ts`), so
typing brings up saved chats before there is a memory to add.

**Saved chats until memory exists** (the owner's ask, 2026-11-24). While
the memory holds fewer than 50 memories and the selection adds nothing,
`memory.contextFor` answers excerpts of the saved chats nearest the draft:
at most 3 chats of 2 pieces each, each with its title, its AI and its date,
redacted as Prepare redacts a request. In Auto they go in front of the
draft inside the person's own Enter, as memories do; in Suggest they only
show. A temporary chat, the chat in the tab, a chat already sent to it, an
AI or chat left out of memory, a sensitive section without Include
sensitive memories, a forgotten quote, a blocked topic and an excluded
message never go. Once the memory holds 50 memories it answers from memory
alone, whether the build came from onboarding or the dashboard. Recall's
suggestions stay the fallback while the embedder loads. The excerpts go to
the AI site with the person's message; nothing of them goes to coere.ai.

Every page that shows a build says Preparing with "n of N chats ready"
while memory plans the chats it was handed (the `memory.planning` event,
counts only), filling the first 5% of the bar, or "Sorting your chats, 0
of N chats" before the first progress (`console/memory/live/build-line.ts`).
The activity log names each chat as Extract all saves it (Saving, then
Saved), from the run's own `currentTitle`, which goes from the tab to the
extension's pages only.

**The live build.** In v4 the Memory page (a card at its top, the one
place to watch a build) and the processing popup draw one live view
(`console/memory/live`) from the same status and progress: the steps with
one count, one bar and one time left, each chat as a dot the moment a job
takes it, lit while it is read and flying into the section whose memories
grew, Cori teleporting there with his hammer at most about once a second,
the chat in work by title and AI, each AI's rows, the memories each AI
added, the chats that could not be read, the activity log, and Pause,
Resume, Stop and Continue. The runtime's `memory.work` event carries each job's
start and end with the chat's id, title and AI, and at the end the ids of
the entities and folders its memories landed in; it goes to the extension's
own pages only and is never logged, stored or sent to coere.ai. The
activity log (the owner's ask of 2026-11-23) names each chat by its title
as it is saved, sorted, read, linked and connected, newest on top, at most
50 lines with a small accent mark for each kind, and says the step that
runs when nothing new came for a few seconds. Its titles come from
`memory.work` and, for Saved, from `library.changed` with the library's
own title rows; they live in the page alone.
`memory.control` takes `stop` (a pause kept as Stopped, every job left in
the memory file) and `continue` (lifts it, tests a site stop at once,
releases jobs waiting out a retry and drops the pacer's own wait), so a
build that broke carries on from the job it was at. A stopped build's line
under the bar says Stopped, as its controls do.

Each chat's dot keeps the place on the ring it got when it first showed,
and is gone once it has flown in, so a new chat never moves the others. A
read chat's dot flies into the first drawn place its own memories landed
in, or that place's nearest drawn parent, rather than to where Cori stands.

The time left and the bar come from one model
(`pipeline/build-time.ts`). In v4 a stage is measured at its latest job
end, not at the moment of reading, and the time left counts down from that
end by at most one job's seconds, so a set of calls waiting on its answers
never makes the time climb. The dashboard's steps card, like the
onboarding's live card, never draws its bar below what it drew before. The
corner pill of the processing popup takes its percent, and its Linking,
from the build's own progress, and a set with no chats of its own is never
read as linking.

While calls are still in flight the status reads `running`, never
`waiting`, so the page offers Continue only for a wait it can shorten.
The extension reacts to each 429 by its `x-coere-limit` marker (section
8.4), never by its retry-after alone: `spend-pending` waits the 10 s and
keeps 85% of the calls in flight, once a window
(`runtime/held-spend.ts`); `per-minute`, `concurrency`, `upstream` or no
marker keeps 60% and waits the retry-after, cut at 60 s; Anthropic's ramp
limit also empties the start burst and sets no ceiling, since the start
rate answers it. After any other limit the cap climbs back no higher than
one under the level that met the limit, until a minute passes with no 429.

**The waiting copy.** While it waits, the v4 status names whose limit
holds the build (`waitReason`), and the Memory card, titled "Memory is
waiting", says so: "Waiting on coere.ai's limit for your plan." for the
site's three markers, "Anthropic is busy right now." for `upstream`, a ramp
limit or a 529, "coere.ai is busy right now." for the site's 503, and
"coere.ai asked Coere to slow down." for a 429 with no marker, each with
"Continuing in" and the time. On the saving side v4 names Claude's site
Claude.ai, so a limit from claude.ai is not read as Anthropic's limit on
memory.

**Sign out.** The v4 Console's rail has Sign out at its foot, always in
view. It asks once ("Sign out of coere.ai on this browser?"), then
disconnects (the background's `POST /api/v1/auth/revoke` and the account
record cleared). Framed by coere.ai, it posts `{type: "coere.sign_out"}` to
the parent at its exact site origin, nothing else in the message; the host
page takes it only from its own frame's window at that extension's origin
with that one type and no other field, signs the site session out and goes
to `/sign-in`. In its own tab it opens `/sign-out` after disconnecting,
which signs the site session out and goes to `/sign-in` (section 3.3);
`/sign-in` alone sends a signed in visitor straight on. The site's navbar
shows Sign out beside Dashboard while signed in, and `/account` has Sign
out at its top. Either Sign out first sends the bridge's `coere.sign_out`
(section 5) to the extension in the `coere_ext` cookie, so Coere in this
browser disconnects too, and the next person to sign in there never sees
the last person's Coere.

**Build memory prompt.** While saved chats wait for a build, v4's Home
leads with a Build memory card (the count, the time it takes, Build memory
and Not now), the toolbar popup shows the same card, and Cori offers it
once beside his seat ("I can build your memory from 70 chats. Start?").
Not now keeps the waiting count and its time in `coere.memory.prompt`
(`{v: 1, chats, at}`), and Cori's offer keeps the same in
`coere.memory.offer`. The offer comes back only after 10 more chats wait,
or a day later with at least one more, so capture saving one chat does not
bring it back. Build memory opens the Memory page's live view.

### 6.10 Add memory on any website (experimental)

The owner's ask of 2026-11-25: in any website's text box, not only the nine
AIs, the person can add their memory. It ships in v4 only, behind
`__COERE_VERSION__ === 4`, off by default.

**The switch.** Settings' Experimental card, right after the Account card: "Add memory on
any website", with the key Chrome lists for it and a Change keys button
that opens chrome://extensions/shortcuts. It lives in `coere.anysite`
(`{v: 1, on}`) and never syncs (6.6).

**Two ways in, nothing on a site until then.** No right click menu, no
content script on every site and no new permission or host.

- The `add-memory` command, suggested Alt+Shift+Y, the third of Chrome's
  four suggested keys (Search chats has Alt+Shift+M, Rewrite Alt+Shift+R).
  Y is none of Chrome's own keys on Windows, Linux, ChromeOS or Mac, and
  none of the keys Settings offers for Cori and Search chats (Alt+Shift+B
  and Alt+Shift+K), which a command would take before the page heard them.
  When another extension holds it, Chrome leaves it unset and the card says
  how to set one.
- Add memory to this page in the toolbar popup, above Home's summary,
  shown only while the switch is on and the tab is a plain page.

Both are the person's gestures, which grant `activeTab` for that tab.

**The worker's gates, in order** (`anysite/background/start.ts`): the
switch is on; Chrome shows the tab's address; the window is not Incognito
(the any site version of a temporary chat); the address is http or https,
not the Web Store, not one of the nine AIs (their strip stays) and not
coere.ai; a panel already open on the tab closes instead (a second press is
a toggle). `anysite.start` is taken only from `popup.html`'s own address.

**The page script** (`entrypoints/anysite-page.ts`, `anysite/page/`) runs in
the tab's top frame, isolated world. It follows focus into open shadow
roots and same origin frames and refuses password, email, tel, number,
hidden and other non text inputs, read only, disabled and inert fields,
secret and payment autocomplete tokens, fields the page kit's `flagsOf`
names secret or payment, short numeric code boxes, and fields the person
cannot see. A frame's body that is editable (TinyMCE, CKEditor 4) or in
`designMode` is an editor. An editor in an open shadow root keeps its caret
in the root's own selection, since Chrome moves the document's selection
out to the host, so the caret is read and put back there. A field in another origin's frame gets its own note. It reads
only that field's words around the caret (4,000 before, 2,000 after) and
connects one `coere.anysite` port, which the worker takes only from that
tab, frame 0 and the document Chrome ran the script in.

**The engine** (`memory.contextPage`, `smart/page-pick.ts`) runs the same
`selectContext` as `memory.contextFor` under the app key `app:page`, so
blocked topics, left out AIs, the core pack switch and the budget act as on
the nine AIs. Sensitive memories are always left out: the call has no
switch for them, and it sets `foodRules: false`, so the allergies and diet
rules a food or medicine draft brings on the nine AIs stay out too. An input is held to 500 tokens. About me and Also related
rows start unticked. A contact line (an email, a phone) goes only when the
box's words ask for it, as on the nine AIs (memory 3.11). Only the worker calls it; `engine-access` refuses it
to every site tab. It calls no AI and writes nothing, so no tracker,
Statistics row or usage count is touched.

**The panel** draws in Coere's closed layer, one fixed size in every state,
shortened only when the viewport is too short for it. It sits under the
caret's line or the field, above when there is no room below, then to the
right or the left of a tall field, and over the field only when no side
has room. For a field in a dialog opened with `showModal()`, the layer
moves into that dialog and shows as a manual popover, so it draws in the
top layer above the dialog and its backdrop; the dialog's close ends it.
Before Add the page holds only previews; the worker keeps the text. Add
counts only a trusted press that began 400 ms after the panel last showed
or moved, that lands on Coere's layer, while Chrome's IntersectionObserver
v2 reports Add as truly seen (not covered, faded or filtered). The layer
host's style is `!important`, only a scroll or resize the browser made
moves the panel, and Add never takes focus by itself, so one key the page
asks for cannot press it. Nothing in the panel can be selected, and
selection and copy events stop inside it, so the page never reads a
preview through its own `getSelection()`. A box with a maxLength keeps Add
off when the block would not fit the room left in it. Then the worker sends the block of the ticked rows, with
Coere's open and close lines, and the page puts it in at the saved caret
through the kit's inserters (`@coere/platforms/insert-caret`), with a
form submit guard on while it runs. It never sends a key, presses Enter or
submits. Esc, Cancel, the cross or a press outside closes it with no
change. Tab goes round the panel's own controls and Shift Tab stops at the
first, so focus never slips out to the page and Add is always the last
control to reach from the panel box. An Esc pressed anywhere on the page
closes it too. The 400 ms wait starts again when the panel moves or
changes height, since a new height moves Add. A session lifted into a
modal dialog ends when the page removes that dialog, which fires no close
event. The panel's Esc is kept from the page, so a dialog the field sits
in stays open. The panel sets its own color-scheme, so its checkboxes and
scrollbar follow dark.

**Copy.** Title Add memory, the word Experimental, "Adds to {host}" (the
host from the worker's own tab read). Notes: "Click into a text box
first.", "Coere doesn't add memory to this kind of field.", "This box is in
a part of the page Coere can't reach.", "Copied. Paste it into the box.",
"Coere couldn't add it here.", "Only part of it fit. Check the box before
you send." and "Coere stopped. Start Add memory
again." Empty and not built states say so in the panel.

**Left for later.** Saved chat excerpts in the panel: the saved chats path
reads trackers by an AI's platform and refuses any other key.

### 6.11 Reset memory

The owner's ask of 2026-12-04: when a build breaks and the person cannot
start it again, an admin resets that account's memory on coere.ai
(docs/admin.md 5.2 in the frontend repository), and Coere starts the first
build over. v4 alone, behind `__COERE_VERSION__ === 4`, with no new
permission.

**What the site does.** It deletes its copy of the memory (the
`memory_files` row, the stored file, its index and anything staged), the
account's part of its organization's graph and its keyed call answers
(`call_replay`), gives the free first build again as `reset_first_build`
does, and stamps `profiles.memory_reset_at`. Spend, usage, holds and
batches stay, since they are money already spent or held. The account, its
plan, devices and settings stay. `GET /api/v1/account` answers the stamp as
`memoryResetAt` (8.3).

**What the extension does.** The engine worker reads the account at its
start, every 30 minutes and before a push, and says each `memoryResetAt` it
reads to the background as `account.memoryReset`
(`engine/cloud/account-memory.ts`). The background
(`background/account/memory-reset.ts`) keeps the last reset it applied in
`coere.memory.reset` (`{v: 1, user, applied, pending, acked}`). A stamp
newer than that, and newer than this browser's connect, is applied in one
place, in order:

1. the stamp is written as pending;
2. the build stops (`memory.control` stop, which cancels its batches at
   Anthropic), the reset's mark is written beside the memory pointer in
   IndexedDB (`coere-memory`, store `pointer`, key `reset`,
   `lib/memory-reset-mark.ts`), the offscreen host starts a new engine
   worker (`host.restart`), and the background waits until memory answers
   with the mark gone;
3. the first run's done flag and what a build left in `chrome.storage.local`
   go (`coere.onboarding`, `coere.memory.finish`, `coere.memory.prompt`,
   `coere.memory.offer`, `coere.cloud.restored`), and the toolbar's done
   mark;
4. the stamp is written as applied, the first run's Start opens (on
   `/welcome` while online), and `POST /api/v1/account/memory/reset` tells
   the site (8.12).

The new worker wipes memory before it opens any (`engine/memory/reset-start.ts`,
called by `createWorkerCore`): it reads the person's own choices from the
file the pointer names (`@coere/memory/reset-carry`: the memory settings
they chose, their zone, exclusions, forgets and their keys, blocked topics,
deleted chats and their receipts, Cori's chats and Coere Actions' runs) and
keeps them with the mark, removes every memory file, lets the pointer rule
make a new one, writes the carry into it with `restored_at` (so the batch
lane reads, meters and deletes the batches the old memory left at
Anthropic, a day after they end), and only then takes the mark away.

Saved chats, settings, the chosen AIs and the sign in stay. The new memory
is empty, so the Start's cost reads Free, its sweep holds every saved chat
for the build, and a forgotten fact stays forgotten. Each step is safe to
run again, and the stamp moves to applied only after the wipe, so a service
worker, an engine worker or a browser that stops halfway finishes the reset
at its next start, and the old memory is never opened again once the mark
is written. A stamp from before this browser connected wipes nothing (its
memory was made after the reset) and only counts as applied, and an old
stamp seen again does nothing.

While a reset waits for the extension, the site refuses a backup's upload
and commit (`409 refused`, reason `memory_reset`), so a push already under
way when the admin pressed Reset memory never stores the old memory again.
The extension's push reads that 409 as the backup off for that push, and
its next account read turns it on again.

### 6.12 Reset everything

The owner's ask of 2026-12-05: "admin should have a way to reset a user
completely so they even re-save chats and build memory, that's what reset
all should do." An admin resets everything of one account on coere.ai
(docs/admin.md 5.3 in the frontend repository), and Coere starts over like
a fresh install: onboarding, saving chats and building memory again. v4
alone, behind `__COERE_VERSION__ === 4`, with no new permission.

**What the site does.** Everything Reset memory does (6.11): its memory
copy, the organization part, the keyed call answers, the free first build
again. It also deletes the account's saved chats on the server, where
migration 17 made the thin v4 tables: `chats`, `chat_chunks`,
`chat_projects`, `chat_tombstones`, `memory_stores`, `build_runs` with
their steps and events, and `cloud_call_replay`, then the account's folder
in the `chats` bucket and its live memory files. `chat_libraries` keeps its
row at zero with its counter moved on, and the account's build lease is
ended with a new fence. It stamps `profiles.full_reset_at`. Spend, usage,
holds and batches stay, as do the account, its sign in, plan, grants,
devices, frame sessions, settings and security log. `GET /api/v1/account`
answers the stamp as `fullResetAt` (8.3).

**What the extension does.** The engine worker reads the account as for
Reset memory and says each `fullResetAt` it reads to the background as
`account.fullReset`, before any `account.memoryReset` of the same read. The
background (`background/account/full-reset.ts`) keeps the last full reset
it applied in `coere.reset.full` (`{v: 1, user, applied, pending, acked}`).
A stamp newer than that, and newer than this browser's connect, is applied
in one place, in order:

1. the stamp is written as pending;
2. the build stops (`memory.control` stop), any Extract all is forgotten
   through its store, the reset's mark is written with `scope: 'all'`
   (`lib/memory-reset-mark.ts`), the offscreen host starts a new engine
   worker, and the background waits until memory answers with the mark
   gone;
3. what Reset memory clears goes (`coere.onboarding`,
   `coere.memory.finish`, `coere.memory.prompt`, `coere.memory.offer`,
   `coere.cloud.restored`), and with it Extract all's copies
   (`coere.batch.copy`, `coere.batch.phases`), the first run's tips
   (`coere.cori.hello`, `coere.cori.hint`, `coere.tour.site`), each AI's
   run progress and a Memory page ask in `chrome.storage.session`, and the
   toolbar's done mark;
4. the stamp is written as applied, onboarding opens (on `/welcome` while
   online), and `POST /api/v1/account/full-reset` tells the site (8.12).

The new worker removes the library before it opens it
(`engine/library-reset.ts`, called by the library's opener): with the file
go every saved chat, its body, its pieces, the projects and the extract
runs, so each site's chats count as not saved and are saved again. The
mark then reads `library: 'wiped'`. Memory is wiped as for Reset memory,
except that nothing is carried (`engine/memory/reset-start.ts`): the
person's forgotten facts, blocked topics, left out AIs, projects and chats,
deleted chats, memory settings, Cori's chats and Coere Actions' runs go
with it. The mark goes only once both are wiped.

The sign in stays, and so do the settings that follow the account
(`coere.prefs` with search, Cori and the keys, `coere.ais`, `coere.run.settings`,
`coere.memory.prefs`, `coere.memory.capture`, `coere.memory.recall`,
`coere.memory.corepack`, `coere.memorylinks`, `coere.stripdisplay`,
`coere.fileupload`, `coere.devtools`, `coere.voice`, `coere.browser_use`):
the site holds a copy and would send them back. Onboarding still asks
which AIs again, with none ticked, as after Reset memory. This browser's own settings (the dock, Cori's spot on
each site, the folder, the local model) and the usage counts stay too.
The site's language is chosen on coere.ai, not in the extension, and
stays.

Each step is safe to run again, and the stamp moves to applied only after
the wipe, so a service worker, an engine worker or a browser that stops
halfway finishes the reset at its next start. A stamp from before this
browser connected wipes nothing and only counts as applied, and an old
stamp seen again does nothing. Reset everything and Reset memory take
turns, and a memory reset no newer than a full reset applied or under way
counts as applied by it, so the extension wipes once and tells the site
both.

**Thin v4.** The thin harness (coere-v2 `docs/design/v4-thin.md`) has no
engine worker, so it reads `fullResetAt` from `GET /api/v1/account`
itself: at its start, after a connect, when the browser comes online, and
at most every 10 minutes while its pages call it
(`thin/background/full-reset.ts`). Its wipe forgets any Extract all and
empties what it keeps of the chats here: the outbox of chats not yet
uploaded (IndexedDB `coere-outbox`), the tails that say what each chat held
when it was last sent (`coere-tails`), and the cached deleted list
(`coere.tombstones`). The rest is as above: one record, the same keys,
onboarding and `POST /api/v1/account/full-reset`.

While a full reset waits for the extension, the site refuses a backup's
upload and commit as it does for Reset memory (`409 refused`, reason
`memory_reset`).

## 7. The person's dashboard on coere.ai

**Thin v4.** `/dashboard` and `/welcome` answer the Console's web build
from apps/cloud (`src/app/web-console`, read from
`COERE_CLOUD_ORIGIN/app-assets/manifest.json`), with the page's session on
the account routes (8). The frame of the extension's own page described in
this section is today's v4 build, served until `COERE_WEB_CONSOLE` is `1`.

`coere.ai/dashboard` is the extension's own Console page, unchanged, in a
frame that fills the window. The Console runs as the extension itself, so
it keeps its own style and every feature it has in its own tab. Nothing of
it is copied into the site. Its account data (Statistics, the Settings
Account card, Organization) comes from the site through the background
with the device token, by the routes of section 8.

**The host page.** `/welcome` frames `onboarding.html?embed=1` the same way
(section 6.9), passing on only the onboarding's own query words.
`/dashboard` and every address below it are one page,
`src/app/dashboard/[[...section]]/page.tsx`, outside the site's layout, so
no navbar or footer shows. It renders per request, calls `requireUser`,
and carries the nonce policy and noindex like the other account pages.

1. The server picks the one extension it lets the page frame: the
   `coere_ext` cookie's id when `COERE_EXTENSION_IDS` lists it (or, outside
   production while the list is unset, any well formed id, as `/connect`
   allows). On `/dashboard` alone the policy's `frame-src` is exactly
   `chrome-extension://<that id>/`; every other directive stays as it is.
2. The page asks that id, then each id of `COERE_EXTENSION_IDS`, with
   `coere.hello`, and takes the first that answers.
3. When that is the id the policy names, it renders only
   `<iframe src="chrome-extension://<id>/console.html?tab=<section>&embed=1" allow="clipboard-write">`.
   Voice records in the offscreen document and asks for the microphone on
   the extension's own page, and nothing reads the clipboard, so the frame
   is granted only writing to it.
   When another id answered, it writes that id to `coere_ext` and loads the
   page once more, so the policy names it. It never reloads twice for the
   same id.
4. With no Coere answering, or in a browser with no `chrome.runtime`, a
   plain page in the site's style says **Download Coere** in one line
   ("Your dashboard opens in Coere for Chrome."), with the Download Coere
   button (`COERE_STORE_URL`, else `/install`) and a small "Already
   installed? Reload", which loads the same address again. With the web
   Console on (COERE_WEB_CONSOLE), a tab for an account that never
   connected Coere (no `devices` row) goes to `/get-coere`, the same page;
   a `?shell=` frame comes from Coere itself and never does.

| Address | Console section |
|---|---|
| `/dashboard` | `home` |
| `/dashboard/memory` | `memory` |
| `/dashboard/usage`, `/dashboard/statistics` | `statistics` |
| `/dashboard/settings`, `/dashboard/account` | `settings`, whose Account card is first |
| `/dashboard/organization` | `organization` |
| `/dashboard/library`, `/dashboard/chats` | `library` |
| `/dashboard/search`, `/import`, `/logs`, `/transfer`, `/platforms`, `/folder` | the same id, which the Console places itself (section 6.8) |

Any other address below `/dashboard` is a 404. The mapping is
`src/lib/dashboard/host/console-tab.ts`; the id rules are `frame-id.ts`
and `find-extension.ts` beside it.

**Thin v4's web Console** (coere-v2 `docs/design/v4-thin.md` 3). A thin v4
build has no Console of its own to frame: its `console.html`, `popup.html`
and `onboarding.html` frame the site instead, and the site serves the
Console, onboarding and the popup's views built for the web from the
extension's own sources. Which requests get it
(`src/lib/dashboard/host/web-console.ts`):

- a thin v4 shell's frame, `?shell=ext` or `?shell=popup`, always;
- `/dashboard/popup`, always, since only the popup's frame loads it;
- every other `/dashboard` and `/welcome` address only while
  `COERE_WEB_CONSOLE` is `1`. Until then a tab keeps the frame above,
  which today's v4 builds need.

The proxy rewrites such a request to `src/app/web-console/[[...path]]/route.ts`,
which answers a bare document: no site style sheet and no site script, so
the Console draws exactly as in the extension. It holds
`<div id="app" data-extensions="<ids>" data-account='{"userId","email","username"}'>`
(the ids as `helloCandidates` gives them, no token) and the entry as a
module script with the request's nonce. The entry is read from apps/cloud's
`/app-assets/manifest.json`, kept 30 seconds per instance
(`app-manifest.ts`), and the browser loads it and its chunks from
`/app-assets/<hash>/`, which `next.config.ts` rewrites to apps/cloud. A tab
must be signed in on the site, or it goes to sign in. A frame signs in by
its ticket (v4-thin.md 3.3): the account is the `coere_app` cookie's, else
the site's session (`page-account.ts`), and when the frame's first request
carries neither, `data-account` is null and the page reads
`GET /api/v1/account` once it has traded the ticket. The page talks over the
bridge only to an extension whose `coere.hello` names the same account. The
host route answers 404 when asked for by its own name. With no manifest it
answers 503 with the Console's line for coere.ai out of reach.

**What the Console shows from the site.** Statistics, in v4's rail
without the Dev Tools switch. The Settings Account card: the username,
connected browsers with **Revoke** (`/devices`), the memory backup and
sensitive memories switches (`/account/memory`, off only), download the
memory file and delete the memory copy (`GET` and `DELETE /memory`), and
Delete account, which opens `/account`. The Organization
section: the shared graph from `/org/index`, drawn by the Memory page's
own graph, the members, and for admins invites, roles, access and the
organization's settings (`/org/page`, `/org/{action}`); with no
organization, the person's pending invites with **Accept** and
**Decline**. Accept, and turning Share my memory on, answer with the line
that sends the person to `/account` (8.11), where they do it signed in.

**No limit shows.** Nothing shows a spend limit, a plan limit, a meter of
spend against a limit or an amount left (section 8.10). The person sees
only their own use.

**`/account`, signed in on the site.** A device token never expires and
lives in a browser, so a copy of one taken from that browser must not be
able to delete the account, start sending memory to coere.ai, or let a new
person into the organization. Those steps live on `/account`
(`src/app/(site)/account`), a plain page in the site's quiet style that
calls `requireUser` and needs no Coere, so it works from a phone when a
laptop is lost:

- **Profile**: the display name the organization sees (at most 80
  characters; an empty box clears it), and the username, set or changed
  by the rules of 3.1, after the current password. Each saves on its own.
- **Password**: change it after the current one, by 3.1.
- **Sign out**: signs coere.ai out in this browser and clears the
  `coere_signed_in` hint, after asking Coere in this browser to disconnect
  with `coere.sign_out` (section 5).
- **Browsers**: every connected browser with **Revoke**, and **Sign out
  every browser**, which revokes them all at once (`revoked_reason =
  'user'`, one `device_revoked` event). Each asks first.
- **Memory backup**: both switches, on and off. Turning one on writes
  `memory_backup_on`; turning the backup off writes `memory_deleted`.
- **Your data**: what coere.ai keeps for the account, in counts and
  dates: the profile, the connected browsers, the memory copy with its
  size and date, this month's AI use, the synced settings (how many, and
  how many sites Browser Use may not open), and the usage statistics totals
  while they are shared. **Download my data** is `GET /api/account/export`:
  one JSON file of every row keyed to the person. Each table's columns are
  named in `src/lib/account/export.ts`, so no token or code hash, no token
  hint, no placeholder address and no other person's id is in it, and a
  table or column the database lacks is left out and named in `left_out`.
  The body streams a page of 1,000 rows at a time, one row a line, so a
  long history is not held to the 4.5 MB limit on a buffered function
  answer (see the organization index, 8.11). The first byte goes only
  after the profile and the organization are read, so a failed start
  answers 503; a read that fails later breaks the download instead of
  ending it as a file that looks whole. The web session only, five an hour per account and server
  instance, and a press that made no file is given back. **Download memory
  file** is `GET /api/account/memory-file`: a redirect to a signed link for
  the stored .coere file that lives 60 seconds, as `GET /api/v1/memory`
  gives a token, twenty an hour. With `?link=1` it answers
  `{ url, seconds }` as JSON instead. Both buttons fetch on the page, so a
  401, 429, 404 or 503 shows a plain line under the button rather than a
  failed download; with no script they are plain links. The backup switch
  and Delete account keep their own parts; Your data links to them.
- **Usage statistics**: **Share** or **Do not share** writes
  `profiles.share_usage` and `share_usage_at` (6.7, 8.9). **Delete my usage
  statistics** removes the person's `activity_daily_user` and
  `activity_user_hours` rows, sets `user_id` and `device_id` to null on
  their `app_events`, and zeroes the feature columns of `user_totals`
  (tokens saved, context imports, transfers, extractions, Cori chats,
  action runs, chats saved, memory sent, tokens sent). The billing columns
  stay. It runs three times a UTC day per account at most, since cutting
  today's counts off the account frees the day's room under
  `record_app_events_capped`. The limit holds across server instances: it
  is counted with `hit_sign_up_limit` under its own key, the SHA-256 of
  `usage-delete`, the account id and the UTC day, so the row names no one
  and is cleared within a day. When the database cannot answer, the
  instance's own limit of three holds. Before migration
  20261126100000_activity the switch shows On and saving answers a plain error. **Cookie settings**
  opens the cookie choice (3.2). The sign up page says in one line that the
  memory backup is on and usage statistics are shared, with links to the
  policy and `/account`. A sign up that sends `Sec-GPC: 1` puts
  `share_usage: false` in the new user's metadata, so the profile starts
  off, and the line says so.
- **Organization**, for an admin: invite a coworker by username
  with a role, and **Make admin** for each member, by the same rules as
  `POST /org/{action}`. For anyone: their pending invites with **Join**
  when they are in no organization, and **Turn on** for Share my memory
  when they are in one and it is off. These start sending memory to an
  organization, so a device token may not (8.11).
- **Delete account**, below.

**Deleting the account** happens on `/account` only. It needs a sign in
from the last ten minutes: the newest `amr` timestamp of the session's
verified access token (`getClaims`, `src/lib/auth/recent-sign-in.ts`).
Older than that, the page offers **Sign in again**, which signs this
browser out and comes back to `/account`. Then the person types their
username. The server
then turns their memory backup off and revokes their devices first, so a
commit already under way removes its own file and no device can start
another, removes every object under their Storage folder, and calls
`auth.admin.deleteUser`, which removes their rows through the foreign
keys, then sweeps the folder once more. Usage rows keep their numbers with the person
cut off (`user_id` set to null), so the cost history stays whole and names
nobody. It writes `account_deleted` with no user id and signs the browser
out. Coere's next request then answers `signed_out`, and the extension
removes its `coere.account`.

**The backup switches.** The site's old Settings page held the memory
backup switch (`profiles.memory_sync`) and the sensitive memories switch
(`include_sensitive`). The Console's Account card turns them off through
`POST /api/v1/account/memory` (8.12); only `/account` turns them on.
Turning the backup off removes the stored file and its index, and the
extension stops pushing.

**Not in the Console.** The username and the password are set on
`/account` only, and no route sets them for a device token: a token taken
from a browser must never be able to change how the account signs in.

## 8. The API

All routes are Next.js route handlers with `runtime = "nodejs"` and
`dynamic = "force-dynamic"`. Every answer carries `cache-control: no-store`
and `x-robots-tag: noindex`. There are no CORS headers: the extension holds
the site as a host, and only thin v4's web Console, on the site's own
origin, calls these routes from a page (below).

Auth is `Authorization: Bearer <device token>` except on `/auth/token`. One
database call, `device_auth(token_hash)` (section 10), checks the token and
returns the account, its plan, and every spend limit with the spend it is
checked against (`spend_state()`), so the gate needs no second call.

**The page session.** The routes the web Console's Account card and
Organization section call (`GET /account`, `POST /account/memory`,
`GET /devices`, `POST /devices/{id}/revoke`, `GET` and `DELETE /memory`,
`GET /org`, `/org/page`, `/org/index` and `POST /org/{action}`) also take a
page's session when no bearer token is sent (`src/lib/v1/page-auth.ts`): a
thin v4 frame's `coere_app` cookie (coere-v2 v4-thin.md 3.3), which names
the account and the device its ticket came from, else the site's own
session. Only a request from this site's own pages counts, by its `Origin`
or `Sec-Fetch-Site: same-origin`, so another site never spends the cookie.
The account and its limits come from `cloud_service_account` (migration 17),
and the checks after it are the device token's. A page session may do only
what a device token may: every step that answers `web_session` for a token
answers it for a page too. A page signed in on the site has no device:
`GET /account` answers `"device": null`, no browser in `GET /devices` is
`current`, and its per minute bucket is keyed by the account.

Errors outside the Anthropic routes are problem details
(`application/problem+json`):

```json
{ "type": "https://www.coere.ai/docs/errors#usage_limit", "title": "Monthly limit reached",
  "status": 429, "code": "usage_limit" }
```

| code | status | When |
|---|---|---|
| `signed_out` | 401 | No token, an unknown token, or a revoked one |
| `suspended` | 403 | The account is suspended |
| `invalid_grant` | 400 | A connect code that does not work, for any reason |
| `bad_request` | 400 | A body that does not match |
| `not_found` | 404 | Nothing there |
| `memory_sync_off` | 409 | A memory upload while the backup is off |
| `refused` | 409 | The request was understood and a rule said no (8.11, 8.12). The body adds `reason`, which names the rule, and `detail`, the line the Console shows as it is. `reason: 'web_session'` marks a step a device token may never take, whose line sends the person to `/account` |
| `sensitive_off` | 412 | A memory commit whose file holds sensitive memories while the person has them turned off; the extension refreshes its account and exports again |
| `too_large` | 413 | A body or file over its limit |
| `rate_limited` | 429 | Too many requests this minute, with `Retry-After` |
| `usage_limit` | 429 | The monthly, the lifetime or the daily limit (or the first build allowance) is spent. A spent day answers `Retry-After` until the next UTC midnight and the title "Daily limit reached"; a spent first build allowance is titled as the monthly limit |
| `unavailable` | 503 | The server is missing a setting it needs |

### 8.1 `POST /api/v1/auth/token`

No bearer. Body `{ code, verifier, extensionId, extensionVersion, name }`.
Answer `200 { token, device: { id, name }, user: { id, email, username } }`.
20 tries a minute per address, in the shared limiter.

### 8.2 `POST /api/v1/auth/revoke`

Revokes the calling token (`revoked_reason = 'signed_out'`). `204`.

### 8.3 `GET /api/v1/account`

```json
{ "user": { "id": "…", "email": "…", "username": null, "createdAt": "…", "avatarUrl": null },
  "plan": { "id": "free", "name": "Free", "monthlyLimitMicros": 5000000, "lifetimeLimitMicros": null, "storageLimitBytes": 26214400 },
  "usage": { "month": "2026-11-01", "costMicros": 0, "requests": 0, "inputTokens": 0, "outputTokens": 0 },
  "memory": { "sync": true, "includeSensitive": false, "uploadedAt": null, "bytes": null, "digest": null },
  "device": { "id": "…", "name": "Chrome on macOS" },
  "org": { "id": "…", "name": "…", "role": "member" },
  "totals": { "tokensSaved": 0, "tokensUsed": 0, "costMicros": 0, "memories": 0, "chats": 0 },
  "settingsVersion": 0, "shareUsage": true, "memoryResetAt": null, "fullResetAt": null }
```

`memoryResetAt` is when an admin last reset the account's memory, as an ISO
time to the millisecond, or null (6.11, migration 16 section M). It is read
on its own and is null on a database before that migration or on any
failed read, so the account always answers.
`fullResetAt` is when an admin last reset everything of the account, the
same way (6.12, migration `20261214000000_full_reset`), read on its own
and null before that migration or on any failed read.

`plan.monthlyLimitMicros` is the monthly limit in force: the account's own
or its plan's, held to the account's monthly ceiling
(`account_ceiling_micros`: the site's $10, or an invite's raised one;
before migration 14, `spend_ceiling_micros`), since the gate holds both.
So Ultra's $100 answers $10 under the site's ceiling. When
the ceiling cannot be read, it is the limit alone.

A suspended account gets this answer too, since the Console's backup
switches read it and turning the backup off stays in reach (8.12).

Beside these the answer carries `"shareUsage": true` (6.7) and
`"developer": false`. `developer` is `profiles.developer`, which only an
admin sets (docs/admin.md 15, migration `20261212000000_dev_round`); it is
read on its own and answers false on any failure, so it never fails the
account. The v4 extension keeps it with the account and shows its
developer views (AI cost, the speed benchmark, the token and time figures
of a run, Restart onboarding) only while it is true.

### 8.4 Anthropic: `/api/v1/anthropic/v1/...`

The paths the extension uses, and nothing else:

| Method | Path | Note |
|---|---|---|
| POST | `v1/messages` | metered |
| POST | `v1/messages/count_tokens` | counted, cost 0 |
| POST | `v1/messages/batches` | the batch id is stored as the caller's, also when the caller goes away before the answer |
| GET | `v1/messages/batches` | answered from the caller's own `ai_batches` rows of the last 30 days, newest first, each item fetched from Anthropic by id (one gone there is left out); `limit` at most 100, `after_id` pages on, and `first_id`, `last_id` and `has_more` describe the caller's own rows only |
| GET | `v1/messages/batches/{id}` | own batches only |
| POST | `v1/messages/batches/{id}/cancel` | own batches only |
| DELETE | `v1/messages/batches/{id}` | own batches only; a batch deleted before its results were metered is charged its reservation, then its row goes, also when Anthropic answers 404 because an earlier delete got through |
| GET | `v1/messages/batches/{id}/results` | own batches only, streamed, metered once at batch price |

Another path answers 404. Before forwarding:

- **Body.** At most 4 MiB.
- **Each request's params** (one for a message, each entry for a batch):
  `model` is one of `claude-opus-5-5`, `claude-sonnet-5-5`,
  `claude-haiku-5-5`; `max_tokens` is from 1 to 64,000; `stream` is
  missing or false; every tool is a client tool (no `type`, or `custom`),
  since a server tool's per use fee is not in `usage`; no `cache_control`,
  on a block or at the top of the request, asks for a `ttl` other than
  `5m`, since the price table has only the 5 minute cache write;
  `fallbacks` is missing or `default`, since a list can name another
  model; and `speed` is missing or `standard` and `inference_geo` missing
  or `global`, since fast mode and a named region are billed above the
  table.
- **Pictures and documents** are in the request itself: a picture as
  base64, a document as text or as blocks. One given by address or by
  stored file, and a PDF, are refused, since the spend reservation counts
  the request's bytes and these cost far more than their bytes say
  (section 8.10).
- **Coere's own prompts.** A message, and each entry of a batch, opens with
  one of the extension's pinned system prompts: the SHA-256 of its first
  system block (the whole `system` when it is a string) is one of those
  listed in `src/lib/v1/anthropic/prompt-shas.ts`, each the SHA coere-v2
  pins for that prompt. What changes per call goes in the messages, so the
  first block is always a whole pinned prompt. A token count is not held to
  it, since it costs nothing. A listed prompt is bound to the shape the
  extension sends it in: the prompt alone in the system (a string or one
  text block, so no second block carries other instructions), and
  `max_tokens` given and at most 16,000, the extension's own ceiling. A
  miss is logged by its SHA (with `:shape` when the prompt is listed but
  the shape is not) and a 12 character hash of the account's id, never the
  prompt's text or the id, at most once per SHA and five SHAs an account an
  hour on each server instance. For the Free plan, and any plan the site
  does not know, a miss is a `400 bad_request` (from 2026-12-02, the
  security audit: every system prompt in coere-v2's prompt registries is
  listed, and every way the extension sends one matches the shape). For
  Ultra and Team the check still only reports and the call goes on; once
  the logs show every v2 to v4 prompt, `PROMPT_CHECK` turns to `enforce`
  for them too. A package that adds a prompt version adds its SHA to the
  list first, and the site deploys before the extension.
- **The body forwarded** is the parsed body written out again, so Anthropic
  reads exactly what was checked. Its bytes are read under the cap while
  the device check runs, once the `authorization` header has a token's
  shape (`readRequest` in `anthropic/prepare.ts`). The parse, these checks
  and the prompt log wait until the gate has passed the device
  (`checkRequest`), so a caller with a made up token costs no parse and
  writes no line.
- **A batch** has at most 500 entries, and each names `max_tokens` of at
  most 16,000: the extension's own ceilings, which bound how far one batch's
  worst case can reach past a limit (section 8.10).
- **Headers forwarded:** `anthropic-version`, `content-type`, and
  `anthropic-beta` when each of its values is one of
  `message-batches-2024-09-24`, `token-counting-2024-11-01`,
  `server-side-fallback-2026-07-01`. `x-api-key` is the server's
  `ANTHROPIC_API_KEY`. Nothing else is forwarded.
- **Answer headers kept:** `content-type`, `request-id`, `retry-after`,
  `x-should-retry`. On a 429 the site adds `x-coere-limit` and replaces
  any the upstream sent under that name.

**The limit marker.** Every 429 on these routes and on Jev's carries
`x-coere-limit`, naming what refused the call: `spend-pending` (other
calls' expected costs fill a limit, `retry-after: 10`), `per-minute` (a
per minute lane, at most 30), `concurrency` (the live holds cap or the
overrun bound, 2), `upstream` (Anthropic's or Jev's own 429, with its
own `retry-after`) or `replay-wait` (a keyed call's rerun waited on the
first call with its key, below). The proxy's 504 for a call it cut at 285
seconds carries `duration` (below). The value is one of these six and carries
nothing about the person. A Jev `usage_limit` 429 is a spent limit and carries
none. An extension that does not know the header ignores it, and a 429
without it reads as an ordinary rate limit. The site deploys before an
extension that reads it.

Errors on these routes use Anthropic's own shape, so the memory runtime's
error classes keep working unchanged:

| Case | Status and body |
|---|---|
| No, unknown or revoked token | `401 {type:'error', error:{type:'authentication_error', message:'signed_out'}}` |
| Suspended | `403 {…permission_error, message:'account_suspended'}` |
| Monthly, lifetime or daily limit, or the first build allowance, spent | `400 {…invalid_request_error, message:'You have reached your specified monthly usage limit on coere.ai.'}` (or `lifetime`, or `daily` for a daily limit the operator set; a spent first build allowance reads as `monthly`). The runtime reads a message that starts "You have reached your specified" as a spend limit: it holds the queue, tries again every hour and on Try now, so raising the limit in the admin panel lets work go on within the hour |
| Per minute limit | `429 {…rate_limit_error, message:'rate_limited'}` with `retry-after` and `x-coere-limit: per-minute` |
| Spend held by other calls (`pending`) | `429 {…rate_limit_error, message:'rate_limited'}` with `retry-after: 10` and `x-coere-limit: spend-pending` |
| Too many calls at once (`concurrency`) | `429 {…rate_limit_error, message:'rate_limited'}` with `retry-after: 2` and `x-coere-limit: concurrency` |
| A keyed call's rerun waited on its key (`replay-wait`) | `429 {…rate_limit_error, message:'rate_limited'}` with `retry-after: 10`, or `1` when the key came free, and `x-coere-limit: replay-wait` |
| Model not allowed | `404 {…not_found_error, message:'model: <name>'}` |
| Beta not allowed | `400 {…invalid_request_error, message:'Unexpected value(s) for the \`anthropic-beta\` header.'}` |
| Body too large | `413 {…request_too_large, message:'request_too_large'}` |
| The site's first build budget for the day is spent (section 8.10) | the spent limit `400` above, reading `daily` |
| Anthropic's own 429, 529 or other 5xx | its status and error type with a fixed message: `rate_limited` for a 429, `overloaded` for an overload, `upstream_error` for the rest. Anthropic's message names Coere's organization and its per minute limits, so it stays behind. `retry-after` and the 429's `x-coere-limit: upstream` are kept. A 4xx about the caller's own request passes as it is |
| The call ran past the proxy's 285 second cut | `504 {…timeout_error, message:'duration'}` with `x-coere-limit: duration` and `x-should-retry: false`. The same call would be cut again, so the extension splits the work or stops |
| Server has no key, or Anthropic refuses Coere's own account (upstream 401, 402 or 403, a 400 "Your credit balance is too low" or "You have reached your specified", a 429 `enforced_spend_limit_reached`) | `503 {…api_error, message:'unavailable'}`, which the runtime retries on its own |

**Metering.** A successful message writes one usage row per model from its
`usage` (input, output, cache write, cache read) priced by the table in
section 11. With a refusal fallback, each entry of `usage.iterations` is
priced at its own model, the declined attempt included, as the extension's
own counter does. The rows and the call's hold go in one `settle_call`
before the answer is sent: one round trip after Anthropic answers, where
there were two (`record_usage`, then the hold's delete). It is tried twice;
a retry after a first try that landed but whose answer was lost counts
the call twice, which over counts and only then. Before migration
20261125000000_proxy_settle has run, PostgREST answers `PGRST202` and the
proxy makes the two calls as before, deleting the hold only once every row
landed.
Batch results are read as they stream through; when the stream ends, one
row per model is written at half price and the batch is marked metered, so
reading the results twice counts once. When that write fails twice, the
read breaks instead of ending, so the extension reads again in a minute
rather than deleting a batch that was not metered.

`maxDuration` is 300 seconds on every route, which works on every Vercel
plan: it is the most Hobby allows and Pro's default with Fluid compute. Most
calls end well inside it. The v4 extension waits up to 330 seconds for a non
streaming call (600 before 2026-11-24). From 2026-11-25 the proxy ends the
upstream fetch itself at 285 seconds (`UPSTREAM_CUT_MS`), counted from the
route's start, so the checks and any wait before the forward come off it
(from 2026-11-26), with the caller's own abort beside it, and answers the marked `504` above, so the extension
no longer reads Vercel's bare 504 as a passing server error and sends the
same too long call again. A batch create and a batch delete are not cut,
since once Anthropic has either the proxy must store or forget its row.
The cut call may be billed upstream and is not metered; its hold stays
until it runs out (section 8.10). A Pro team may raise the Claude route to
800, Vercel's ceiling there; then HOLD_SECONDS becomes 860 and the
extension's wait 830 seconds.

Keyed message calls (W2-RESUME-CLOUD, from 2026-11-26). A v4 extension
sends two headers on each message call: `x-coere-call-key`, an HMAC-SHA256
under a 32 byte secret only the device holds (kept in the memory file's
`setting` table, never exported or sent) of the job's id, its counted tries
and the SHA-256 of the body, and `x-coere-call-seal`, a second HMAC of that
key. A requeue that counts no try (a start after a close, the network, a
limit) sends the same key again; a counted retry sends a new one. A body the
same run of the job already had an answer for adds how many it had, so a
deliberate second ask of the same request (the sorting router's single
item re-ask) is a new call and never the stored answer it asks again. Neither
header goes to Anthropic. A keyed call is seen through when its caller
goes (since 2026-12-01 so is every call that holds spend, 8.10), so Chrome closing, a laptop sleeping or a dropped network no longer
cuts it upstream: it runs to its answer and is settled once, and its hold
goes then instead of running out. Its 2xx answer is sealed with
AES-256-GCM under the seal key and kept 24 hours in `call_replay`, at most
256 a device. coere.ai never stores the seal key, so it cannot read a
stored answer. A rerun with the same key and body is answered from it,
unsealed with the key it brings, with no hold, no charge and no call
upstream, marked `x-coere-replay: 1`. A key still running is waited for up
to 240 seconds, then answered `429` with `retry-after: 10` and
`x-coere-limit: replay-wait`, which the extension waits out with no try
counted and no cut to its calls in flight. A rerun that waited never sends
the call itself, since the wait took the route's time: when the key comes
free (the first call ended with no answer worth keeping), it lets the row go
and answers the same `429` with `retry-after: 1`, and its retry claims the
key with the route's full time. A different body, a
missing table or any read error goes as today's unkeyed call. The cost:
a person who never comes back pays once for the calls in flight when they
left, at their real cost.

### 8.5 Jev: `POST /api/v1/jev/v1/systemone`

Forwards to `https://api.typesafe.ai/v1/systemone` with `Authorization:
Bearer <JEV_API_KEY>`. Body at most 256 KiB, `model` one of `jev-1.14.0`,
`jev-1.13.0`. Metered from `usage.input_tokens`. With no `JEV_API_KEY` it
answers `403`, which sends the extension's classifier to Haiku at once.
Auth and limit errors are the same as 8.4's statuses with a plain
`{error:'…'}` body. A per minute 429 carries `x-coere-limit: per-minute`
and Jev's own 429 `upstream`; a spent limit's `usage_limit` 429 carries
none. Like a message, each call holds its worst case with `reserve_spend()`
before Jev is asked (8.10): every byte of the body as an input token, and
1,024 more, at the model's price, about a cent for a full body. The cost
and the hold's release are one `settle_call` of kind `jev`. A refused hold
answers as 8.10 says, in this shape: `pending` and `concurrency` a 429
with their marker, a spent limit or the monthly ceiling the `usage_limit`
429. Until migration 20261203200000_spend_cap's site, Jev calls took no
hold and were only metered after the answer.

### 8.6 Memory

**Thin v4** uploads no memory file: memory is built on coere.ai in a live
file per account (`memory/<user id>/live/`, migration 17's
`memory_stores`), and Download memory file exports it. These routes stay
for today's v4 build and an older copy.

- **`POST /api/v1/memory/upload`** `{ bytes, digest }`. With the backup off,
  `409 memory_sync_off`. While an admin's Reset memory waits for the
  extension (6.11), or Reset everything does (6.12), `409 refused` with `reason: 'memory_reset'`, and the
  commit below answers the same, also when the reset came while it ran. Over the plan's storage limit or 50 MiB,
  `413 too_large`. With the same digest already stored, `200 { skip: true }`.
  Otherwise `200 { skip: false, path, url }`, where `url` is a signed upload
  URL for `<user id>/incoming/staged.coere` that lives 2 hours. The path is
  the same for every upload of the account and the address is signed with
  upsert, since a signed address cannot be revoked: however many addresses
  a client asks for, they all name one object, which a later upload
  replaces. Anything else staged before is removed first, so an account
  holds at most one staged file, and an upload never committed cannot fill
  Storage (from 2026-12-02; before, each upload had a fresh random path, and
  addresses asked for before any upload could each fill one).
- **`PUT <url>`** with the zip as the body and
  `content-type: application/vnd.coere.memory+zip`. This goes straight to
  Supabase Storage, so the file never passes through the site's 4.5 MB
  request limit. Exactly what `@supabase/storage-js` 2.118's
  `uploadToSignedUrl` sends, read from its source:
  - `url` is used as given:
    `<SUPABASE_URL>/storage/v1/object/upload/sign/memory/<path>?token=<jwt>`.
    The token in the query is the only permission. Send no
    `Authorization`, no `apikey` and no device token.
  - Method `PUT`. The body is the zip's raw bytes (an `ArrayBuffer` or
    `Uint8Array`), not a form: storage-js sends a `FormData` body only when
    handed a `Blob`.
  - Headers: `content-type: application/vnd.coere.memory+zip` (the bucket
    refuses any other type), `x-upsert: false` and
    `cache-control: max-age=3600`.
  - Success is `200` with JSON `{ "Key": "memory/<path>", "Id": "…" }`.
    A refusal is a 4xx with JSON `{ statusCode, error, message }`: a wrong
    type or an expired token (the address lives 2 hours), a file over the
    bucket's 50 MiB, or, should Storage not honour the address's upsert, a
    second PUT over a file still staged, which conflicts; the extension then
    uploads again, which clears the staged file first.
  - Storage answers the CORS preflight for any origin, so the extension
    needs no host permission for the Supabase host.
- **`POST /api/v1/memory/commit`** `{ path }`, the path the upload
  answered (only the account's own `staged.coere`). The server reads the staged
  file, checks it is a `.coere` zip (the `mimetype` entry) under the limit
  and with at most 50,000 entries, since the zip reader's work grows with
  the square of the entry count,
  reads `manifest.json`, takes the counts from it, builds the index
  (section 8.7), writes the bytes over `<user id>/memory.coere` in one
  upsert (so a failed write keeps the old copy), writes
  `<user id>/index.json`, removes its own staged file, and upserts
  `memory_files`. A file holding sensitive memories while the person has
  them off is removed and answered `412 sensitive_off`, so the stored copy
  never holds what they opted out of. On that answer the stored file is
  read again by today's rule (a fact with a sensitivity, or anything in
  Health, Money, or Beliefs and values) and removed when it fails, since a
  copy stored before that rule has `includes_sensitive` false when only its
  facts were checked. Turning sensitive memories off reads it the same way
  (`stored-sensitive.ts`), and `scripts/memory/sweep-sensitive.mts` runs
  that check once over every such account at deploy. Answer
  `200 { bytes, digest, uploadedAt, counts: { memories, entities, links, chats, documents, sections } }`.
- **`GET /api/v1/memory`** answers `200 { url }`, a download link that lives
  60 seconds, or `404`.
- **`DELETE /api/v1/memory`** removes the file, the index and the row. `204`.

### 8.7 The memory index

**Thin v4** reads memory through the engine on coere.ai, so it needs no
index; the index below belongs to the uploaded copy.

`<user id>/index.json`, made at commit so the dashboard never unzips a
large file:

```ts
{ v: 1, digest: string, created: string, timeZone: string | null, self: string | null,
  sections: { key: string, name: string }[],
  entities: { id: string, kind: string, name: string, section: string, parent: string | null, importance: number }[],
  facts: { id: string, subject: string, under: string | null, kind: string, key: string | null,
           text: string, importance: number, status: string, sensitivity: string | null,
           first: string | null, last: string | null, sources: number }[],
  relations: { id: string, from: string, type: string, to: string }[],
  sources: { id: string, platform: string, title: string, capturedAt: string | null, messages: number }[],
  documents: { path: string, title: string }[],
  truncated: boolean }
```

Quotes stay in the `.coere` file and out of the index. Past 50,000 facts the
index keeps the most important and sets `truncated`.

### 8.8 Settings

- **`GET /api/v1/settings`** answers `200 { version, updatedAt, settings }`,
  where `settings` maps a synced key (section 6.6) to its value.
- **`PUT /api/v1/settings`** `{ settings }` merges the given keys and
  answers the same shape.

A value must be a JSON object of at most 8 KiB. An unknown key, or
`on`/`grantedAt` inside `coere.browser_use`, is refused with
`400 bad_request`. The whole record is at most 64 KiB.

### 8.9 Events

**`POST /api/v1/events`** `{ events: [{ kind, count, tokensSaved? }] }`,
at most 50 entries, each kind from section 6.7, each count from 1 to
100,000, `tokensSaved` from 0 to 100,000,000 and only on `context_import`
and `transfer`. `204`. Entries of one kind are summed and clamped: 5,000
`extract_chat` and 1,000 of any other kind a request, and `tokensSaved` at
most 1,000,000 for each use counted (`src/lib/v1/events.ts`). One
`record_app_events_capped` call then holds the account, across all its
devices, to 20,000 of a kind and 200,000,000 tokens saved a UTC day (a
device token costs nothing to mint, so a bound per device would bound
nothing), drops an entry with no room left,
stores the rest and adds it to the totals. Real batches sit far below
both bounds. A batch is clamped rather than refused, since the extension
keeps a refused batch and sends it again. Before migration
20261125000000_proxy_settle has run, `record_app_events` takes the batch
with the per request caps alone.

**Measures.** The body may also carry `measures`, an optional array kept
apart from `events` so an older site ignores it and a malformed measure is
dropped alone, never the counts (`src/lib/growth/measures.ts`). An empty
`events` is allowed when `measures` is not empty; with neither it is `400`.
The body cap is 32 KiB. Each entry: `kind` (`chat_save`, `extract_all`,
`memory_build`, `context_import`, `transfer`), `hour` and `ai` as for
events (`memory_build` stores no AI), `runs` 1 to 10,000, and only the
fields its kind takes, each held to a bound per run: `ms` (a chat save at
most 600,000 a run, Extract all and a build 604,800,000), `hist` (12 whole
numbers summing to at most `runs`), `chars` (10,000,000), `chats`
(100,000), `failures` (100,000), `memories` (a build 1,000,000, an import
10,000), `firstBuilds` (1), `sourceTokens` and `injectedTokens`
(100,000,000), `tokensMoved` (100,000,000). At most 50 entries; entries of
one kind, AI and hour are summed. After the counts are stored,
`record_app_measures(p_user, p_measures, p_day_runs = 20000)` adds them to
`activity_measure_daily`, nothing while the person has usage statistics
off, and drops an entry that would take the account past 20,000 runs of
its kind that UTC day. A measures error is logged with its code and the
answer is still `204`, so the extension never sends the counts twice.

### 8.11 Organization

**`GET /api/v1/org`** answers `200 { org: { id, name, role, sharedSections, access } | null }`.
**`GET /api/v1/org/index`** answers the organization's merged index (the
shape of section 8.7, with a `contributor` user id on each fact) or `404`,
cut to the sections the member may read. One answer holds at most 5,000
facts, the most important first, and fewer when it would pass 4 MB (a
Vercel function answers at most 4.5 MB); `truncated` is then true. When
facts must be left out, each contributing member keeps the same number of
their own most important (14.2). Only
members may read it. The Console's Organization section draws it with the
Memory page's own graph; reading the organization graph into context is
the next step after this build (section 14.5).

**`GET /api/v1/org/page`** answers what the Organization section shows,
in the shape of the site's `src/lib/org/page-data.ts`:

```ts
{ org: { id, name, plan, sharedSections: string[], defaultAccess: { read: "all" | string[], contribute: boolean },
         sections: { key, name }[] } | null,
  me: { userId, role: "admin" | "member", shareMemory: boolean, access, readable: string[] } | null,
  members: { userId, name, username: string | null, email: null, role, access: object | null, effective, shareMemory,
             joinedAt, tokensSaved, memoriesShared }[],
  invites: { id, name, role, createdAt, expiresAt }[],
  totals: { tokensSaved, memories, chats, members, costMicros, monthCostMicros } | null,
  myInvites: { id, orgName, role, invitedBy: string | null, expiresAt }[] }
```

`sections` is every section an admin may share: the base ones, then any
the graph or the settings name. A member's `email` is always null (kept so
the shape holds; an organization never sees a member's email), and the open
`invites` are filled for an admin only. With no organization, `org`, `me` and
`totals` are null, `members` and `invites` empty, and `myInvites` holds the
invites waiting for the person.

A member with usage statistics off reads `tokensSaved` 0, like one who
saved nothing, and the answer never says which colleagues share. While any
member does not share, `totals.tokensSaved` is the sum of the members'
shown values; while everyone shares it is `org_totals.tokens_saved`
(2026-12-01).

**`POST /api/v1/org/{action}`** runs one action by the same rules the
site's dashboard ran (14.1), for the person the token belongs to and only
inside their own organization. Body at most 16 KiB.

| Action | Body | Who |
|---|---|---|
| `invite` | `{ login, role? }`, the username of an existing account, `role` `member` by default | refused for a device token; an admin on `/account`, at most 30 an hour |
| `revoke-invite` | `{ inviteId }` | admin |
| `accept` | `{ inviteId }` | the invited person; refused for a device token and done on `/account` |
| `decline` | `{ inviteId }` | the invited person |
| `role` | `{ userId, role }` | admin; `role: 'admin'` is refused for a device token and done on `/account` |
| `access` | `{ userId, access }`, `{ read, contribute }` or `null` for the organization's default | admin |
| `remove` | `{ userId }` | admin, not on themselves |
| `leave` | `{}` | any member |
| `share` | `{ on }` | any member; `on: true` is refused for a device token and done on `/account` |
| `settings` | `{ name, sections, defaultAccess }` | admin |

Done answers `200 { notice }`, the line to show or null; the Console then
reads `/org/page` again. A rule's no answers `409 refused` with one of
these `reason`s and its `detail`: `not_member`, `not_admin`,
`last_admin`, `self`, `bad_login`, `no_account`, `in_org`, `pending`,
`too_many`, `invite_not_found`, `invite_expired`, `already_in_org`,
`bad_name`, `no_sections`, `web_session`. An invite, or making someone an
admin, answers `web_session` with the line "To invite someone or make an
admin, sign in at coere.ai/account.": a person let in with a copied
token would stay after the token is revoked. Accepting an invite and
turning sharing on answer `web_session` with "To join an organization or
share your memory with it, sign in at coere.ai/account. You can stop
sharing here.": with a copied token they would start sending the person's
memory to an organization, which would go on after the token is revoked
(from 2026-12-02, the security audit). Declining, leaving and turning
sharing off stay open to a device token. An unknown action is `404`,
a body that does not match `400 bad_request`. Invites, joins, leaving and removals write
the same security events as on the dashboard.

### 8.12 Account

These keep working for a suspended account, so a person can always see
where they are signed in, sign a browser out and stop the backup.

**`GET /api/v1/devices`** answers the connected browsers, newest first, at
most 50:
`200 { devices: [{ id, name, tokenHint, extensionVersion, createdAt, lastUsedAt, revokedAt, current }] }`,
where `current` marks the browser that asked.

**`POST /api/v1/devices/{id}/revoke`** revokes one of the caller's own
browsers (`revoked_reason = 'user'`) and writes `device_revoked`. `204`,
also for one already revoked. An id that is not one of theirs is `404`.
Revoking the calling browser signs it out, as `/auth/revoke` does.

**`POST /api/v1/account/memory`** `{ sync?, includeSensitive? }` turns
the memory backup switches off: at least one, each a boolean, nothing else
(`400` otherwise). Turning either on is `409 refused` with `reason:
'web_session'` and the line "To turn this on, sign in at coere.ai/account.
You can turn it off here.": a copied token could otherwise make the
person's own browser upload its memory, sensitive memories too, for the
copy to download. `sync: false` also removes the stored file, its index
and the person's part of their organization's graph, and writes
`memory_deleted`. `includeSensitive: false` removes the same three when
the stored file holds sensitive memories, so the copy never keeps what the
person opted out of, and the extension sends a copy without them soon
after: at once when the Console changed the switch, and at its next account
read (every 30 minutes) when `/account` did. A commit already under way
reads both switches again after its writes and removes its own file when
either went off. Answers `200 { memory: { sync, includeSensitive } }` as
they now stand. A suspended account may use it too, since off removes its
data.

**`POST /api/v1/account/memory/reset`** `{ appliedAt }` says the extension
applied an admin's Reset memory (6.11): it wiped its memory for the stamp
`GET /api/v1/account` answered as `memoryResetAt`. Exactly that one field,
an ISO time (`400` otherwise). `memory_reset_applied` records it only when
it is the account's newest stamp, to the millisecond, so the admin page
reads Reset applied and backups go again. `204` whether or not it was the
newest, and before migration 16. A suspended account may send it too.

**`POST /api/v1/account/full-reset`** `{ appliedAt }` says the extension
applied an admin's Reset everything (6.12): it wiped its saved chats,
memory and first run for the stamp `GET /api/v1/account` answered as
`fullResetAt`. The body is checked as for the memory reset, and
`full_reset_applied` records it only when it is the account's newest full
reset, to the millisecond. `204` whether or not it was the newest, and
before the migration. A suspended account may send it too.

**`POST /api/v1/account/delete`** `{ email }` never deletes. A copied
token could read the account from `GET /account` and type it, so after the
token and the body check it answers `409 refused` with `reason:
'web_session'` and the line "To delete your account, sign in at
coere.ai/account and delete it there." The account is deleted on
`/account` alone (section 7).

### 8.10 Limits

| What | Limit |
|---|---|
| Requests per minute per device | held in memory per server instance, in lanes (`src/lib/v1/lanes.ts`). The `default` lane, the plan's `requests_per_minute`, holds only the account, settings, events and memory routes, so a build never starves them. A message that is not Haiku, and every batch call, counts in `message`: five times that and at least 600, since a build with about 100 calls in flight starts about 300 a minute. A Haiku message counts in `haiku`, thirty times that and at least 2,000, since without Jev Haiku sorts every chat of a build. Jev calls and `count_tokens` each keep their own, ten times that and at least 1,000. A message's lane is chosen by its model, so its per minute check runs once the body is read. A refusal's `retry-after` is at most 30 seconds (MAX_RATE_RETRY_SECONDS), the longest the extension waits before giving an item up. The guard against a runaway loop on the model calls rests on the spend limits, the live holds cap and the overrun bound below |
| Monthly ceiling | $10 for every account, whatever its plan or its own limits (`site_settings` key `spend.monthly_ceiling`, `{"micros": N}`, set on `/admin/limits`), per UTC month, against the month's whole spend, the first build's included. Held hard before every metered call: see below |
| Monthly spend | the person's own `monthly_limit_micros` when the operator set one, else the plan's ($5 on Free, $10 on Premium, $100 on Ultra, $10 on Team, for each member's own account), per UTC month, once the account's free first build has finished, against the month's spend after that build, checked before every metered call, and held as hard as the ceiling |
| Lifetime spend | the person's own `lifetime_limit_micros` when set, else the plan's (null on every seeded plan, meaning none), against `user_totals.cost_micros`, checked before every metered call, always |
| First build allowance | the person's own `first_build_limit_micros` when set, else the plan's ($10 on every seeded plan), in place of the monthly and daily limits until the first memory build finishes, against everything spent since the free build began |
| Daily spend | the person's own `daily_limit_micros` when set, else the plan's: null on every seeded plan, meaning none. When the operator sets one, it applies per UTC day once the free first build has finished, against the day's spend after that build |
| Memory file | the plan's `storage_limit_bytes`, and never over 50 MiB, Supabase Storage's default project upload limit (fixed on Free), which a bucket limit cannot raise |
| AI requests | on the Anthropic and Jev routes, across every server instance (`src/lib/security/limit.ts`): 6,000 a minute per address, 3,000 a minute per account and 200,000 a day per account (`ai.ip`, `ai.user`, `ai.user_day`). Only a request whose header has a token's shape is counted, so one with no token is turned away with no database write. A build makes about 300 model calls a minute, so these only stop a loop or a stolen token, and they bound the free calls, such as `count_tokens`, which no spend limit does. A minute's refusal is the per minute 429; the day's is the spent daily limit, so the extension tries again hourly. Each refusal writes a `rate_limited` security event at most once a minute |
| `/auth/token` | 20 a minute per address |

**Spend reservations.** The checks above read spend
already recorded, which lands only after Anthropic answers. So before a
message or a batch is forwarded, the proxy holds it with
`reserve_spend()`. Each hold keeps two costs. Its worst case: input
counted as one token per byte of the request's JSON, plus 1,024 for what
Anthropic adds that is not in the request (the tool use prompt), and
5,000 more for each picture, priced as cache writes, plus `max_tokens` (or 64,000) of
output, at the asked model's price, half for a batch. No token is shorter
than a byte, so the count is never below the real one, and the long prompt
tier it picks (Haiku above 100K tokens) is never below the real tier. It
was two bytes a token until 2026-12-01, which dense text (random
punctuation, rare characters, found first with the free `count_tokens`)
could pass, so a Haiku call near 100K tokens was held at the base price
and settled at five times it. A request with a
refusal fallback (`fallbacks: "default"`) can run twice in one call, and
both runs are billed, so its worst case adds a second run at the dearest
allowed model's price. Its expected cost:
input at three bytes a token, still as cache writes, plus
min(`max_tokens`, HOLD_OUTPUT_TOKENS = 2,000) of output, never above the
worst case (`anthropic/worst-case.ts`). A hold is let go once the call's
cost is known (`holdOutcome` in `src/lib/v1/hold-rules.ts`): in the same
`settle_call` that records a message's usage, in the same `store_batch`
that stores a new batch's reservation, when Anthropic answers an error,
which it does not bill, or when the connection to Anthropic never opened
(a refused connection, a name that did not resolve, a connect timeout or a
certificate the handshake refused: `neverSent` in
`anthropic/upstream-cut.ts`). A hold let go apart from a record is
deleted, then set to charge nothing if the delete failed, then deleted
again (`letHoldGo`), so one left behind never charges a call that cost
nothing. When Anthropic may have billed a call whose cost was not recorded
(the 285 second cut, a connection that broke after it opened, a failed
read of the answer, or a record that failed twice), the hold stays and runs out, so that spend keeps counting instead of
vanishing at once. A batch create is the exception: when its forward
fails its hold goes, since a batch the proxy never stored can be read by
no one, and its worst case may be more than the person has left. Its hold
stays only when the answer came and could not be read. When it runs out
unreleased, the next `reserve_spend` of the account records it as spend
(a `usage_events` row with status 504 and request id `expired_hold`)
before deleting it: its `charge_micros` when the proxy set one, else its
worst case (`keptCharge` in `hold-rules.ts`). A cost known but not
recorded is charged as it is; every other kept hold is charged its worst
case, since what Anthropic billed is not known. A call that holds spend
does not follow its caller (`followedSignal`): when the extension's tab
closes or the connection drops, the proxy still waits for Anthropic's
answer and settles its real cost, and only its own 285 second cut ends
the call early. Until 2026-12-01 a caller who went cut the call upstream
and its hold was charged its expected cost and 300 output tokens a second
it ran, while Anthropic may have billed the whole run: an account holder
could drop each connection a second in and pass the monthly ceiling many
times over. Until migration
20261125000000_proxy_settle, an expired hold was deleted for free, so a
call that outran the route could be repeated without end with nothing
charged. A hold is void after HOLD_SECONDS = 360 seconds, the route's 300
second `maxDuration` and a minute (900 before 2026-11-24, which kept a hold
ten minutes past a call Vercel cut off). Pending spend is every live hold
plus the `reserved_micros` of each batch not yet metered. A message is
checked against every limit in force and refused in this order:

1. its spent limit, the `usage_limit` 400, when its own expected cost does
   not fit beside the spend and the batches not yet metered;
2. `pending`, `429 rate_limited` with `retry-after: 10` and
   `x-coere-limit: spend-pending`, when spend plus every hold's expected
   cost plus its own would pass the limit: those holds go as each call
   answers, so a first build slows near its allowance and never stops for
   an hour on a limit that is not spent;
3. `concurrency`, `429` with `retry-after: 2` and `x-coere-limit:
   concurrency`, when the account already has MAX_LIVE_HOLDS = 128 live
   holds, or when spend plus every hold's worst case plus its own would
   pass the limit by more than the overrun bound, $5 (OVERRUN_MICROS in
   `src/lib/v1/hold-rules.ts`). With no other hold live, a call that alone
   passes a limit by more than $5 gets its spent limit instead. A
   concurrency refusal writes a `rate_limited` security event at most once
   a minute per device.

**The monthly ceiling and the hard month** (migration
20261203200000_spend_cap). Before the softer `pending`, `concurrency` and
overrun rules, once the account's own spent limits and the site's first
build budget have passed, `reserve_spend()` asks `spend_cap_refusal()`. A
hold is refused when the UTC month's whole spend (`usage_monthly`, the
first build's included), plus every expired hold's charge, plus every
batch not yet metered, plus this call's whole worst case would pass the
ceiling: `ceiling`, answered as the spent month 400 (Jev's `usage_limit`
429). Once the first build is done the plan's monthly limit (the
account's own when set) is held the same way against the month's spend
after the build: `monthly`. When the call fits alone and only the live
holds keep it out, it is `pending`. No overrun is allowed on either, and
a batch is held to it like a message. The ceiling is read by
`spend_ceiling_micros()`: $10 when the row is missing or broken, so a
mistake never lifts it, and never above $1,000. A trigger on
`spend_holds` runs the same rule before any hold is written, so the four
argument `reserve_spend` and any other writer meet it too; it raises
`spend_cap: <reason>`, which the site reads as that refusal. A settled
call costs at most its worst case, and a kept hold is charged its worst
case unless its cost is known, so the month's spend can never pass the
ceiling. That rests on the price table matching what Anthropic bills and
on the server running a request through to its answer after the caller
goes; the tests run against stand ins, which prove neither about the live
services. The operator's pages show the ceiling beside each account's
limits, against its whole UTC month, and mark the account paused once
that reaches it (`limitsInForce`). Before this migration runs the Limits
page says that no ceiling holds AI calls yet, since `reserve_spend` does
not read the row, even once it is saved. `src/app/api/v1/ai-gate.test.ts` proves that only the
Anthropic and Jev routes can reach a provider, and that neither reaches
one for a call that spends without a granted hold;
`scripts/db/checks-spend-cap.mjs` proves the database rule.

For the limits the ceiling does not cover (the first build allowance,
the daily and the lifetime limit), all of an account's calls in flight
together can pass a limit by at most $5 even if every one used its worst
case. In practice the ceiling binds first, since it holds every worst
case whole: for a Sonnet extraction of about 20k tokens at 16,000
`max_tokens` (worst case about $0.36, expected about $0.087), 27 calls fit
at once before anything is spent, and fewer as the month's spend nears
$10. Haiku calls meet the 128 cap. Holds made by the four argument `reserve_spend`, and the site
before the migration `20261124000000_build_lane_holds.sql` has run (it
falls back to that function on PostgREST's PGRST202), count at their worst
case. A batch keeps its old rules: its hold is its worst case. From
migration 20261125000000_proxy_settle, a batch that does not fit only
because of the message holds in flight (spend and the batches not yet
metered alone leave room) is `pending`, as a message is, not its spent
limit, which the extension would hold for an hour; spend or batches
filling the limit are still the limit. The four argument function keeps
the old answer.

**The site's first build budget.** Every new account gets a $10 first
build on Coere's key, and sign up needs only a username. So the seven
argument `reserve_spend` also refuses a call of an account still in its
first build as `site_budget` once today's first build spend across the
whole site (`first_build_daily`, kept per UTC day by a trigger on
`usage_events`), plus the reservations of every first build batch not yet
metered, plus the expected cost of every first build call in flight, plus
the call's expected cost (a batch's worst case), passes
`site_settings` key `budget.first_build_daily`, `{"micros": N}`. The
migration seeds it at $1,000 a day, about a hundred whole first builds;
the operator changes it in the SQL editor, or deletes the row for no
ceiling. An account's own spent limit is named first. The proxy answers
it as the spent limit 400 reading `daily`, so the extension holds its
queue and tries again hourly, and logs that the budget is spent. A
batch's cost lands in the day's row only when its results are read, often
hours later or on another day, so a first build batch counts in flight
until it is metered, but only for the 24 hours Anthropic can run it, and
each account's batches count at most its own first build allowance: a few
accounts' batches they never read cannot hold the budget full for every
new account. Every first build call in flight counts at its expected cost,
an expired hold too until it is charged, and the check takes one
transaction lock, so calls made at once by many accounts cannot all pass
it together (from `20261204000000_audit_fixes.sql`, the security audit;
before it the holds in flight were not counted and the batches counted
whole and forever).

Under the first build allowance, the daily and the lifetime limit, a
batch may start while nothing is at the limit, since its worst case is
far above what it costs and a small plan could otherwise never batch. It
never passes the ceiling or the month: there its whole worst case must
fit. Its
reservation then holds every other call back until its results are metered.
A batch never metered within 30 days (its results expire after 29), or
deleted before its results were read, is charged its reservation. So a limit can be passed by at most one batch's
worst case, never by an unbounded amount. While a spend limit holds the
extension's queue, it still polls and reads the batches it already sent,
and tests the limit again as soon as one is read (with one batch create
when no direct call is queued), so a reservation never holds it for good.

The first build allowance, and a daily limit when one is set, are held the
same way. Pending spend counts against whichever limit is in force when the
next call is checked, so any limit can be passed by one batch's worst case
at most, the same bound as the month.

**The free first build, then the monthly limit.** Every account gets one
free memory build, then its plan's monthly limit. `profiles.first_build_at`
is set by `record_app_events()` the first time a `memory_built` event
arrives, which the extension sends when a build finishes. Until then the
first build allowance ($10) applies in place of the monthly and daily
limits, against everything spent since the free build began, so an account
that never finishes a build still cannot spend without bound. After it, the
monthly limit applies to the UTC month's spend from `usage_monthly`, less
what the first build spent in the month it finished
(`first_build_mark_micros`), so the free build never counts against a
month: a free person who spends $9 on the first build still has the whole
$5 of that month after it. There is no daily limit unless the operator sets
one on `/admin/limits` or on an account's page; it then counts the UTC
day's spend after the first build the same way. The lifetime limit applies
throughout. `spend_state()` resolves all of this in one place, and
`device_auth()`, `reserve_spend()` and the admin pages read it.

The operator can reset the free first build on the account's page: the
allowance applies again, counting only what is spent after the reset, and
the monthly limit waits for the next finished build. Spend in that month
before the reset no longer counts against it. Reset memory (6.11) and
Reset everything (6.12) reset the free first build the same way.

**The person never sees a limit.** A signed in session cannot read any of
the limit columns, `spend_state()` or the holds. The dashboard shows only
the person's own use (section 7). `GET /api/v1/account` still answers the resolved monthly and lifetime
limits for the extension, which shows no number from them in v4. When a
limit is reached, the extension shows its usual limit message and tries
again each hour; a spent month lifts on the first of the next and a spent
day at the next UTC midnight. When several limits are spent, the refusal
names the one that lasts longest: lifetime, then the first build allowance,
then monthly, then daily.

### 8.13 Install: `POST /api/v1/install`

The v4 extension's one anonymous install ping. No token, no cookie, no
CORS headers. Body at most 1 KiB, exactly
`{ installId, version, lang, reason }`: `installId` an install id (section
2), made in the last 30 days for `reason: "install"` (a retried ping can
be days late), or any time since 2026 for `"update"` (an install from
before this version), and for either at most a day ahead of the server's
clock (a computer's clock can run fast); `version`
`^[0-9]{1,5}(\.[0-9]{1,5}){0,3}$`; `lang` a language tag of at most 16
characters, stored lowercase; any other field is `400`. `growth_install_ping`
stores the id, version, language and when it arrived, and nothing else: no
address, no user agent. Answers `204` stored or already known, `400`,
`413`, `429` past 30 an hour from one address (`install.ip`, with
`Retry-After`), `503` with no database or before migration 14. No install
id is logged. Anyone can post made up ids; that inflates the installs
reported and opens nothing, and the admin pages say "installs reported".

### 8.14 Browser errors: `POST /api/dev-errors`

The site's own pages and the v4 extension's pages, worker and offscreen
document report their uncaught errors, unhandled promise rejections and
console errors and warnings here, for the admin Dev page (docs/security.md
17 in the site repository). Never a content script on a chat site. The
extension posts from its worker with a keepalive fetch, `credentials:
"omit"`, and the device token as `Authorization: Bearer` when the browser
is connected; the pages hand their reports to the worker by message.
Body at most 16 KiB:
`{ v: 1, source: "site" | "extension", page, app, events: [{ kind, message, stack, repeats, page? }] }`,
with `kind` one of `error`, `rejection`, `warning`, 1 to 20 events, and
`page` a site path or, for the extension, one of `worker`, `offscreen`,
`console`, `onboarding`, `popup`. `app` is the extension's version. Both
sides scrub each report first (no query or hash in a URL, no email, no
long number, nothing shaped like a key, short message and stack); the
route scrubs it again. It stores the kind, message, stack, source, page,
browser and OS family, version, the account or none, and a fingerprint,
for 30 days. Answers `204`, `400`, `403` for a bot or a wrong origin,
`413`, `429` past 60 a minute from one address (`dev_error.ip`, with
`Retry-After`), `503` with no database or before migration file 16. The
extension never retries.

## 9. The admin panel

`/statistics` becomes `/admin`, and `/statistics` redirects there. The guard
stays the USER and PASSWORD pair with its signed cookie, and an account
session never opens it. It keeps its own look (`stats.css`), always dark
whatever the system setting: a near black graphite ground, a sidebar about
260 wide with the product name at the top and the sections grouped under
quiet labels (Overview: Statistics, Analytics; People: Users,
Organizations, Interested; Growth: Growth, Retention, Custom; Money:
Spending, Limits; Trust: Security, Email; Site: Launch, Database), with a count in muted mono beside Users,
Organizations and Interested, and the page on the right. On a phone the
sidebar folds into one menu button. Sections:

| Path | Shows |
|---|---|
| `/admin` | **Statistics**: one range (7, 30 and 90 days, 12 months) and one time zone switch (UTC or the viewer's own zone, by name) for the whole page. Tiles: accounts and how many share usage statistics; active today, in 7 days and in 30 days (the account's Coere reached coere.ai then, `profiles.last_seen_at`, said under the tiles); confirmed sign ups, chats saved, memory sent, tokens moved (tokens sent into chats), AI tokens and AI spend over the range, each with its change on the range before in plain words. A year graph as GitHub draws it (53 weeks of UTC days, four steps of one hue, month and weekday labels, one cell takes Tab and the arrow keys move, a readout line and a table by month) with a switch for chats saved, tokens moved and active accounts. Peak times: day of week by hour in the chosen zone, an average hour of the range, for saves and sends, active accounts and AI calls, with the five busiest hours listed. What moved where: chats saved into Coere by the AI they came from, memory sent into a chat by the AI it went to, the two directions side by side, and the other features by use. Trends by day with a 7 day average. **Download CSV** of the days, the breakdown or the peak grid, never a row per person. Below: organizations, memories, chats in memory and storage as they stand, the lifetime flows (tokens saved, context imports, transfers, extractions, Cori chats, actions), and the top accounts (people who share usage statistics only) and organizations by tokens saved. The range's chats saved, memory sent and tokens moved are counted only while a person shares usage statistics; the product rollups name nobody, so counts from before someone turned it off stay in them. Before migration `20261126100000_activity` the page says so and shows the totals from before it. |
| `/admin/analytics` | Site analytics, as `/statistics` showed them. |
| `/admin/growth` | **Growth** (section 17): sign ups, growth rates, sources, the funnel, invites and referrals, active people (Active: a feature used that day; Seen: Coere reached coere.ai), usage, AI tokens, tokens saved and time saved with the formula, cost per seen account, timings and a split by AI site, over 7, 30 or 90 days, 12 months or all time. The **Referrals** table lists every referral with a status filter, 50 a page, with **Void** (asks for a note, takes back any credit) and **Restore**. Data from `GET /api/admin/growth`, `GET /api/admin/growth/referrals` and `GET /api/admin/growth/csv`. |
| `/admin/retention` | **Retention** (section 17): weekly cohorts, D1, D7 and D30, installs kept, uninstalls and their reasons, joins against leaves, churned and resurrected, usage per retained user, time to first memory, backup on and account lifetime. Data from `GET /api/admin/retention`. |
| `/admin/custom` | **Custom** (section 17): the invite only switch at the top (3.1.5, data from `GET /api/admin/invite-lock`); make a personal invite link (name, note, company or role, plan, how long it is free, a raised monthly ceiling, link expiry, uses, admin note, language); the full link shows once with Copy. A line counting invites made, opened, claimed, and opened but not claimed, a filter (All, Claimed, Not claimed, Expired or revoked), and every invite with **Claimed** (Not yet, or each account that holds it, linked to its panel, with the day, and given when an admin gave it), its status (Created, Opened, Redeemed, Used up, Expired, Revoked), opens and uses, with **Copy link**, **Edit notes**, **Give to an account** and **Revoke**. Data from `GET /api/admin/custom`. |
| `/admin/users` | Accounts, 50 a page, paged on the server: username and display name, organization, chats saved, tokens moved, AI spend, last active, joined, whether they share usage statistics, plan, status, devices, this month's cost, whether the free first build is used, memory file size. Searchable by the start of a username; sortable, highest first, by chats saved, tokens moved, AI spend, last active and joined; the numbers over all time or the last 30 days (a 30 day sort by a number lists only the people with some of it). A person who turned usage statistics off shows no feature count, not even one kept from before they turned it off, and has no place in the sorts by chats saved or tokens moved, so no row, rank or page cursor carries one; their AI spend is billing and shows. Counts of accounts, suspended accounts, live devices and this month's cost above, and confirmed sign ups by day. Before migration `20261126300000_admin_people` the list is the newest accounts first, with no activity columns. Opening an account shows its totals, each limit in force with its spend as the gate reads it (the first build against the allowance while it runs, then this month after the build, today when a daily limit is set, and the lifetime limit when there is one), and its knowledge graph, and their own activity over a range and zone: a year graph of chats saved, tokens moved and AI calls, peak times (kept in UTC hours by month and moved by whole hours, so close but not exact across a change of clocks or in a zone half an hour off UTC) and what they moved where; or one line saying they do not share usage statistics, in which case the server reads none of their activity and their feature totals (tokens saved, context imports, transfers, extractions, Cori chats, actions) read Not shared. Actions: change plan, set the person's daily, first build, monthly and lifetime dollar limits (blank means the plan's, shown as the placeholder; a daily limit the plan does not set shows "Off (plan)"), reset the free first build, suspend or restore, revoke every device, set a new password or username for a person who forgot theirs (each writes its own `admin_set_` event naming the account), and under More actions Reset memory (6.11; `admin_reset_memory`) and below it Reset everything (6.12; `admin_reset_everything`), each with the last reset's state: waiting for the extension, then applied. Every page shows the username, never the email. |
| `/admin/organizations` | Every organization: name, members, plan, tokens saved, memories, chats, cost. **Create an organization** (name, plan, first admin picked from existing accounts by username). Opening one shows its members with their roles, access and totals, and the organization's knowledge graph, and lets the operator change its settings, add a member or admin from existing accounts, change roles, remove members and delete it. |
| `/admin/interested` | **Interested** (section 16): three lists behind one switch, Developers (`developer_waitlist`), Coere Connect and Coere for Teams (`product_interest` by product). Each shows its count, the count by day, the newest entries and a CSV download; **Export all** is every list in one CSV with a product column. `/admin/waitlist` redirects to the Developers list. |
| `/admin/launch` | **Launch countdown** (section 16): one plain block each for `/install` and `/try-teams`, with the countdown line the page shows (drawn by the page's own component), the moment in the operator's own time zone, +1 day, +1 week and 20 days from now as small text buttons, a show countdown switch, Save and one line that says whether it is saved. A moment in the past saves only after a confirm. Under them, **Sign up** holds the invite only switch (3.1.5), the same as on Custom. |
| `/admin/database` | Every table's estimated rows, size, Row Level Security on or off and policy count, and the Storage bucket totals. `GET /api/admin/database` answers `{ tables, buckets }`, with buckets from `admin_storage_totals()`; the largest folders come from `GET /api/admin/database/folders`, read on open and on refresh only. |
| `/admin/security` | **Security console** (docs/security.md in the frontend repository): counts by kind over 7, 30 or 90 days (sign ins, failures, rate limit hits, scanner probes, suspicious and blocked requests, addresses blocked, refused tokens and more); the live blocks with Unblock and a form to block an address or range for a while or until lifted; the addresses of the last 30 days, most suspicious first, with Block a day; the newest 200 events with address, account, route and reason; lifts of a device or address from the sign up limits; sign ins and failures by day; the operator's own memory views; and any table with Row Level Security off. Blocks reach every server within about 30 seconds. Before migration `20261203000000_security_core` it shows the counts alone. |
| `/admin/spending` | **Spending**, titled with the month: AI spend this month against the same days of last month, today against yesterday, the batch share (what batch results cost and how many there were, as a share of every call) and storage's cost at $0.021 per GB month with the bytes held. The main chart is the cost by UTC day (week, month or year), either by model, the five largest models each a line and any past them added into one Other line, or all models together, read from `daily_totals` so a deleted account's spend still counts. For a range (today, this month, the last 30 days, all time): the cost per model and per kind of call (messages, batch results, token counts, Jev) as ranked lists (for all time the split by kind and the batch share cover the last 90 days, since that reader adds up the call log itself), each model's requests, input, output, cache write and cache read tokens and cost, with a total row, and the top spending accounts by cost, tokens or requests, each with its limits in force and the spend against each. The sums come from `admin_usage_by_model()`, `admin_top_accounts()`, `usage_model_daily` and `admin_usage_by_kind()`, never from reading every call into the server. Before migration `20261203300000_admin_readers` the split by kind and the batch share say they need it, and if that read fails they say so; either way the rest of the page still shows. `/admin/cost` redirects here. |
| `/admin/email` | **Email** (docs/launch.md in the frontend repository): how the site sends (Resend and its from address, the local sink, or not set up with what is missing); counts over 7, 30 or 90 days of emails, delivered, on the way, bounced, not sent and the delivered share; emails by day; each kind with its counts; every message with its address, kind, status, why and when, or only the bounced and failed ones; the sending domains and their status from Resend; and **Send a check email** to an address the operator types. Never a body or a code. Before migration `20261203100000_email_auth` it says so. |
| `/admin/limits` | **Limits**: first, the monthly ceiling every account has ($10 unless changed, $0 to $1,000), with how many accounts reached it this UTC month and how many are past 80% of it; then each plan's daily, first build, monthly and lifetime limits in dollars and cents (a blank daily limit means off, a blank lifetime limit none), one daily limit set on every plan at once (blank turns it off on every plan), how many accounts override each limit with their own, and **Clear all** for each after a confirm. An account's own value always wins over its plan's. |

The admin panel reads memory through the server's secret key. Each time an
operator opens a person's or an organization's graph, it writes an
`admin_viewed_memory` security event naming the account or organization.

## 10. The database

One migration, `supabase/migrations/20261103000000_coere.sql` in the
frontend repository, holds everything: the site analytics tables and
functions, then the account tables below. It is safe to run again. Every
table has Row Level Security on. Policies use `(select auth.uid())`.
`anon` gets nothing. The server's secret key bypasses Row Level Security
and is the only thing that writes.

| Table | Columns | Who reads |
|---|---|---|
| `plans` | `id text pk, name, monthly_limit_micros bigint, lifetime_limit_micros bigint (null means none), daily_limit_micros bigint (null means none, the default), first_build_limit_micros bigint default 10000000, storage_limit_bytes bigint, requests_per_minute int, created_at`. Seeds `free` ($5 a month, 25 MiB, 60) and `team` (500 MiB, 300), each with a $10 first build and no daily limit. Since `20261217200000_plans_ultra` (file 23) the plans are Free ($5), Premium ($10, 100 MiB, 120), Ultra ($100, Premium's other limits) and Team ($10 for each member's own account), every price $0; `plus` is gone, and anything on it moved to Free. | everyone signed in: `id`, `name`, `storage_limit_bytes`, `requests_per_minute` and `created_at`, never a spend limit |
| `profiles` | `id uuid pk references auth.users on delete cascade, email, username unique, display_name, plan_id references plans default 'free', monthly_limit_micros bigint (null means the plan's), lifetime_limit_micros bigint (null means the plan's), daily_limit_micros bigint (null means the plan's), first_build_limit_micros bigint (null means the plan's), first_build_at timestamptz (the first memory_built), first_build_mark_micros bigint default 0 (`user_totals.cost_micros` when the free build began, then when it finished), status ('active'\|'suspended'), memory_sync bool default true, include_sensitive bool default false, created_at, updated_at, last_seen_at`, and from migration 16 (section M) `memory_reset_at timestamptz` (the last Reset memory) and `memory_reset_applied_at timestamptz` (when the extension applied it, null while it waits), and from `20261214000000_full_reset` `full_reset_at timestamptz` (the last Reset everything) and `full_reset_applied_at timestamptz` (when the extension applied it, null while it waits), and `developer bool default false` (section V, written only by the server, from the admin panel). `email` is the account's own address, confirmed by a code, or for an account made before email codes the placeholder `<username>@users.coere.ai` (section 3.1); never shown to an organization. A trigger on `auth.users` insert makes the row. The username from the sign up data, and the count in `daily_totals.new_users`, wait for the email confirmation, which the server sets when it makes the account, so a user made around the site and never confirmed holds no username. | the owner, every column but the four limits, `first_build_at`, `first_build_mark_micros`, the two reset columns and `developer`; may update `display_name` only, everything else through the server |
| `devices` | `id uuid pk, user_id references profiles cascade, name, token_hash unique, token_hint, extension_id, extension_version, created_at, last_used_at, revoked_at, revoked_reason ('signed_out'\|'user'\|'admin'\|'account')` | the owner, every column but `token_hash` |
| `device_codes` | `code_hash pk, user_id cascade, challenge, extension_id, device_name, created_at, expires_at, used_at` | server only |
| `usage_events` | `id bigint identity pk, user_id references profiles on delete set null, device_id references devices on delete set null, kind ('message'\|'count_tokens'\|'batch_result'\|'jev'), model, input_tokens, output_tokens, cache_write_tokens, cache_read_tokens, cost_micros bigint, status smallint, duration_ms, request_id, created_at` | the owner |
| `usage_monthly` | `user_id cascade, month date, requests, input_tokens, output_tokens, cost_micros, updated_at, pk (user_id, month)` | the owner |
| `usage_daily` | `user_id cascade, day date (UTC), requests, input_tokens, output_tokens, cache_write_tokens, cache_read_tokens, cost_micros, updated_at, pk (user_id, day)`. Today's row is what a daily limit reads, when one is set. | server only |
| `usage_model_daily` | `day date, model text ('' when none), requests, input_tokens, output_tokens, cache_write_tokens, cache_read_tokens, cost_micros, updated_at, pk (day, model)`. No foreign key, so a deleted account's use stays. | server only |
| `ai_batches` | `id text pk, user_id cascade, device_id set null, request_count, reserved_micros bigint, created_at, metered_at` | server only |
| `spend_holds` | `id uuid pk, user_id cascade, amount_micros bigint, expected_micros bigint null, expires_at, created_at` | server only; `expected_micros` null on a hold the four argument `reserve_spend` made, read as its worst case |
| `memory_files` | `user_id pk cascade, object_path, index_path, bytes, index_bytes, digest, format_version, generator_version, memories, entities, links, chats, documents, sections, includes_quotes, includes_sensitive, device_id set null, uploaded_at` | the owner |
| `user_settings` | `user_id pk cascade, settings jsonb (object, at most 64 KiB), version bigint, updated_at, updated_by ('site'\|'extension')` | the owner |
| `app_events` | `id bigint identity pk, user_id set null, device_id set null, kind (section 6.7), count, created_at` | server only |
| `security_events` | `id bigint identity pk, user_id set null, org_id set null, kind (fk to security_event_kinds), ip_hash, country, created_at`, and from `20261203000000_security_core.sql` `ip inet` (set to null after 30 days), `route`, `reason` (each at most 200 characters) and `hits` (how many requests the row stands for). Kinds: `sign_in`, `sign_in_failed`, `code_sent`, `sign_up`, `password_set`, `username_set`, `sign_out`, `device_connected`, `device_revoked`, `token_rejected`, `rate_limited`, `usage_limited`, `connect_refused`, `memory_deleted`, `memory_backup_on`, `account_deleted`, `org_created`, `org_deleted`, `org_invite_sent`, `org_joined`, `org_left`, `org_member_removed`, `admin_sign_in`, `admin_sign_in_failed`, `admin_viewed_memory`, `admin_set_password`, `admin_set_username`, from migration 16 (section M) `admin_reset_memory` and (section V) `admin_set_developer`, from `20261214000000_full_reset` `admin_reset_everything`, from `20261213000000_thin_v4` (section T15a) `cloud_rate_limited`, `cloud_bulk_read`, `frame_session` and `rules_refused`, and from `20261203000000_security_core.sql` `scanner_probe`, `suspicious_request`, `blocked_request`, `ip_blocked`, `ip_unblocked`, `limit_lifted`, and from `20261203100000_email_auth.sql` `code_failed`, `sign_up_refused`, `password_reset`, `email_set`, `device_trusted`, `email_bounced`, `email_failed` | server only |
| `auth_codes` | From `20261203100000_email_auth.sql`. `id uuid pk` (made on the server), `purpose` ('sign_up'\|'sign_in'\|'reset'\|'add_email'), `email_key` (a keyed hash of the address), `user_id`, `code_hash` (HMAC-SHA256 of the id and the code), `tries` (at most 5), `created_at`, `expires_at` (at most an hour; the site uses 10 minutes), `used_at`. Rows go a day after they were made. Written and read only by `auth_code_start`, `auth_code_supersede` (ends older codes once a new one was sent), `auth_code_take` and `auth_code_use` | server only |
| `device_sign_ups` | From `20261203100000_email_auth.sql`. `device_key` pk (the keyed hash of the device id), `user_id` (set null when the account goes), `created_at`, `accounts` (its live accounts, from `20261216000000_device_accounts`; the row goes at 0 and on a device lift). Accounts per browser (section 3.1.1) | server only |
| `device_sign_up_accounts` | From `20261216000000_device_accounts.sql`. `user_id` pk (cascade from `auth.users`), `device_key` (cascade from `device_sign_ups`), `created_at`. Which account each browser made, so deleting it frees the place | server only |
| `trusted_devices` | From `20261203100000_email_auth.sql`. `user_id`, `device_key`, `trusted_at`, `last_seen_at`. Trusted while used in the last 30 days (section 3.1.2); a password reset clears the account's rows | server only |
| `email_log` | From `20261203100000_email_auth.sql`. `id`, `created_at`, `updated_at`, `kind`, `to_address`, `user_id` (set null when the account goes), `status` (moves forward only), `provider_id` (Resend's id), `error`. Never a body or a code. Rows go after 90 days | server only |
| `security_event_kinds`, `rate_limits`, `ip_blocks`, `security_lifts` | The kinds as rows, the shared limiter's windows (keyed hashes only), blocked addresses and ranges, and lifts from the sign up limits. From `20261203000000_security_core.sql`; docs/security.md in the frontend repository. | server only |
| `organizations` | `id uuid pk, name (1 to 80), slug unique, plan_id references plans default 'team', shared_sections text[] default '{work}', default_access jsonb default '{"read":"all","contribute":true}', created_at, updated_at`. Made only by the Coere operator in the admin panel. | its members |
| `org_members` | `org_id cascade, user_id references profiles cascade unique, role ('admin'\|'member'), access jsonb (null means the organization's default_access), share_memory bool default true, added_by ('operator'\|'invite'), joined_at, pk (org_id, user_id)`. A person is in at most one organization. | members of the same organization |
| `org_invites` | `id uuid pk, org_id cascade, user_id references profiles cascade (the invited account; it must exist), role ('admin'\|'member'), invited_by set null, created_at, expires_at (7 days), accepted_at, declined_at, revoked_at` | the organization's admins, and the invited person |
| `org_memory` | `org_id pk cascade, index_path, index_bytes, entities, facts, relations, sources, contributors, updated_at` | members |
| `user_totals` | Running totals for one account (section 15) | the owner |
| `org_totals` | Running totals for one organization (section 15) | members |
| `daily_totals` | Running totals for the whole product, one row per day (section 15) | server only |
| `developer_waitlist` | `id bigint identity pk, email unique (stored lowercase), source, ip_hash, created_at` | server only |
| `product_interest` | `id bigint identity pk, email (stored lowercase, checked as an address), product ('connect'\|'teams'), source, ip_hash, created_at, unique (email, product)` | server only |
| `site_settings` | `key text pk, value jsonb (an object, at most 8 KiB), updated_at`. Seeds `launch.connect` and `launch.teams`, each `{"at": "2026-11-23T17:00:00.000Z", "show": true}`; a rerun keeps a saved moment. The site also writes `spend.monthly_ceiling`, `admin.signed_out_at` and `signup.invite_only` (3.1.5) here. | server only |
| `call_replay` | `user_id fk cascade, device_id fk cascade, call_key (43 characters), body_sha256, state ('running'\|'done'), sealed bytea, created_at, expires_at; pk (device_id, call_key)`. A keyed message call's answer, sealed with AES-256-GCM under a key only the device holds (section 8.4). Rows run out after 24 hours, and a device keeps at most 256. Each keyed call deletes up to 64 expired rows of any device, so a device that never calls again loses its rows too. From `20261126000000_call_replay.sql`. | server only |

`ip_hash` is the first 16 hex characters of HMAC-SHA256(address,
`SECURITY_SALT`). The address itself is stored only in `security_events.ip`
and `ip_blocks`, and only for 30 days.

**Storage.** A private bucket `memory`, 50 MiB per object, types
`application/vnd.coere.memory+zip` and `application/json`. Each person's
files sit under a folder named by their user id. Policies on
`storage.objects` let a signed in person read and delete only objects whose
first folder is their own id. Nobody signed in may insert or update; uploads
come through signed upload URLs that the server makes.

**Functions** (`set search_path = ''`, executable by `service_role` only):

| Function | What it does |
|---|---|
| `device_auth(p_token_hash text)` | One row for a live token, with the columns of Appendix A, every limit and its spend among them (from `spend_state()`). Touches `last_used_at` and `last_seen_at` when older than 5 minutes. No row for an unknown or revoked token. |
| `spend_state(p_user uuid)` | Every spend limit of one account resolved (the person's own, else the plan's), each with the spend it is checked against, and whether the first build is done (section 8.10). |
| `reset_first_build(p_user uuid)` | The operator's reset: clears `first_build_at` and marks the spend so far, so the allowance counts from now and the monthly limit waits for the next finished build. False for no account. |
| `reset_account_memory(p_user uuid)` | The admin's Reset memory (6.11), with the profile locked, in one transaction: deletes the `memory_files` row and the account's `call_replay` rows, resets the free first build as `reset_first_build` does, stamps `memory_reset_at` with no applied time and sets the memory totals. Answers `ok`, `not_found`, or `too_soon` within a minute of the last reset. Spend, usage, holds and batches stay. From migration 16, section M; migration 17 section T15c widens it to thin v4 in the same transaction: the account's `memory_stores`, `cloud_call_replay`, `memory_page_calls`, `cloud_context_sends` and `cloud_context_receipts` rows go, an active run stops with `stop_class` `memory_reset` and its finish counted as seen, and its `account_leases` row ends with a new fence. Saved chats and past runs stay. |
| `memory_reset_applied(p_user uuid, p_at timestamptz)` | Records that the extension applied the reset stamped `p_at`, only when it is the account's newest to the millisecond. From migration 16, section M. |
| `reset_account_everything(p_user uuid)` | The admin's Reset everything (6.12), with the profile locked, in one transaction: what `reset_account_memory` does (without its stamp), then, for each thin v4 table that exists, deletes the account's `memory_stores`, `build_events`, `build_steps`, `build_runs`, `chat_chunks`, `chats`, `chat_projects`, `chat_tombstones` and `cloud_call_replay` rows, zeroes its `chat_libraries` row and moves its counter on, ends its `account_leases` row with a new fence, and stamps `full_reset_at` with no applied time. Answers `ok`, `not_found`, or `too_soon` within a minute of the last full reset. Spend, usage, holds, batches, devices, frame sessions and settings stay. From `20261214000000_full_reset`. |
| `full_reset_applied(p_user uuid, p_at timestamptz)` | Records that the extension applied the full reset stamped `p_at`, only when it is the account's newest to the millisecond. From `20261214000000_full_reset`. |
| `charge_unmetered_batch(p_user uuid, p_batch text)` | Marks a batch deleted before it was metered as metered, and records its reservation as its cost. |
| `reserve_spend(p_user uuid, p_amount bigint, p_ttl_seconds integer, p_batch boolean)` | Locks the profile, charges batches left unmetered for 30 days, and holds `p_amount` when it fits under every limit in force from `spend_state()` with every pending hold and batch reservation (section 8.10). Answers `hold_id`, or `refused` naming the limit: `lifetime`, `first_build`, `monthly` or `daily`, or `pending` for a message that fits but for other messages' holds. Kept unchanged for the site before 2026-11-24 and as the fallback. |
| `reserve_spend(p_user uuid, p_amount bigint, p_ttl_seconds integer, p_batch boolean, p_expected bigint, p_overrun bigint, p_max_live integer)` | The same lock and batch charge. A message holds `p_amount` (its worst case) and `p_expected` (never read above it), and is refused as its spent limit, then `pending`, then `concurrency` at `p_max_live` holds or past `p_overrun` (section 8.10). A batch keeps the four argument rules, but for `pending` when only message holds keep it out. Expired holds are charged as spend before they are deleted. While the account is in its first build it is also refused as `site_budget` once the site's first build spend today, with every first build batch not yet metered and the call's own cost, passes `budget.first_build_daily`; from `20261204000000_audit_fixes.sql` that sum also holds every first build hold in flight at its expected cost, counts a batch only in its first 24 hours and each account's batches at most its first build allowance, and is taken under one transaction lock. From `20261124000000_build_lane_holds.sql`, with the last two rules from `20261125000000_proxy_settle.sql`, granted to `service_role` only. |
| `settle_call(p_hold uuid, p_user uuid, p_device uuid, p_kind text, p_rows jsonb, p_status integer, p_duration_ms integer, p_request_id text)` | Writes a message's or a count's usage rows, one per model through `record_usage`, then deletes the call's hold (when `p_hold` is set and the account's), in one transaction, so a failed write keeps the hold (section 8.4). From `20261125000000_proxy_settle.sql`, granted to `service_role` only. |
| `store_batch(p_hold uuid, p_id text, p_user uuid, p_device uuid, p_request_count integer, p_reserved bigint)` | Stores a new batch as the caller's with its worst case as `reserved_micros`, and deletes the create's hold (when set and the account's) in the same transaction, so its cost is never held twice (section 8.4). False, with the hold kept, when the id is another account's. From `20261125000000_proxy_settle.sql`, granted to `service_role` only. |
| `call_replay_begin(p_user uuid, p_device uuid, p_key text, p_body text)` | Deletes the device's expired rows and up to 64 expired rows of any other device, then claims the key with a running row (`new`), or answers `running`, `done` with the sealed answer, or `mismatch` for another body or account. A running row older than 330 seconds belongs to a killed call and is claimed anew; a device's 257th row pushes out its oldest. From `20261126000000_call_replay.sql`. |
| `call_replay_done(p_user uuid, p_device uuid, p_key text, p_sealed bytea)` | Stores the sealed answer on the running row and keeps it 24 hours. False when no running row is there. |
| `call_replay_drop(p_user uuid, p_device uuid, p_key text)` | Deletes a running row, so a rerun calls again. A stored answer is never dropped. |
| `hit_sign_up_limit(p_hash text, p_max integer, p_window_seconds integer)` | Counts one sign up attempt for an address hash in a fixed window and answers true past `p_max` (section 3.1). From `20261125000000_proxy_settle.sql`. |
| `record_app_events_capped(p_user uuid, p_device uuid, p_events jsonb, p_day_count integer, p_day_saved bigint)` | Clamps each entry to what the account has left today across all its devices, `p_day_count` a kind and `p_day_saved` tokens saved in all, drops an entry with none left, then calls `record_app_events` (section 8.9). Calls of one account take turns. From `20261125000000_proxy_settle.sql`. |
| `record_usage(...)` | Inserts a `usage_events` row and adds it to `usage_monthly`, `usage_daily`, `user_totals`, the person's `org_totals`, today's `daily_totals` and today's `usage_model_daily` row for its model in one statement. |
| `meter_batch(p_user, p_device, p_batch, p_rows jsonb, p_status, p_duration_ms, p_request_id)` | Marks a batch metered and writes its usage rows, one per model through `record_usage`, in one transaction, so a failed write leaves the batch unmetered for the next read. False when it is not the caller's or was metered already. |
| `record_app_events(p_user uuid, p_device uuid, p_events jsonb)` | Inserts the `app_events` rows of one batch and adds their counts and tokens saved to the same three totals. The first `memory_built` sets `first_build_at`. |
| `set_memory_totals(p_user uuid)` | Recomputes the person's memory counts in `user_totals` from `memory_files`, and their organization's from its members, after a commit or a delete. |
| `create_organization(p_name text, p_slug text, p_admin uuid, p_plan text)` | The operator's call: makes the organization, its totals row and its first admin in one statement. Refuses an admin already in an organization. |
| `org_drop_member(p_org uuid, p_user uuid, p_action text)` | Demotes (`demote`) or removes (`remove`) a member with the organization row locked, refusing with `last_admin` when they are its only admin, so two admins acting at once cannot leave it with none. Answers `ok`, `last_admin` or `not_member`. |
| `accept_org_invite(p_user uuid, p_invite uuid)` | Checks the invite is live and for this account, adds the member with the invite's role, marks the invite accepted. |
| `admin_table_stats()` | Each table in `public` and `storage`: estimated rows, total bytes, Row Level Security on, policy count. |
| `admin_storage_usage()` | Bytes and object count per bucket, and per user in `memory`. It backs only `GET /api/admin/database/folders` (the memory bucket's largest folders, read on open and on refresh) and the fallback before migration `20261126300000_admin_people`. |
| `admin_usage_by_model(p_from date)` | Requests, the four token counts and cost per model from `usage_model_daily`, from a UTC day on (every day when null). |
| `admin_top_accounts(p_from date, p_limit integer)` | The top `p_limit` accounts by cost, by tokens and by requests together over the range (all time from `user_totals` when null), each with `spend_state()`. |
| `admin_usage_by_kind(p_from date)` | Requests, input and output tokens and cost per `usage_events` kind (message, batch_result, count_tokens, jev), from a UTC day on, read by the `created_at` index. The Spending page always passes a day: the range's first, or 90 days back for all time. |

Migration `20261210000000_growth` (file 14) adds the plan `premium`
("Premium", shown as Coere Premium: the old Plus limits with a $100 month, $10 since file 23) and
these tables, each with Row Level Security on, no policy and the server's
secret key alone reading and writing: `growth_invites`,
`growth_plan_grants` (one live grant per account), `growth_invite_redemptions`,
`growth_referral_codes`, `growth_referrals`, `growth_credit_ledger` (micro
dollars; the balance is the sum), `growth_installs`, `growth_signups` (one
row per account, made by a trigger on `profiles`, kept naming nobody when
the account goes, with `growth_on_sign_up`'s first answer in `outcome`),
`growth_events`, `growth_active_days`, `activity_measure_daily`,
`activity_measure_user_day` and `growth_upkeep_state`. Section 17 says what
each holds and Appendix A lists the functions.

## 11. Prices

The site meters with the table dated 2026-11-25, USD per million tokens.
Cache writes cost 1.25 times input. Batch results cost half. It is the
table of `packages/memory/src/ai/prices.ts` as v4 builds it. v2 and v3
keep Sonnet 5.5 cache reads at $0.20 (the 2026-10-22 table) for their
local cap, so it can only stop early; the site meters Anthropic's $0.10,
since what it meters counts against the person's real limits.

| Model | Input | Output | Cache read | Cache write |
|---|---|---|---|---|
| `claude-opus-5-5` | 4 | 20 | 0.2 | 5 |
| `claude-sonnet-5-5` | 2 | 10 | 0.1 | 2.5 |
| `claude-haiku-5-5` | 0.1 | 0.5 | 0.01 | 0.125 |
| `claude-haiku-5-5`, prompt over 100K | 0.5 | 2.5 | 0.05 | 0.625 |
| `jev-1.14.0`, `jev-1.13.0` | 0.042 | 0 | 0 | 0.0525 |

When `prices.ts` changes, change the site's copy in the same week.

## 12. Settings on the site's server

| Variable | What it is |
|---|---|
| `SUPABASE_URL` | The project address |
| `SUPABASE_PUBLISHABLE_KEY` | The publishable key, used by the server's session client |
| `SUPABASE_SECRET_KEY` | The secret key. Server only |
| `ANTHROPIC_API_KEY` | Coere's Claude key. Server only |
| `JEV_API_KEY` | Coere's Jev key. Server only. Optional |
| `COERE_EXTENSION_IDS` | The extension ids allowed to connect, comma separated |
| `SECURITY_SALT` | The key for `ip_hash`, the shared limiter's keys, the email code hashes, the signed device cookie and the sealed pending step |
| `RESEND_API_KEY` | Resend's API key. Required for sign up and the email codes. A full access key also lets the Email page show domain status |
| `EMAIL_FROM` | The sender, such as `Coere <no-reply@coere.ai>`, on a domain verified in Resend. Required with the key |
| `RESEND_WEBHOOK_SECRET` | Optional. The signing secret of the Resend webhook to `/api/email/resend`, for delivered, bounced and spam reports |
| `EMAIL_SINK_DIR` | Optional, local runs only. Where the email sink writes messages. Never read in production or on Vercel |
| `SECURITY_ALLOW_IPS` | Optional. Addresses or ranges, comma separated, that are never blocked |
| `USER`, `PASSWORD` | The admin guard |
| `GOOGLE_AUTH` | Optional. `1` shows Continue with Google and opens `/auth/callback` (section 3.1.6). Anything else hides it |

Supabase's own settings (the owner sets these in the Supabase dashboard,
listed in the frontend README and `docs/launch.md` 4.4): Allow new users to
sign up off (the server makes every account with the secret key, which the
switch does not stop, so nobody can make one straight through Supabase),
the Email provider on (it holds each account's email and runs the
password sign in), Confirm email on (the server confirms each account
itself, and on, a person cannot change their own address straight through
Supabase without a confirmation link, which nobody outside the project
team receives), Secure password change off, every other provider off (Google on once
`docs/launch.md` 15 is done, with Allow new users to sign up on and
`https://www.coere.ai/auth/callback` in the redirect URLs),
every security notification email off, the Site URL set to the site, and
no session time limit or inactivity timeout. No sender, SMTP or email
template is set up in Supabase: Coere sends its own codes through Resend. DNS publishes a null MX for `users.coere.ai`
(`users.coere.ai. MX 0 .`), so the placeholder domain accepts no mail even
behind a registrar's catch-all.

## 13. What coere.ai sees

The README's "What each version sends" carries the v4 paragraph. For thin
v4, the v4 that ships (coere-v2 docs/design/v4-thin.md 10):

- Each chat Coere saves goes to the person's coere.ai account right after
  it is saved, or when the browser is next online: its messages, title,
  AI, the chat's id on its site, its project's name and times. For
  ChatGPT, Claude and Gemini it is the site's own data for the chat, read
  at once and kept 7 days so a parser fix can read it again (30 days when
  it could not be read), then deleted. A chat waits in the browser's
  outbox until it uploads. Temporary chats and chats from AIs or projects
  left out are never saved.
- Memory is built from those chats on coere.ai, and a build goes on with
  the browser closed. The cleaned request goes from coere.ai to Anthropic.
  Anthropic's terms for API data apply. coere.ai's proxy keeps no request
  and no answer; it logs the account, device, model, token counts, cost,
  status, duration and Anthropic's request id.
- Chats and memory are stored for the account only, encrypted at rest, and
  kept until the person deletes a chat, the memory or the account. The
  same account sees its chats in every browser. A deleted chat leaves a
  tombstone, so Coere saves it again only by hand.
- With Add my context to chats on, the strip sends the last words of the
  draft, up to 200, to coere.ai, which picks the memories that fit and
  answers the text to add. coere.ai keeps no draft: a receipt holds the
  offered memories' ids and hashes for 10 minutes. Until the memory holds
  enough, the text is excerpts of the closest saved chats with each chat's
  title, AI and date, after removing API keys, card numbers and passwords.
  Suggest only shows them. Temporary chats, the current chat, AIs and chats
  left out of memory, sensitive chats unless Include sensitive memories in
  Add my context is on, and forgotten words never go.
- Search chats sends what the person types in its box to coere.ai.
  Transfer builds its text on coere.ai from the saved chats. Add memory on
  any website (6.10) sends the field's words to coere.ai to choose
  memories; coere.ai keeps no copy.
- Synced settings are stored with the account, the Browser Use list of
  sites it may not open and the AIs left out of memory among them.
- Usage statistics (feature counts with their AI, hour and tokens sent,
  6.7) are stored with the account while the person shares them. They are
  on at sign up, off from the start with Global Privacy Control, and the
  person turns them off and deletes them on `/account`.
- Each memory call carries a call key and a seal key, kept with the memory
  on coere.ai, that name no chat. The proxy keeps the answer to a call for
  24 hours, locked with the seal key, which it does not keep, so a call a
  stopped build cut off is not paid for twice.
- The rules for reading each AI site come from coere.ai as data signed
  with a key held in GitHub Actions; the extension refuses any it cannot
  check. They can turn a feature off on a site, never add a site or a
  script.
- Security records (sign ins, failures, refused and blocked requests) hold
  the network address for 30 days, then only a keyed hash of it. Not every
  request is recorded, only these events.
- Coere does not sell or share any of it, and does not train a model on it.
- When you install v4, Coere makes a random install id and sends coere.ai
  one message with that id, the extension's version and your browser's
  language. It carries no account, chat or address of a page. Coere puts
  the same id in the address it opens to make your account, and coere.ai
  links the install to the account you make or connect there. When you
  remove Coere, Chrome opens a coere.ai page with the id, which marks that
  install as removed and asks why, if you want to say. coere.ai keeps these
  to count installs, accounts made from them and removals. While you share
  usage statistics, Coere also sends how long saving a chat, an Extract all
  run and a memory build took, how many chats, characters, memories and
  failures they had, and for a context import the tokens of the chats
  behind the memories and of the block that went. It sends numbers only,
  never chat text, titles, memory text or what you search.
- When something in a Coere page, its worker or its offscreen document
  fails, v4 sends coere.ai the error or warning: its kind, a short message
  and stack with addresses, emails, long numbers and anything shaped like
  a key taken out, which Coere page it was, the browser and system
  family, the version and the account when you are signed in (8.14). Never
  from a chat site, and never chat text, memory text, titles, codes or
  keys. coere.ai keeps them 30 days to fix faults.
- When the person who runs Coere resets the memory at the person's request
  (6.11), coere.ai stops the build and deletes the memory and where its
  build stood, keeps the saved chats and settings, and Coere in the browser
  asks the person to start again and tells coere.ai it did with the
  reset's time and nothing else.
- When the person who runs Coere resets everything at the person's
  request (6.12), coere.ai also deletes the saved chats it holds, and Coere
  in the browser empties the chats waiting to upload, keeps the sign in and
  settings, opens onboarding, and tells coere.ai it did with the reset's
  time and nothing else.

Today's v4 build (`pnpm build:v4`, never published) keeps the chats and the
memory in the browser and backs up a copy of the memory (6.5); the
backup's three Include sensitive memories switches name what each controls:
the backup ("in the backup"), Add my context ("in Add my context") and an
export ("in this file").

## 14. Organizations

This is Coere for Teams on coere.ai: a company and its people reading from
one shared knowledge graph, as the business film shows it (the company at
the center, its clients, people, projects and decisions around it).

### 14.1 The parts

The owner set these rules on 2026-11-03. They replace every earlier word
about organizations, in this file and in any builder's brief.

- **Only the Coere operator makes an organization.** A person cannot make
  one from their dashboard. In the admin panel (section 9) the operator
  enters the name, picks the plan (`team` by default) and picks an existing
  account as its first admin. The operator can later change any of the
  organization's settings, add or remove admins, and delete it.
- **Two roles: admin and member.** The first person added is an admin.
  - A **member** adds to the shared memory (their shared sections go into
    the organization's graph) and reads the graph.
  - An **admin** does what a member does, and also controls the
    organization's settings (name, shared sections), invites coworkers,
    removes members, makes a member an admin or an admin a member, and
    decides what each member can access.
  - There is no owner role. An organization always keeps at least one
    admin: the last admin cannot leave or be made a member, except by the
    operator.
- **Access.** What a member may do is an `access` object:
  `{ "read": "all" | [section keys], "contribute": boolean }`. The
  organization's `default_access` is `{ "read": "all", "contribute": true }`,
  so a new member can do everything until an admin narrows it. A member's
  own `access` (null means the default) overrides it. `read` decides which
  sections of the shared graph they see; `contribute` decides whether their
  memory goes into it. Admins always read everything.
- **A person is in at most one organization.**
- **Invites go only to existing accounts.** An admin invites a coworker by
  the username of their Coere account, with a role. With no such account,
  the site says the coworker must first make a Coere account (and gives the
  sign up link to send them); nothing is stored and nothing is emailed. A
  coworker already in an organization cannot be invited. The invited person
  sees the invite on `/dashboard/organization` and accepts or declines it. Invites expire after 7 days, and admins can see and revoke
  pending ones.

### 14.2 The shared knowledge graph

There is one graph per organization, built on the server from what its
members share.

1. When a member's memory file is committed (section 8.6), their access
   lets them contribute and their own memory backup is still on, the
   server takes the part of their index that sits in the organization's
   shared sections, drops every sensitive memory (and every chat that
   reaches a shared section only through one, so its title stays out too)
   and every folder sensitive by its catalog kind, and writes it to
   `org/<org id>/members/<user id>.json` in the `memory` bucket. A folder
   is sensitive by its catalog kind when its catalog id stands for Health,
   Money or Beliefs (`health.allergies`) or it sits below such a folder,
   whatever section it was moved to, as the extension's cloud copy counts
   it (coere-v2 `format/cloud-copy.ts` `cloudLeftOut`); its facts, its
   documents and the chats only they came from stay out with it.
2. It then merges every member's part into `org/<org id>/index.json`.
   Entities with the same section, kind and name (compared without case or
   extra spaces) become one. Facts keep the member who brought them as
   `contributor`. Relations follow the merged entities. Importance is read
   in the extension's range, 0 to 5, whatever a file says, and when the
   graph or an answer must keep only some facts, each member keeps the
   same number of their own most important, so one member's part cannot
   push the others out.
3. It updates `org_memory` and the organization's totals.

A member can turn off `share_memory`; their part is then removed and the
graph is merged again. Leaving, being removed or turning their memory
backup off does the same, and every merge leaves out, and deletes, the
part of a member whose backup is off, so a commit that raced the switch
cannot put it back (from 2026-12-02, the security audit).

Every member reads the merged graph on `/dashboard/organization`. Members
read it through the server, which checks membership first. Storage
policies let nobody signed in read the `org/` folder directly.

### 14.3 The organization page

In the site's style. It holds:

- the organization's totals: tokens saved, memories, chats, AI cost this
  month, members
- the shared graph, drawn like the person's own graph with the organization
  at the center, and a searchable list of its memories with who brought
  each, limited to the sections the person may read
- members with role, joined date, tokens saved and memories shared
- for admins: invite a coworker, pending invites, each member's role and
  access (which sections they read, whether they contribute), remove a
  member, and the organization's settings (name, shared sections, default
  access)
- for everyone: share my memory, leave

With no organization, the page lists the person's pending invites with
Accept and Decline, and otherwise says their organization's admin adds
them, with a Book a demo link for a company that has no organization yet.

### 14.4 Deleting

Only the operator deletes an organization. It removes its `org/` folder,
its rows and its invites. Members keep their own accounts and memory.
Deleting an account first removes that person's part from their
organization's graph, then turns their backup off and revokes their
devices before their memory goes; the last admin of an organization cannot delete
their account until another admin is named.

### 14.5 Next steps, not in this build

The extension reading the organization graph into context and Cori, and a
v4 Teams edition that builds organization memory with the Teams prompts.

## 15. Running totals

The database keeps running totals, so the Statistics page and the
dashboards never add up the raw logs.

| Total | Grows when |
|---|---|
| `tokens_used` (input plus output, with cache tokens counted apart) | every metered model call |
| `cost_micros` | every metered call |
| `requests` | every metered call |
| `tokens_saved` | every `context_import` and `transfer` event, by its `tokensSaved` |
| `context_imports`, `transfers`, `extractions`, `cori_chats`, `action_runs` | the matching events |
| `memories`, `entities`, `links`, `chats` | set (not added) from the latest memory file at each commit or delete |
| `storage_bytes` | set from the latest memory file |

`user_totals` keeps them per account, `org_totals` per organization (the sum
of its members, and the merged graph's counts for memories, entities,
links and chats), and `daily_totals` per day for the whole product. All
three are written only by the functions in section 10, in the same
statement as the event that changes them. When an account is deleted, its
`user_totals` row goes with it; the day's totals and the organization's
past totals keep its numbers.

The raw logs (`usage_events`, `app_events`, `security_events`) stay too.
They are small: a row is a few numbers.

**What the admin pages read.** Every number on `/admin` and `/admin/users`
is added up in the database, so no page reads a row per account to add it
up itself. A few sums still walk a row per account inside the database
(the levels and the bucket size), and are timed at 100,000 accounts below.
Statistics reads `admin_levels()` (accounts, organizations, suspended
accounts, live devices, and the sums of `user_totals.memories` and
`chats`), `admin_storage_totals()` (each bucket's objects and bytes, one row
a bucket, never a row for each account's folder), `daily_totals` (one row a
day) and the
activity readers of migration `20261126100000_activity`
(`admin_activity_totals`, `_days`, `_peak`, `_breakdown`, and `admin_user_*`
for one person), which read only the rollups. Users reads
`admin_people(p_sort, p_window, p_query, p_limit, p_after_num, p_after_at,
p_after_id)` from migration `20261126300000_admin_people`: one page in order,
walked by the last row's sort value and id, and then reads the plan,
organization, devices, month and memory file for that page's ids alone. Both
are security invoker and executable by `service_role` only, like
`admin_usage_by_model`. Migration `20261126300000_admin_people` also makes
`admin_activity_peak` again with the same answer: each rollup is added up by
UTC hour first, so a year in a named zone moves about nine thousand hours
into the zone, not every row. A person with usage statistics off reads 0
for every feature count in `admin_people` and has no place in its chats and
tokens sorts, and their page reads none of their activity. Since migration
`20261201000000_share_usage_readers`, `admin_user_activity`,
`admin_user_days`, `admin_user_breakdown` and `admin_user_peak` apply the
same rule themselves: for such a person the feature counts read 0 or no
rows, and `admin_user_activity`'s chats and tokens sorts leave them out.
Spend and requests are always returned, as billing. `/admin/spending` prices
storage from `admin_storage_totals()`.

Measured on 2026-11-26 on a 4 CPU machine with 100,000 accounts, 6 million
`activity_daily_user` rows, 2 million `usage_daily` rows, a year of hourly
rollups and 120,000 stored objects (`scripts/db/perf-activity.mjs`), warm,
worst of three: every reader is under 300 ms. The slowest are the 30 day
sorts and searches of `admin_people` (95 to 281 ms), the peak times over
12 months in a named zone (100 to 140 ms, down from 266 to 459 ms), the
levels (45 ms) and the storage totals (37 ms). The routes, run as the real
handlers against that database through the screenshot tool's PostgREST
stand in, are under 500 ms: Statistics 69 to 115 ms, activity over 12
months in a named zone 125 to 139 ms, Users 58 to 248 ms (a search that
matches everyone, over 30 days, is the slowest), one person 23 to 26 ms.
PostgREST itself was not run, so its own overhead is not in these numbers.

### 15.1 Tokens saved and time saved

One formula, used on every admin page and in the extension:

- **Tokens saved**, per context import: the tokens of the saved chats the
  injected memories came from (the extension's Statistics "raw"), less the
  tokens of the block Coere sent, floored at 0. The extension works it out
  per import; the site adds it up. A transfer saves 0.
- **Original context tokens**, per UTC day and AI: the source tokens the
  extension measured (`activity_measure_daily.source_tokens`, 8.9) when
  its measures cover every import counted that day for that AI (runs at
  least the uses); else `tokens_saved + tokens_sent`, the larger of the
  source and the block per import, which every version sends, so all
  history counts. `growth_original_tokens()` in the database and
  `originalTokens()` in `src/lib/growth/savings.ts`.
- **Time saved**: the original context read again by hand, at 0.75 words a
  token and 238 words a minute, in seconds: `tokens * 45 / 238` (about
  0.19 s a token; 1,000,000 tokens is about 52.5 hours). 238 words a minute
  is the mean silent reading rate for English non fiction (Brysbaert,
  2019). Typing at 40 words a minute would claim six times as much, and
  nobody retypes whole chats. `growth_time_saved_seconds()` in the
  database and `timeSavedSeconds()` in `src/lib/growth/savings.ts`.

The Growth page prints it under the figures: "Tokens saved: the chats
behind each import, less what Coere sent. Time saved: the tokens of those
chats at 0.75 words a token, read at 238 words a minute."

## 16. The developer waitlist and the coming soon pages

The developer marketing pages stay as they are. The site's waitlist button,
which today emails the team, links to `/developers/waitlist` instead and
reads "Join the waitlist". `/developer/waitlist` and `/developers` redirect
to it.

The page is one screen in the site's style: a heading and a short line
for developers (memory for your app's users from day one), a single email
field with **Join the waitlist**, and a line that joining gives 1,000 free
credits at launch. A server action checks the address, stores it in
`developer_waitlist` (a repeat signup answers the same thanks), counts
against 5 tries a minute per address, and shows a thank you in place of the
form. The page is public and indexed; the form's endpoint is not.

**Coming soon and I'm interested.** `/install` (Coere Connect) and
`/try-teams` (Coere for Teams) share one plain near black page. `/install` says
"Coming soon on the Chrome Web Store" with the Chrome mark set in the
heading in front of Chrome, the size of the letters; `/try-teams` says
"Coere for Teams is coming soon". Under the heading, the countdown is one
large line of digits, such as 19:16:00:09, with a small word under each
part. It is drawn on the visitor's clock after the page loads, rolls each
changing digit (a plain change with reduced motion), and at the moment says
the product is here. Under it, **I'm
interested** opens an email field in place. A server action checks the
address, counts against 5 tries a minute per network address and per email,
and stores it in `product_interest` with the product (`connect` or
`teams`); a repeat answers the same thanks. Then the form turns into a thank
you line. Watch the demo stays as the other way on. Both pages are `noindex`
and left out of the sitemap.

**The launch moment.** Each page counts to its row in `site_settings`
(`launch.connect`, `launch.teams`), read on the server with the secret key
through a cache tagged `launch`, so no visitor waits on the database. Saving
in `/admin/launch` expires the tag and both pages, so a change shows at
once. Without Supabase or a saved row, both count to `LAUNCH_AT` in
`src/site/content/launch.ts`. With `show` off, the page says coming soon
without the timer.


## 17. Invites, referrals and Coere Premium

Migration `20261210000000_growth`. The site works before it runs: every
caller treats a missing function as "not yet" and carries on as before.

### 17.1 Coere Premium

The plan `premium`, named "Premium" and shown to people as Coere Premium:
100 MiB, 120 requests a minute, a $10 month (since `20261217200000_plans_ultra`,
file 23; $100 before) and a $10 first build. Ultra (`ultra`) has the same
limits with a $100 month. There is no billing:
Premium comes only as a free grant (`growth_plan_grants`), from an invite
or an admin, for good or until a date. The site wide monthly ceiling
(`spend.monthly_ceiling`, $10) still applies. A grant may raise one
account's ceiling (an invite allows $10.01 to $100):
`account_ceiling_micros(user)` is the site's ceiling, raised (never
lowered) by the live grant's, and never above $1,000, and
`spend_cap_refusal` reads it, so both the seven argument `reserve_spend`
and the `spend_holds` trigger hold the account to it. The grant's end is
read directly, so a raised ceiling ends on time before the upkeep lapses
the grant. Premium meets the prompt check as Free does (`REPORTED_PLANS`
leaves it out). An admin's plan change ends a live grant first
(`growth_end_grant(user, 'replaced')`); an ended grant never moves the plan
back.

### 17.2 Invites

An admin makes one on `/admin/custom`: a name (1 to 60 characters), an
optional note shown on the page (600) and company or role line (80), the
plan (Premium, or Ultra), how long it is free (for good, 1 to 36 months, or
until a date), an optional raised ceiling, how long the link works (1 to
365 days, 30 by default), how many may use it (1 to 100, 1 by default), an
admin note (600, admins only) and the page's language (en, es, fr, nl, ja).

1. **The page.** `/welcome/<code>` reads `growth_invite_status`. The
   English address goes to the invite's own language unless `?stay=1`; a
   prefixed address renders in its own language. A live invite is one
   screen with no scrolling at any size (the site footer stays off it):
   the eyebrow "Exclusive early user program", "Welcome {name}!", "Coere
   Premium is yours for free.", the price ($10 a month struck through,
   then $0, in US dollars written the way the language writes them, with
   the whole price said once for screen readers), and **Install from the
   Chrome Web Store**, beside the flower of letters (above it on a phone).
   The note, when there is one, is one small line under the button, cut
   at two lines; the code to type on another computer waits behind **Use
   a code instead**. A long name shrinks or takes two lines, never more.
   The opening plays once a session: the flower blooms alone in the
   middle, the name types out under it, the two glide to their columns,
   then the line, the price and the button fade in (on a phone, without
   the glide). With reduced motion, without script or WebGL, or on a
   second visit in the same session, the final screen shows at once. The
   button is hidden from the keyboard until it shows; the whole welcome
   is in the page for screen readers from the start. An unknown, expired,
   used or revoked invite says so, on one screen too. A script posts the
   open once (`POST /api/growth/open`), counted only by script and never
   for a known bot, so link previews do not count; a live invite goes into
   the growth cookie. Once `COERE_STORE_URL` is set, the button goes
   through `GET /api/growth/start?invite=<code>`, which counts the press,
   sets the cookie again and sends the person to the listing; until then
   it is a button that does nothing. The route answers the same whatever
   the code, and both routes hold 60 a minute from one address
   (`growth_open.ip`).
2. **Redeeming.** Right after the account is made, before the browser is
   signed in, `growth_on_sign_up` runs in one transaction (tried twice; a
   second failure is logged with its code and the account stands, and the
   admin can **Give to an account**). Supabase Auth makes the user outside
   any transaction the site holds, so this is the closest to "with the
   account" there is. `growth_redeem_invite` counts the use with
   `update ... where uses < max_uses`, so two sign ups at once on a one use
   invite let one through, gives the plan at $0 (`previous_plan_id` kept,
   `ends_at` from the months or the day after the date at UTC midnight, the
   ceiling from the invite), and writes the redemption. An account that
   already has a live grant answers `has_grant` and the use is given back.
   Invites are for new accounts; an existing one gets one from an admin.
3. **The list.** One line per invite, newest first, ended ones last: a
   dot, the name and **Copy link**. A red dot is not opened yet, a green
   dot is opened, green with "Joined" means an account holds it (it signed
   up with it or an admin gave it), and grey with "Expired" or "Revoked"
   means the link ended with nobody in. Joined wins over an ended link.
   Clicking a line shows its opens (count, first, last), who holds it and
   when, the plan, the language, the link's state and when it was made. A
   "..." menu holds Edit notes, Give to an account and Revoke. Revoking
   ends the link; a plan it gave stays.

### 17.3 Referrals

Every account has a referral code, made the first time `/account` is
opened. **Refer a friend** (`#refer`) shows the link with **Copy link**
(counted, at most 30 an hour), Invited (opens of the link), Joined,
Qualified, the credit earned (rewards credited, less those voided, with
restores added back: `earnedMicros`) and the balance (the whole ledger:
`creditMicros`), "Up to 20 rewards a month", and that credit applies to
paid plans when billing starts.

1. **The link.** `/r/<code>` counts the open for the referrer, keeps the
   code in the growth cookie and goes home (or `/install` with
   `?to=install`). A bad code, a bot or an address past `growth_open.ip`
   goes home with nothing written.
2. **Sign up.** `growth_on_sign_up` writes one `growth_referrals` row for
   the new account, `pending`, or `blocked` with the first reason that
   holds: `self_account` (the referrer is the account), `same_device` (a
   device the referrer trusts or made an account on), `same_install` (the
   install is linked to the referrer), `same_network` (the sign up's
   address is in the same IPv4 /24 or IPv6 /48 as one of the referrer's
   security events of the last 30 days; a malformed address is skipped),
   `referrer_inactive` (the referrer is suspended). No new network data is
   stored per account; a referrer who has not signed in on the web in 30
   days is not covered by the network rule. An invite and a referral can
   both apply; the invite's plan wins and the sign up's source is
   `invite`. The referred person gets nothing extra.
   `growth_on_sign_up` is safe to run twice for one account: it keeps its
   first answer in `growth_signups.outcome`, and a second call (the site's
   retry after a first call that committed) gets that answer back and
   writes nothing, so the source and the single `signup_made` stay.
3. **Qualifying.** `growth_try_qualify` runs when the first build finishes
   and when a device is connected (triggers on `profiles.first_build_at`
   and `devices`, which never fail the write that fired them), and from the
   upkeep. All three must hold: the email is set and not on
   `users.coere.ai`, the account has a `devices` row, and its first build
   finished, the later of the two within 30 days of sign up (else
   `expired`). Then the referrer gets `+5,000,000` micro dollars
   (`referral_reward`) and the referral is `rewarded`, unless the referrer
   already has 20 rewards this UTC month: then it is `qualified` with no
   credit (`referral_capped`). A deleted referrer: `qualified`, no credit.
4. **Review.** Admins see every referral on `/admin/growth`, **Void** one
   (a paid one gets `-5,000,000`, `referral_void`) and **Restore** it
   (`+5,000,000`, `referral_restore`, not counted against the 20), or let a
   blocked one through as pending, paid at once when it qualifies.

The ledger (`growth_credit_ledger`) is written only by these functions.
Nothing spends it yet; `admin_adjust` is kept for later and has no page.

### 17.4 Installs and removals

The v4 extension's install ping (8.13) makes a `growth_installs` row:
`first_seen` `install` or `update` (or `hello`, `sign_up` and `goodbye`
when the site first heard of the id from the sign up page's `coere.hello`
answer, at sign up or on the goodbye page), the version, the language and
when. A `hello` row becomes `install` or `update` when the extension's own
ping lands. The goodbye page records any id it is given, so ids it was
the first to hear of are kept but left out of every install and removal
count and rate.
Signing up or connecting links it to the account, once. When the extension
is removed, Chrome opens `/goodbye?i=<install id>`, which marks the install
removed (`growth_install_uninstalled`, idempotent; 20 an hour from one
address, `goodbye.ip`) and offers one of six reasons (did not use it
enough, did not work on my AI, privacy, slowed my browser, use something
else, something else) and a note of at most 300 characters, taken within 7
days of the removal and changeable within an hour of the first answer. The
form answers the same whether or not the id was known. Uninstalls
undercount: Chrome does not always open the page.

### 17.5 Growth events, active days and timings

`growth_events` records every open, redeem, failure and growth step:
`invite_opened`, `invite_started`, `invite_redeemed`, `invite_failed`,
`referral_opened`, `referral_copied`, `referral_signup`, `referral_blocked`,
`referral_unknown`, `referral_qualified`, `referral_rewarded`,
`referral_capped`, `referral_expired`, `referral_voided`,
`referral_restored`, `install`, `install_update`, `install_hello`, `uninstall`,
`uninstall_reason`, `signup_gate_shown`, `signup_started`, `signup_made`,
`grant_lapsed` and `grant_ended`, with the account, invite, referral,
install and a short reason code where one applies.

**Active** means at least one counted app event that UTC day: a row in
`activity_daily_user` with uses, which exists only for people who share
usage statistics. A trigger keeps `growth_active_days` (one row per account
per day). DAU, WAU (active in the 7 days to the day) and MAU (in the 30
days to the day) are read from those rows when a page asks
(`growth_active_levels`, one pass over the range's days), so nothing can
count a person twice: not two batches at once, not a late day. Delete my
usage statistics deletes the person's active days, and they leave the
figures at once, past days included; so does a deleted account, and an
active day older than 25 months (the upkeep). The admin pages name this
apart from **Seen** (`active_counts`, Coere reached coere.ai, everyone).

Timings and sizes (6.7, 8.9) go to `activity_measure_daily` by UTC day,
kind and AI, with no row per person. The p50 and p90 are interpolated
inside a histogram bucket (`growth_hist_quantile`, and `quantileMs` in
`src/lib/growth/savings.ts`), so they are close, not exact. Times are wall
clock: a paused build counts its pause.

### 17.6 The Growth and Retention figures

Every reader aggregates in the database over UTC days `[from, to]` (all
time starts at the first account's day; at most 1,100 days). Days are UTC,
weeks start on Monday, months are calendar months. Shares are fractions,
or none when there is nothing to divide by.

- **Users total** at a day: confirmed sign ups up to it (`daily_totals`)
  less `account_deleted` events up to it. **New users** per day, week or
  month. **Growth week over week**: new users in the last 7 days against
  the 7 before; the user base against a week before. **Month over month**:
  the last full month against the one before, and this month against the
  same days of last month. **Compound monthly growth**: (users at the end
  of the last full month / users at the end of the first full month) ^
  (1 / months between) less 1, with two full months at least.
- **Sign ups by source** (invite, referral, organic) and by utm source.
- **Funnel**: site visitors (consent given, no bots), installs reported,
  sign ups started, accounts made, then of those: a device within 30 days,
  a first build within 30 days, an active day in account days 7 to 13. The
  first two count other things than people with accounts.
- **Activation**: of accounts at least 7 days old, a first build within 7
  days. **Invites**: created, opened, redeemed, with open and redeem
  rates. **Referrals**: links shared (referrers who copied), link opens,
  sign ups, blocked, qualified, rewards, credit paid net of voids, and the
  viral coefficient (referral sign ups / users at the range's start).
- **DAU, WAU, MAU** and DAU/MAU at the range's end and over time; **Seen**
  day, week and month beside them.
- **Usage** (chats saved, memories built, context imports, transfers), **AI
  tokens** (input, output and cache), **tokens saved** and **time saved**
  (15.1), **cost per seen account** for the last full month, the average
  first build cost (approximate: a reset moves it).
- **Timings**: a chat save's average, p50 and p90; Extract all and a build
  per chat; failures, characters per save, memories per build and per
  import, and an import's compression (injected / source). First builds
  are counted; their times cannot be told apart inside a mixed hour.
- **By AI site**: chats saved, memory sent, tokens saved, chat save p50 and
  Extract all per chat p50.
- **Retention** counts live accounts that share usage statistics. Weekly
  cohorts by the Monday of sign up, active in week N. **D1, D7, D30**: an
  active day on account day N exactly, of accounts whose day N has passed;
  **D1+, D7+, D30+**: on day N or after. **Install retention**: of installs
  at least N days old, not removed by day N; installs that made an account.
  **Uninstall rate**: removals against installs alive at the start, by week
  and for the range, with the reasons and newest notes. Ids first heard of
  on the goodbye page are left out of all of these (17.4).
- **Joins against leaves** per week: joins; deleted; uninstalled (the
  account's last live install was removed); went inactive (an active day
  and none in the next 30 days); resurrected (an active day more than 30
  days after the one before); net accounts (joins less deleted) and net
  active (joins and resurrected less went inactive). **Quick ratio**:
  (joins + resurrected) / (went inactive + deleted).
- **Usage per retained user** per week: feature uses of accounts made at
  least 28 days before the week and active in it, each. **Median time to
  first memory** and the share with one. **Memory backup on** and with a
  file. **Average lifetime**: sign up to the last active day of accounts
  gone inactive, and the mean age of live accounts.

### 17.7 Upkeep

`growth_upkeep()` runs at most once an hour (the proxy's hourly turn, and
pg_cron at minute 23 when it is installed): grants whose end passed lapse
and put the plan back when it is still the grant's; pending referrals of
accounts over 30 days old expire; growth events go after 25 months,
removal notes after 12, active days after 25 months, the measure day
counters after 3 days, and an install's record 25 months after it was
removed.

## Appendix A. Exact database signatures

The site's code and the migration must agree on these names and types.

```sql
-- Running totals. user_totals and org_totals share these counter columns;
-- daily_totals has them too, keyed by day, plus new_users and new_orgs.
--   requests bigint, input_tokens bigint, output_tokens bigint,
--   cache_read_tokens bigint, cache_write_tokens bigint, cost_micros bigint,
--   tokens_saved bigint, context_imports bigint, transfers bigint,
--   extractions bigint, cori_chats bigint, action_runs bigint,
--   memories integer, entities integer, links integer, chats integer,
--   storage_bytes bigint, updated_at timestamptz
-- user_totals: user_id uuid pk references profiles on delete cascade
-- org_totals:  org_id uuid pk references organizations on delete cascade, members integer
-- daily_totals: day date pk, new_users integer, new_orgs integer
-- Every counter defaults to 0 and is not null.

-- Every limit is already resolved: the person's own value when set, else
-- the plan's. lifetime_limit_micros null means no lifetime limit, and
-- daily_limit_micros null no daily limit (every seeded plan).
-- lifetime_cost_micros is user_totals.cost_micros. While first_build_done
-- is false, the first build allowance applies against
-- first_build_cost_micros (the spend since the free build began), and
-- month_cost_micros and day_cost_micros are 0. After, first_build_cost_micros
-- is 0, and the month's and the day's spend count only spend after the
-- first build finished.
spend_state(p_user uuid) returns table (
  monthly_limit_micros bigint, month_cost_micros bigint,
  lifetime_limit_micros bigint, lifetime_cost_micros bigint,
  daily_limit_micros bigint, day_cost_micros bigint,
  first_build_done boolean, first_build_limit_micros bigint, first_build_cost_micros bigint)

-- The limit and spend columns are spend_state()'s.
device_auth(p_token_hash text) returns table (
  device_id uuid, user_id uuid, status text, plan_id text,
  monthly_limit_micros bigint, lifetime_limit_micros bigint,
  storage_limit_bytes bigint, requests_per_minute integer,
  month_cost_micros bigint, lifetime_cost_micros bigint,
  memory_sync boolean, include_sensitive boolean, org_id uuid,
  daily_limit_micros bigint, day_cost_micros bigint, first_build_done boolean,
  first_build_limit_micros bigint, first_build_cost_micros bigint)

-- plans: daily_limit_micros bigint (null means none, the default),
--        first_build_limit_micros bigint not null default 10000000
-- profiles: daily_limit_micros bigint, first_build_limit_micros bigint (null
--   means the plan's), first_build_at timestamptz,
--   first_build_mark_micros bigint not null default 0
-- usage_daily: user_id uuid references profiles on delete cascade, day date,
--   requests, input_tokens, output_tokens, cache_write_tokens,
--   cache_read_tokens, cost_micros bigint, updated_at, pk (user_id, day)
-- usage_model_daily: day date, model text, the same counters, pk (day, model)
reset_first_build(p_user uuid) returns boolean

-- Migration 16, section M (6.11). profiles: memory_reset_at timestamptz,
--   memory_reset_applied_at timestamptz.
-- 'ok', 'not_found' or 'too_soon'
reset_account_memory(p_user uuid) returns text
memory_reset_applied(p_user uuid, p_at timestamptz) returns boolean

-- 20261214000000_full_reset (6.12). profiles: full_reset_at timestamptz,
--   full_reset_applied_at timestamptz.
-- 'ok', 'not_found' or 'too_soon'
reset_account_everything(p_user uuid) returns text
full_reset_applied(p_user uuid, p_at timestamptz) returns boolean

record_usage(p_user uuid, p_device uuid, p_kind text, p_model text,
  p_input bigint, p_output bigint, p_cache_write bigint, p_cache_read bigint,
  p_cost_micros bigint, p_status integer, p_duration_ms integer, p_request_id text) returns void

-- refused: 'lifetime', 'first_build', 'monthly', 'daily', or 'pending'
reserve_spend(p_user uuid, p_amount bigint, p_ttl_seconds integer, p_batch boolean)
  returns table (hold_id uuid, refused text)

-- 20261124000000_build_lane_holds.sql. refused: the five above or 'concurrency'.
-- spend_holds gains expected_micros bigint (null reads as amount_micros).
reserve_spend(p_user uuid, p_amount bigint, p_ttl_seconds integer, p_batch boolean,
  p_expected bigint, p_overrun bigint, p_max_live integer)
  returns table (hold_id uuid, refused text)

-- 20261125000000_proxy_settle.sql: the seven argument reserve_spend may also
-- refuse 'site_budget', and answers 'pending' for a batch kept out by message holds alone.
-- first_build_daily: day date pk, cost_micros bigint, updated_at timestamptz
-- sign_up_attempts: ip_hash text pk, window_start timestamptz, attempts integer
-- spend_holds gains charge_micros bigint: what it is charged when it runs out unreleased (null reads as amount_micros)
-- site_settings key budget.first_build_daily: {"micros": 1000000000}

-- 20261203200000_spend_cap.sql: the seven argument reserve_spend may also
-- refuse 'ceiling'; site_settings key spend.monthly_ceiling: {"micros": 10000000}.
-- A trigger on spend_holds (coere_spend_cap_guard) raises 'spend_cap: <reason>'
-- for a hold that spend_cap_refusal() refuses.
spend_ceiling_micros() returns bigint
-- null when a hold of p_amount fits, else 'ceiling', 'monthly' or 'pending'
spend_cap_refusal(p_user uuid, p_amount bigint) returns text

-- p_rows as meter_batch takes them. Deletes p_hold only when it is p_user's.
settle_call(p_hold uuid, p_user uuid, p_device uuid, p_kind text, p_rows jsonb,
  p_status integer, p_duration_ms integer, p_request_id text) returns boolean

-- Deletes p_hold only once p_id is stored as p_user's.
store_batch(p_hold uuid, p_id text, p_user uuid, p_device uuid,
  p_request_count integer, p_reserved bigint) returns boolean

hit_sign_up_limit(p_hash text, p_max integer, p_window_seconds integer) returns boolean

record_app_events_capped(p_user uuid, p_device uuid, p_events jsonb,
  p_day_count integer, p_day_saved bigint) returns void

-- p_rows: [{"model", "input", "output", "cacheWrite", "cacheRead", "costMicros"}], one per model
meter_batch(p_user uuid, p_device uuid, p_batch text, p_rows jsonb,
  p_status integer, p_duration_ms integer, p_request_id text) returns boolean

-- p_events: [{"kind": "...", "count": 1, "tokensSaved": 0}], already validated by the route
record_app_events(p_user uuid, p_device uuid, p_events jsonb) returns void

-- Sets the memory columns of user_totals from memory_files, and when the
-- person is in an organization, its org_totals memory columns from org_memory.
set_memory_totals(p_user uuid) returns void
set_org_memory_totals(p_org uuid) returns void

create_organization(p_name text, p_slug text, p_admin uuid, p_plan text) returns uuid
accept_org_invite(p_user uuid, p_invite uuid) returns uuid

admin_table_stats() returns table (schema_name text, table_name text,
  row_estimate bigint, total_bytes bigint, rls_enabled boolean, policy_count integer)
admin_storage_usage() returns table (bucket_id text, folder text, objects bigint, bytes bigint)
admin_usage_by_model(p_from date) returns table (model text, requests bigint,
  input_tokens bigint, output_tokens bigint, cache_write_tokens bigint,
  cache_read_tokens bigint, cost_micros bigint)
admin_top_accounts(p_from date, p_limit integer) returns table (user_id uuid,
  email text, requests bigint, input_tokens bigint, output_tokens bigint,
  cache_write_tokens bigint, cache_read_tokens bigint, cost_micros bigint,
  monthly_limit_micros bigint, month_cost_micros bigint,
  lifetime_limit_micros bigint, lifetime_cost_micros bigint,
  daily_limit_micros bigint, day_cost_micros bigint,
  first_build_done boolean, first_build_limit_micros bigint, first_build_cost_micros bigint)

-- 20261203000000_security_core.sql (docs/security.md in the frontend repository).
-- rate_limits: bucket text, key text (hex), window_start timestamptz, hits integer; pk (bucket, key)
-- security_event_kinds: kind text pk, suspicious boolean
-- ip_blocks: id bigint identity pk, target cidr, source ('manual'|'auto'), reason, created_at, expires_at, lifted_at
-- security_lifts: id bigint identity pk, kind ('ip'|'device'), key_hash, label, reason, created_at, expires_at, revoked_at
rate_limit_hit(p_bucket text, p_key text, p_max integer, p_window_seconds integer,
  p_cost integer default 1) returns jsonb  -- {allowed, hits, retry_after}
rate_limit_clear(p_key text) returns integer
security_note(p_kind text, p_ip text, p_ip_hash text, p_user uuid, p_org uuid,
  p_route text, p_reason text, p_country text, p_weight integer, p_auto boolean) returns jsonb  -- {blocked}
ip_is_blocked(p_ip inet) returns boolean
active_ip_blocks() returns table (target text, expires_at timestamptz)
security_block(p_target text, p_reason text, p_minutes integer) returns bigint
security_unblock(p_id bigint) returns boolean
security_lift(p_kind text, p_key_hash text, p_label text, p_reason text, p_hours integer,
  p_ip text default null) returns bigint
security_lifted(p_kind text, p_key_hash text) returns boolean
security_end_lift(p_id bigint) returns boolean
security_forget_old_ips(p_limit integer) returns integer
security_auto_rule(p_kind text) returns table (max_hits integer, window_seconds integer)
admin_security_ips(p_since timestamptz, p_limit integer) returns table (ip text, hits bigint,
  suspicious bigint, kinds jsonb, accounts integer, last_at timestamptz, country text, blocked boolean)
-- Migration 20261210000000_growth (section 17). Every one is set
-- search_path = '', revoked from public, anon and authenticated, and granted
-- to service_role only; the trigger functions to nobody.
account_ceiling_micros(p_user uuid) returns bigint
account_ceilings(p_users uuid[]) returns table (user_id uuid, ceiling_micros bigint)
spend_cap_refusal(p_user uuid, p_amount bigint) returns text  -- reads account_ceiling_micros
growth_install_ping(p_install uuid, p_version text, p_lang text, p_reason text) returns boolean  -- reason install | update | hello
growth_install_state(p_install uuid) returns text  -- known | uninstalled | unknown
growth_install_link(p_install uuid, p_user uuid) returns boolean
growth_install_uninstalled(p_install uuid) returns text  -- recorded | already | added
growth_install_reason(p_install uuid, p_reason text, p_note text) returns boolean
growth_invite_open(p_code text, p_started boolean) returns text  -- live | expired | revoked | used_up | unknown
growth_invite_status(p_code text) returns table (id bigint, name text, note text, company text, plan_id text,
  grant_months integer, grant_until date, lang text, expires_at timestamptz, status text)
growth_redeem_invite(p_invite bigint, p_user uuid, p_via text) returns text
growth_end_grant(p_user uuid, p_reason text) returns boolean
growth_lapse_grants(p_limit integer) returns integer
growth_referral_code(p_user uuid, p_candidate text) returns text
growth_code_kind(p_code text) returns text  -- invite_live | invite_ended | referral | unknown
growth_referral_open(p_code text) returns boolean
growth_note_referral_copy(p_user uuid) returns void
growth_on_sign_up(p_user uuid, p_install uuid, p_invite text, p_referral text, p_device_key text,
  p_ip text, p_utm jsonb) returns jsonb  -- {source, invite, referral}; a second call answers the first's
growth_try_qualify(p_user uuid) returns text
growth_admin_void_referral(p_id bigint, p_note text) returns text
growth_admin_restore_referral(p_id bigint) returns text
growth_admin_give_invite(p_invite bigint, p_user uuid) returns text
record_app_measures(p_user uuid, p_measures jsonb, p_day_runs integer) returns integer
growth_time_saved_seconds(p_tokens numeric) returns numeric
growth_original_tokens(p_uses bigint, p_saved bigint, p_sent bigint, p_runs bigint, p_source bigint) returns bigint
growth_original_by_day(p_from date, p_to date) returns table (day date, tokens bigint)
growth_active_levels(p_from date, p_to date) returns table (day date, dau bigint, wau bigint, mau bigint)
growth_hist_quantile(p_hist bigint[], p_q numeric) returns numeric
admin_growth_summary(p_from date, p_to date) returns jsonb
admin_growth_series(p_from date, p_to date, p_grain text) returns table (bucket date, new_users bigint,
  deleted bigint, users_total bigint, signups_invite bigint, signups_referral bigint, signups_organic bigint,
  installs bigint, uninstalls bigint, dau bigint, wau bigint, mau bigint, seen bigint, chats_saved bigint,
  memories_built bigint, context_imports bigint, transfers bigint, ai_tokens bigint, ai_cost_micros bigint,
  tokens_saved bigint, original_tokens bigint, time_saved_seconds bigint, credit_micros bigint)
admin_growth_sources(p_from date, p_to date) returns table (source text, utm_source text, signups bigint)
admin_growth_funnel(p_from date, p_to date) returns table (step integer, name text, value bigint)
admin_growth_timings(p_from date, p_to date) returns table (kind text, ai text, runs bigint, units bigint,
  ms bigint, avg_ms numeric, p50_ms numeric, p90_ms numeric, hist bigint[], chats bigint, chars bigint,
  failures bigint, memories bigint, first_builds bigint, source_tokens bigint, injected_tokens bigint,
  tokens_moved bigint)
admin_growth_referrals(p_status text, p_before bigint, p_limit integer) returns table (id bigint,
  created_at timestamptz, status text, block_reason text, referrer_id uuid, referrer_username text,
  referred_id uuid, referred_username text, qualified_at timestamptz, rewarded_at timestamptz,
  voided_at timestamptz, void_note text)
admin_growth_invites() returns table (id bigint, code text, name text, company text, lang text, plan_id text,
  grant_months integer, grant_until date, ceiling_micros bigint, expires_at timestamptz, max_uses integer,
  uses integer, opens integer, first_opened_at timestamptz, last_opened_at timestamptz, admin_note text,
  note text, created_at timestamptz, revoked_at timestamptz, status text, redemptions jsonb)
admin_retention_summary(p_from date, p_to date) returns jsonb
admin_retention_cohorts(p_from date, p_to date, p_weeks integer) returns table (cohort date, size bigint,
  week_n integer, active bigint)
admin_retention_weekly(p_from date, p_to date) returns table (week date, joins bigint, deleted bigint,
  uninstalled bigint, went_inactive bigint, resurrected bigint, net_accounts bigint, net_active bigint,
  retained_users bigint, uses_per_retained numeric, installs bigint, uninstalls bigint, installs_alive bigint)
admin_retention_reasons(p_from date, p_to date) returns table (reason text, uninstalls bigint, with_note bigint)
admin_retention_notes(p_limit integer) returns table (at timestamptz, reason text, note text)
growth_account_view(p_user uuid) returns jsonb  -- {code, invited, joined, qualified, earnedMicros, creditMicros,
  -- rewardsThisMonth, planId, planName, grant: {planId, endsAt, forever, source} | null}
growth_upkeep() returns jsonb
growth_upkeep_run() returns jsonb
```

`extractions` grows with `extract_chat` and `extract_all` events,
`cori_chats` with `cori_chat`, and `action_runs` with `action_run`,
`rewrite` and `voice`. A person's usage also adds to their organization's
totals while they are a member. Every function above is `set search_path =
''`, revoked from `public`, `anon` and `authenticated`, and granted to
`service_role` only.

Shared site files that already exist: `src/lib/supabase.ts` (`supabase()`,
the secret key client), `src/lib/supabase/server.ts` (`sessionClient()`,
`accountsConfigured()`, `sessionCookieOptions`), `src/lib/auth/user.ts`
(`getUser()`, `requireUser(next)`, `safeNext()`), `src/lib/security/events.ts`
(`logSecurityEvent(kind, {userId, orgId, headers})`, `ipHash(headers)`) and
`src/lib/memory/index-types.ts` (the index types and Storage paths).
