# src

All the code of coere.ai: the public site, the signed in account pages, the admin panel and the API the extension and apps call.

| Name | What it does |
|---|---|
| `admin/` | The admin panel's client parts: each section's panel, the terminal and the operator tools. |
| `app/` | Next.js routes: every page, API route, icon and share picture the site serves. |
| `components/` | Small parts shared by the site and the admin panel: the logo, the dot art kit and the select. |
| `instrumentation-client.ts` | Browser error reporter that runs on every page and sends scrubbed errors, and the site's own failed API calls, to the admin Dev page. |
| `instrumentation.ts` | Writes server errors (a route, render or action that threw) to the admin Dev page. |
| `lib/` | Server and shared logic: accounts, sign in, memory, analytics, email, security and the v1 API. |
| `proxy.ts` | Front door for every request: blocks bad addresses and guards the private pages. |
| `proxy.test.ts` | Tests for the front door and the private page gate. |
| `site/` | The public site's parts: pages' sections, navigation, content, art, translations and forms. |
| `stats/` | The analytics dashboard's parts: charts, map, glyphs and panels, shared by the admin pages. |
