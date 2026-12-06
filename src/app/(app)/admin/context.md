# src/app/(app)/admin

The admin panel's routes. Each section has a thin page that draws its panel from src/admin and a server actions file for its writes.

| Name | What it does |
|---|---|
| `[panel]/` | Placeholder for a section the sidebar lists but this build has no page for. |
| `access/` | Access requests: approve or decline people asking to join. |
| `actions.ts` | Admin sign in and sign out. |
| `analytics/` | The public site's own analytics. |
| `cost/` | Old address that now leads to Spending. |
| `custom/` | Personal invite links: make, edit, revoke and give them. |
| `database/` | The table browser and database map, with its writes. |
| `dev/` | Browser errors reported by the site, and resolving them. |
| `email/` | Test email, campaigns and templates. |
| `growth/` | Growth figures and the referral review. |
| `hiring/` | Job applications and their statuses. |
| `inbox/` | Contact requests from the site. |
| `interested/` | People who asked to hear about launch, and the developer waitlist. |
| `launch/` | Each product's launch countdown. |
| `layout.tsx` | The admin frame: sidebar, top bar and tools, drawn once for every section. |
| `limits/` | Plan and account spend limits. |
| `organizations/` | Organizations, their members and settings. |
| `page.tsx` | The sign in form when signed out, Statistics when signed in. |
| `retention/` | Retention cohorts. |
| `security/` | The security console: blocked addresses and sign up limit lifts. |
| `spending/` | What Coere pays for AI, by day and account. |
| `subscriptions/` | Each account's use of its plan, what it costs and what it paid. |
| `users/` | Accounts and each account's own page. |
| `waitlist/` | Old address that now leads to the Interested page. |
