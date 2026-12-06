# src/lib/auth

Sign in, sign up and password reset for accounts, the admin sign in, devices and the email codes behind them.

| Name | What it does |
|---|---|
| `admin-gate.ts` | What the proxy does with an admin path. |
| `admin-sign-out.ts` | Makes admin sign out end every copy of the admin cookie. |
| `attempts.ts` | A small in memory attempt counter. |
| `challenge.ts` | Sends and checks email codes. |
| `claims-user.ts` | The account from a checked session token. |
| `code-words.ts` | Words and answer shapes for the email steps. |
| `code.ts` | Makes and checks 6 digit email codes. |
| `create-account.ts` | Makes the account once the email code is right. |
| `credentials.ts` | The admin username and password check. |
| `current-password.ts` | Asks for the current password before sign in details change. |
| `device-id.ts` | The device cookie's signed id. |
| `device.ts` | This browser as a device: up to 3 accounts per browser and trusted devices. |
| `google-steps.ts` | What a Google sign in signs in to, under the sign up rule. |
| `google.ts` | Continue with Google: the switch, the sign up pass for the Before User Created hook, the trip to Google and the callback. |
| `guard.ts` | Limits on every sign in path. |
| `hint-cookie.ts` | The signed in hint the navbar reads. |
| `identity.ts` | Rules for usernames, passwords and emails. |
| `lookup.ts` | Finds the account for a username or email. |
| `next-path.ts` | Where to send a person after sign in. |
| `password-check.ts` | Password checks and the final sign in shared by the email steps. |
| `password-refusal.ts` | Reads why a password sign in was refused. |
| `pending.ts` | The step waiting on an email code, in a sealed cookie. |
| `recent-sign-in.ts` | Whether this session signed in a moment ago. |
| `reset-state.ts` | What the reset form shows. |
| `reset-steps.ts` | Password reset by email code. |
| `seal.ts` | Seals small values for cookies. |
| `secret.ts` | The server secret behind codes, device cookies and seals. |
| `session-token.ts` | The admin session token. |
| `session.ts` | Reads the admin session from cookies. |
| `sign-in-limit.ts` | The rules behind the sign in limits. |
| `sign-in-route.ts` | Which step a right password leads to. |
| `sign-in-state.ts` | What the sign in form shows. |
| `sign-in-steps.ts` | Signing in, with a code on a new device. |
| `sign-out.ts` | Signs this browser out. |
| `sign-up-gate.ts` | Who may make an account. |
| `sign-up-state.ts` | What the sign up form shows. |
| `sign-up-steps.ts` | Making an account with an email code. |
| `step-world.ts` | Stand in world for the step tests. |
| `user.ts` | The signed in account, checked on the server. |
| `*.test.ts` | Tests for the files beside them. |
