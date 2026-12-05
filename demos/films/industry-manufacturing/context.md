# demos/films/industry-manufacturing

The live demo on the manufacturing industry page: a made up process engineer chasing a line fault, told in four chapters with Coere Connect, Coere for Teams, Cori and an app built with Coere Forge.

| Name | What it does |
|---|---|
| `apps.ts` | The Apps page of the dashboard for the field's app built with Coere Forge, as coere-server answers it. |
| `clock.ts` | Sets the film's day, so every date the real code reads comes out the same whenever it plays. |
| `config.json` | The film's title, Coere version and edition, and any pages of its own to bundle. |
| `connect.ts` | What Coere Connect brings into the person's ChatGPT draft in the context chapter. |
| `console.ts` | Entry that loads Coere for Teams' dashboard from coere-v2 on the film's day. |
| `cori.ts` | Runs Cori, Coere's assistant, in the demo page with the real host code from coere-v2. |
| `corpus.ts` | The organisation's chats across ChatGPT, Claude and Gemini at full size, grown from a seed. |
| `film.ts` | The film's script: the four stories of the manufacturing page, one chapter each. |
| `memory.ts` | The plant's memory as Coere for Teams files it, with a folder per customer. |
| `scale.ts` | The seeded grower that turns a small set of chats into a full size team memory. |
| `sites.mjs` | The replica ChatGPT pages the film opens, with the person's chats in the sidebar. |
| `terminal.ts` | A terminal window drawn as a page, where commands are typed and their real output appears. |
| `views.ts` | What the engine answers the dashboard, the chat site and Cori about this memory. |
