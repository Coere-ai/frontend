# demos/films/extraction

The live demo of Coere Extraction: the person picks their AIs in onboarding, Extract all saves every chat, and new chats save by themselves later.

| Name | What it does |
|---|---|
| `config.json` | The film's title, Coere version and edition, and any pages of its own to bundle. |
| `data.json` | What the film's sites, library and memory hold, written by gen-data.mts. |
| `ext.ts` | Coere's service worker for the film, running the real Extract all batch over the demo's tabs. |
| `film.ts` | The film's script, after the extraction shots of coere-v2's memory film. |
| `gen-data.mts` | Writes data.json from coere-v2's own film data. |
| `memory.ts` | The person's memory as the worker answers the Memory page and Home. |
| `sites.mjs` | The replica chat pages the film opens, as each AI stands on install day and later. |
