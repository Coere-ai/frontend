# scripts/e2e

End to end walkthroughs of the real site on next dev, against the screenshot tool's fake Supabase and its made up world.

| Name | What it does |
|---|---|
| `connect.mjs` | Walks the connect page with a stand in for Coere's bridge. |
| `consent.mjs` | Checks the cookie choice: nothing optional runs before a choice, and each choice is kept, at desktop and phone widths. |
| `growth.mjs` | Walks the growth features: invites, referrals, installs and the admin pages that count them. |
| `thin/` | The thin v4 walkthrough's stack, browser and steps. |
| `thin-v4.mjs` | Thin v4 end to end: the fake thin extension, apps/cloud and this site on the fakes, through the person's whole journey, with a report table. |
| `privacy-account.mjs` | Checks the privacy controls on /account, such as downloading your data. |
