# src/app/api/admin

Read routes for the admin panel's pages. Writes go through server actions in src/app/(app)/admin instead.

| Name | What it does |
|---|---|
| `access/` | Access requests and their counts. |
| `activity/` | Statistics page activity: tiles, year graph, peaks and breakdowns. |
| `analytics/` | The site analytics panel's data. |
| `assistant/` | One turn of the admin AI assistant, streamed. |
| `builds/` | Thin v4's memory builds and one build's steps and events, for the Dev page's Builds tab. |
| `cost/` | AI spend by day, model and account, and storage cost. |
| `custom/` | Personal invites with their opens and who used them. |
| `database/` | Table sizes, rows, schema and storage folders for the database pages. |
| `dev/` | Today's browser errors and warnings. |
| `email/` | Email log, campaigns, templates, audiences and studio settings. |
| `export/` | Page metrics as a PDF or spreadsheet download. |
| `growth/` | Growth figures, referrals and their CSV files. |
| `hiring/` | Job applications and resumes. |
| `inbox/` | Contact requests and their counts. |
| `interested/` | Launch interest lists and their CSV files. |
| `invite-lock/` | Whether new accounts need an invite. |
| `launch/` | Each product's launch moment. |
| `limits/` | Plan spend limits and how many accounts override them. |
| `lookup/` | Finds accounts by email, name, username, id or address. |
| `organizations/` | Organizations, one organization, and its memory graph. |
| `retention/` | Retention figures. |
| `security/` | The security log. |
| `session/` | The terminal's whoami. |
| `statistics/` | The product's running totals. |
| `subscriptions/` | Plans, accounts with their usage bars, cost and payments. |
| `users/` | Accounts, one account, its deletion preview and its memory graph. |
| `waitlist/` | The developer waitlist and its CSV file. |
