# demos/films/actions-anywhere

The live demo of Coere Actions on any site: from the toolbar popup, Cori reads a web page as text and fills it in, on coere-v2's fake web pages.

| Name | What it does |
|---|---|
| `bridge.ts` | The service worker's part of Actions in this film, run in the demo page over the film's tabs. |
| `config.json` | The film's title, Coere version and edition, and any pages of its own to bundle. |
| `console-world.ts` | What the toolbar popup's engine and memory answer, from the dashboard's own test fakes. |
| `cori.ts` | Cori's plan for a line asked in the popup, as a v2 build makes it with coere-v2's fake model. |
| `film.ts` | The film's script, after coere-v2's actions-anywhere film. |
| `page-tab.ts` | A web page tab of the film with Coere's Actions page script running on it. |
| `pages-entry.ts` | Bundles coere-v2's fake web page servers for the film's top page. |
| `popup-over.ts` | Draws the toolbar popup as Chrome does, hung under Coere's button over the page. |
| `popup.ts` | Entry that loads Coere's toolbar popup from coere-v2 over the page in front. |
| `sites.mjs` | Lists the fake web pages the film opens: an intake form, a quiz, and the sites research reads. |
