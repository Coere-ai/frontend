# demos/tools

Helper scripts for the live demos: test one in a browser, time its steps, make its poster stills, and write its replica chat sites.

| Name | What it does |
|---|---|
| `livetest.mjs` | Opens a demo page in a headless browser, prints its console and errors, and saves screenshots. |
| `pace.mjs` | Plays each film once and saves when each step began, so the site's play bar can jump to the right spot. |
| `posters.mjs` | Makes the stills shown while a demo loads and in its play bar previews, one per chapter. |
| `sites.mts` | Writes a film's replica chat sites as static pages with coere-v2's own fake site builder. |
