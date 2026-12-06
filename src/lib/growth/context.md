# src/lib/growth

Invites, referrals, installs and the sign up gate that turn installs into accounts.

| Name | What it does |
|---|---|
| `approved-access.ts` | Whether an admin approved access for an email, with the approval's invite. |
| `account-view-core.ts` | Checks and words for the growth part of /account. |
| `account-view.ts` | Loads the person's plan, grant and referral code for /account. |
| `codes.ts` | Makes invite and referral codes. |
| `cookie-core.ts` | The growth cookie's value. |
| `cookie.ts` | Reads and writes the growth cookie. |
| `goodbye.ts` | Checks the goodbye form's input. |
| `growth-db.ts` | The growth reads and writes sign up makes. |
| `install-id.ts` | Reads the extension's install id. |
| `install-ping.ts` | Checks the install ping body. |
| `invite-lock-store.ts` | Reads the invite only switch with a short cache. |
| `invite-lock.ts` | The invite only rule. |
| `measures.ts` | Timings and sizes sent with feature counts. |
| `open-guard.ts` | Whether an invite or referral open may be counted. |
| `redeem.ts` | Applies install, invite and referral once an account is made. |
| `savings.ts` | The formula for tokens and time saved. |
| `sign-up-gate.ts` | Shows the sign up form only to visits from an installed Coere. |
| `store.ts` | Where Get started and Install lead. |
| `utm.ts` | Keeps where a sign up came from. |
| `*.test.ts` | Tests for the files beside them. |
