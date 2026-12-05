# src/lib

Server and shared logic behind the site, the account pages, the admin panel and the v1 API. Pages and routes call into here; nothing here draws a page.

| Name | What it does |
|---|---|
| `account/` | What a signed in person changes on /account. |
| `admin/` | The admin panel's readers, writes and figures. |
| `analytics/` | The public site's own analytics, from beacon to dashboard. |
| `auth/` | Sign in, sign up, reset, devices, email codes and the admin sign in. |
| `connect/` | Linking the extension to an account. |
| `consent/` | The cookie choice and the outside scripts that need it. |
| `dashboard/` | Helpers for the dashboard that frames the extension's Console. |
| `dev-errors/` | Browser error reporting for the admin Dev page. |
| `email/` | Sending email, templates, the send log and campaigns. |
| `growth/` | Invites, referrals, installs and the sign up gate. |
| `interest/` | The I'm interested form on coming soon pages. |
| `launch-doc.test.ts` | Checks docs/launch.md names only buttons that exist. |
| `launch/` | Launch countdowns. |
| `memory/` | Memory files on the server and organization graphs. |
| `org/` | Organizations: roles, access, invites and actions. |
| `requests/` | The public Contact, Request access and careers forms. |
| `retention/` | Deletes old analytics and records. |
| `sections.ts` | The home page's sections in reading order, for analytics labels. |
| `security/` | The front door, blocked addresses, rate limits and the security log. |
| `seo.ts` | Page metadata helpers: titles, keywords, language links and share text. |
| `settings/` | Settings that sync between the extension and the site. |
| `site.ts` | Shared site copy and links: name, address, agents and team. |
| `supabase.ts` | The one server side database client with the secret key. |
| `supabase/` | Database clients and cookies for signed in people. |
| `time-series.ts` | Hour and day keys for time series in a viewer's zone. |
| `uuid.ts` | Checks a row id is a uuid. |
| `v1/` | The v1 API's checks, limits, spend and answers. |
| `waitlist/` | The developer waitlist form. |
