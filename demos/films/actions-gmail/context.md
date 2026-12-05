# demos/films/actions-gmail

The live demo of Coere Actions in Gmail: Cori writes and sends an email from the dashboard's Cori page on a fake Gmail.

| Name | What it does |
|---|---|
| `bridge.ts` | The service worker's part of Actions in this film, with coere-v2's own run manager over the demo's tabs. |
| `config.json` | The film's title, Coere version and edition, and any pages of its own to bundle. |
| `console-world.ts` | What the dashboard's engine and memory answer, from the dashboard's own test fakes. |
| `cori.ts` | Cori's plan for an action line, as a v2 build makes it with coere-v2's fake model. |
| `film.ts` | The film's script, after coere-v2's actions-gmail film. |
| `gmail-pages.mts` | Writes the fake Gmail mailbox and compose pages with coere-v2's own page builder. |
| `gmail-tab.ts` | The fake Gmail tab, with Coere's Actions page script running on it. |
| `sites.mjs` | Writes the fake Gmail pages at build time, since the film opens no chat site. |
