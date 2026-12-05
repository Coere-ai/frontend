# src/admin/metrics

One list of everything in the panel, so Spotlight and the assistant can find, name and jump to it.

| Name | What it does |
|---|---|
| `anchor.ts` | Stable ids for tiles and sections. |
| `jump.ts` | Opens a page and scrolls to an entry. |
| `metric-label.tsx` | Names a figure from the registry. |
| `range-memory.ts` | Remembers each page's range for the session. |
| `readers.ts` | Live figures for Spotlight's rows. |
| `registry.ts` | Every page, section, tile, chart, table, setting and action. |
| `registry.test.ts` | Checks the registry matches the anchors on the pages. |
| `search.ts` | Search over the registry. |
| `search.test.ts` | Tests for the search. |
