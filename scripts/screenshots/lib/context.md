# scripts/screenshots/lib

The parts a screenshot run starts and uses.

| Name | What it does |
|---|---|
| `email-code.mjs` | Reads the newest sign in code the email sink holds for an address. |
| `extension.mjs` | Starts Chromium with the fake build of the extension for the dashboard pictures. |
| `fake-ai-process.mjs` | Starts the fake Claude and waits for its port. |
| `fake-ai.mjs` | The fake Claude behind the site's Claude proxy for the welcome pictures, where a memory build runs live. |
| `host-proxy.mjs` | Serves the local dev site as https://www.coere.ai, so the extension frames its Console there. |
| `maya-browser.mjs` | Signs the made up person in through install and connect, and opens the welcome page. |
| `next.mjs` | Starts the site with next dev and waits until it answers. |
| `playwright.mjs` | Finds Playwright without adding it to the site's dependencies. |
| `shoot.mjs` | Takes one picture once the page has settled and lists it in the run's manifest. |
| `stack.mjs` | Starts the fake Supabase, the dev server and the proxy in order, and stops them. |
| `tls.mjs` | Makes a certificate for one run that the browser and Node trust by key. |
