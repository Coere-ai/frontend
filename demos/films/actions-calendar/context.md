# demos/films/actions-calendar

The live demo of Coere Actions in Google Calendar: Cori books a meeting from the dashboard's Cori page on a fake Calendar.

| Name | What it does |
|---|---|
| `bridge.ts` | The service worker's part of Actions in this film, with coere-v2's own run manager over the demo's tabs. |
| `calendar-page.mts` | Writes the fake Calendar page with coere-v2's own page builder. |
| `calendar-tab.ts` | The fake Calendar tab, with Coere's Actions page script running on it. |
| `config.json` | The film's title, Coere version and edition, and any pages of its own to bundle. |
| `console-world.ts` | What the dashboard's engine and memory answer, from the dashboard's own test fakes. |
| `cori.ts` | Cori's plan for an action line, as a v2 build makes it with coere-v2's fake model. |
| `film.ts` | The film's script, after coere-v2's actions-calendar film. |
| `sites.mjs` | Writes the fake Calendar page at build time, since the film opens no chat site. |
