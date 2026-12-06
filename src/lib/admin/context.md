# src/lib/admin

Server logic behind the admin panel: the readers each admin route uses, the shape of every admin write, and the pure helpers that turn rows into figures.

| Name | What it does |
|---|---|
| `access-approve.ts` | Approves and declines access requests. |
| `account-deletion.ts` | Deletes an account from the panel through the self service deletion. |
| `action.ts` | The shape of every admin server action: session check, write limit and fixed error words. |
| `activity-csv.ts` | The Statistics page's CSV files. |
| `activity.ts` | The activity figures for Statistics and an account's page. |
| `assistant/` | The admin AI assistant's server side: tools, prompt, loop and spend. |
| `billing.ts` | What each account paid, subscriptions and revenue totals, "not yet" before the billing migration. |
| `build-rows.ts` | Shapes the Builds tab's runs, steps and event classes, its flags, filters and copy text. |
| `builds.ts` | Reads thin v4's memory builds for the Dev page's Builds tab. |
| `by-day.ts` | Zero filled UTC day buckets for charts. |
| `ceiling-read.ts` | Reads the monthly spend ceiling and whether it is enforced. |
| `cost-load.ts` | Loads the Spending page's data. |
| `cost-range.ts` | What each Spending range covers and compares with. |
| `cost.ts` | Shapes AI spend figures from the database totals. |
| `csv.ts` | Writes safe CSV files. |
| `database.ts` | Table sizes, Row Level Security and storage totals. |
| `db/` | The table browser's schema, reads and guarded writes. |
| `deletion-preview.ts` | What deleting an account would remove. |
| `dev-errors.ts` | Reads browser errors for the Dev page. |
| `dev-rows.ts` | Shapes the Dev page's error groups, filters and downloads. |
| `developers.ts` | Which accounts are developer accounts. |
| `email-view.ts` | Labels and sums for the Email page. |
| `email.ts` | Loads the Email page's log and counts. |
| `export/` | The PDF and spreadsheet metrics report. |
| `find-account.ts` | Finds an account by username for the organization forms. |
| `full-reset.ts` | Reset everything for one account: the lines, the status and the steps. |
| `full-reset-files.ts` | The files Reset memory and Reset everything remove: the memory copy, live memory files and, for Reset everything, saved chats. |
| `growth-csv.ts` | The Growth and Retention CSV files. |
| `growth-range.ts` | The Growth and Retention range picker. |
| `growth-rows.ts` | Types the Growth page's data. |
| `growth-view.ts` | How Growth and Retention write their figures. |
| `growth.ts` | Loads the Growth page's data. |
| `guard.ts` | The admin session check every admin page makes. |
| `http.ts` | The answers every admin data route gives, with a bare 404 when signed out. |
| `interest-lists.ts` | The Interested page's lists and CSV files. |
| `interested.ts` | Loads the waitlist and product interest lists. |
| `invite-rows.ts` | The Custom page's invites and the new invite checks. |
| `invites.ts` | Loads every invite with status and opens. |
| `limit-input.ts` | Checks spend limits the operator types. |
| `limits-in-force.ts` | The spend limits that apply to one account now. |
| `limits-load.ts` | Loads the Limits page. |
| `lookup.ts` | Account search for quick security and the terminal. |
| `memory-reset.ts` | Reset memory for one account. |
| `memory-view.ts` | Reads a memory graph for the operator and records the view. |
| `money.ts` | Dollar amounts and the storage price, as micro dollars. |
| `org-detail.ts` | Loads one organization. |
| `org-errors.ts` | Turns organization refusals into words. |
| `org-rows.ts` | Builds the organization tables. |
| `orgs.ts` | Loads every organization. |
| `read-all.ts` | Reads every row of a query in pages. |
| `requests-rows.ts` | Shapes Inbox, Access and Hiring rows. |
| `requests.ts` | Loads the Requests tabs. |
| `retention-rows.ts` | Types the Retention page's data. |
| `retention.ts` | Loads the Retention page's data. |
| `route.ts` | The shape of every admin data route. |
| `rules-publish.ts` | The Dev page's Rules section: the served rules and the answer to Publish rules, as lines. |
| `security-summary.ts` | Adds up the security log by kind and day. |
| `security-view.ts` | Labels and shapes for the Security console. |
| `security.ts` | Loads the Security console. |
| `statistics.ts` | Loads the Statistics page. |
| `storage-usage.ts` | Storage totals and the largest memory folders. |
| `subscriptions.ts` | Reads the Subscriptions page: plans, accounts by use of their monthly limit, payments. |
| `totals.ts` | The product's running totals. |
| `types.ts` | What each admin data route answers. |
| `user-detail.ts` | Loads one account's page. |
| `user-rows.ts` | Builds the Users table from several tables. |
| `users.ts` | Loads the Users list a page at a time. |
| `waitlist.ts` | Loads the developer waitlist. |
| `*.test.ts` | Tests for the files here, the admin routes and the admin server actions. |
