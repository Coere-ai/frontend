# demos/films/cori-rewrite

The live demo of Cori Rewrite: the person selects text in Gmail, Docs or Claude and Cori rewrites it in place.

| Name | What it does |
|---|---|
| `config.json` | The film's title, Coere version and edition, and any pages of its own to bundle. |
| `film.ts` | The film's script, after coere-v2's cori-rewrite film. |
| `google.mts` | Writes the fake Gmail compose window and Docs cover letter as static pages. |
| `rewrite.ts` | Rewrite in a demo tab: the real run manager and Actions page script. |
| `sites.mjs` | The pages the person writes in: a Claude chat, Gmail compose and a Google Docs letter. |
