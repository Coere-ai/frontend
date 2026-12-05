# src/app/[lang]/(site)/account

The signed in account page, for what only the web may change.

| Name | What it does |
|---|---|
| `actions.ts` | Account writes: signed in browsers, backups, organization invites, memory sharing and deleting the account. |
| `dynamic.test.ts` | Checks the page renders per request and is never a static redirect. |
| `page.tsx` | Draws the account page for the signed in person. |
| `privacy-actions.ts` | Turns the person's usage statistics on or off. |
| `sign-in-actions.ts` | Changes the display name, username and password. |
