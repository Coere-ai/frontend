# src/admin

The admin panel's client side. The routes in src/app/(app)/admin draw these panels, which read the admin API routes and call the panel's server actions.

| Name | What it does |
|---|---|
| `activity/` | Activity charts for Statistics: year graph, peak times, trends and AI use. |
| `admin-frame.test.ts` | Checks only the admin layout draws the frame. |
| `admin-nav.tsx` | The sidebar's grouped section links. |
| `admin-panel.tsx` | The header and loading state at the top of every section. |
| `admin-shell.tsx` | The admin frame: sidebar, top bar, sign out and tools. |
| `assistant/` | The AI assistant sidebar. |
| `controls.tsx` | Shared form parts: field, label, button, status, card and toggle. |
| `cost-icons.tsx` | The marks beside a cost or a payment: Claude, storage and money in. |
| `custom/` | Personal invite links. |
| `database/` | The database overview, table browser and schema map. |
| `day-chart.tsx` | Line chart of figures by day, with the panel's series colours. |
| `dev/` | The Dev page: browser errors reported by the site, and thin v4's memory builds. |
| `email/` | The Email page: outbound log, templates and campaigns. |
| `export-links.tsx` | The Export menu for PDF, spreadsheet and CSV downloads. |
| `growth/` | The Growth page and the referral review. |
| `interested/` | Launch interest lists and the developer waitlist. |
| `kpi-button.tsx` | A headline number that also picks what the chart draws. |
| `launch/` | Launch countdown settings. |
| `limits/` | Plan spend limits. |
| `memory-graph.tsx` | Shows a person's or organization's memory graph only when asked. |
| `metrics/` | The registry of every page, tile and setting, for Spotlight and the assistant. |
| `nav-icons.tsx` | The sidebar's line icons. |
| `nav-sections.ts` | The sidebar's sections and groups, and which row a path lights up. |
| `nav-sections.test.ts` | Tests for the sidebar sections. |
| `organizations/` | Organizations, members, access and settings. |
| `period.ts` | Month words for page titles and comparisons, in UTC. |
| `period.test.ts` | Tests for the month words. |
| `requests/` | Access requests, job applications and the contact inbox. |
| `resize-handle.tsx` | The drag edge that resizes the sidebar and the assistant, by pointer or keys. |
| `retention/` | Retention figures and cohorts. |
| `security/` | The security console. |
| `sidebar-size.ts` | The sidebars' width bounds, saved keys and the script that applies them before paint. |
| `spending/` | AI spend charts and tables. |
| `statistics/` | The Statistics home page. |
| `subscriptions/` | The Subscriptions page: usage bars, cost and payments per account. |
| `terminal/` | The admin terminal, a shell like dialog. |
| `tools/` | Spotlight, quick security, keyboard shortcuts and the tool tiles. |
| `use-action.ts` | Runs a server action and reloads the page's data after it. |
| `use-admin-data.ts` | Loads an admin route and refreshes it every minute. |
| `users/` | The accounts list and each account's page. |
