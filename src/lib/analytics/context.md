# src/lib/analytics

The public site's own analytics: what the beacon sends, how the server checks and stores it, and how the admin panel reads it back.

| Name | What it does |
|---|---|
| `beacon/` | The browser side: clicks, section reading time and sending. |
| `bots.ts` | Tells crawlers and scripts apart from people. |
| `client.ts` | Names a visitor's browser. |
| `ingest/` | Checks beacon bodies and limits them per address. |
| `pages.ts` | The public pages by path, with the names the dashboard shows. |
| `query/` | Reads stored views and rolls them up for the dashboard. |
| `record.ts` | Records a page view once, even if the beacon arrives twice. |
| `referrers.ts` | Which referrer a view stores. |
| `region-names.ts` | Turns region codes into readable names. |
| `sections/` | Finds a page's sections and names them. |
| `tracked-paths.ts` | Which paths the site's numbers count. |
| `tracked-paths.test.ts` | Tests for the tracked paths. |
| `types/` | The shapes the analytics panel renders. |
