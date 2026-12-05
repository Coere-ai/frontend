# demos/films/industry-education

The live demo on the education industry page: a made up high school biology teacher planning a unit, told in four chapters with Smart context, Coere for Teams, Cori and an app built with Coere Forge.

| Name | What it does |
|---|---|
| `apps.ts` | The Apps page of the dashboard for the field's app built with Coere Forge, as coere-server answers it. |
| `clock.ts` | Sets the film's day, so every date the real code reads comes out the same whenever it plays. |
| `config.json` | The film's title, Coere version and edition, and any pages of its own to bundle. |
| `console.ts` | Entry that loads Coere for Teams' dashboard from coere-v2 on the film's day. |
| `context.ts` | What the Smart context strip shows when the person starts a draft on ChatGPT. |
| `cori.ts` | Runs Cori, Coere's assistant, in the demo page with the real host code from coere-v2. |
| `corpus.ts` | The organisation's chats across ChatGPT, Claude and Gemini at full size, grown from a seed. |
| `film.ts` | The film's script: the four stories of the education page, one chapter each. |
| `firm-world.ts` | Answers every memory and Teams call the dashboard and chat site make, read off the school's memory. |
| `firm.ts` | The school's memory as Coere for Teams files it, with a folder per class. |
| `helpers.ts` | Finds things on the page the way coere-v2's test helpers do, plus a few moves the stage lacks. |
| `scale.ts` | The seeded grower that turns a small set of chats into a full size team memory. |
| `sites.mjs` | The replica ChatGPT pages the film opens, with the person's chats in the sidebar. |
| `terminal.ts` | A terminal window drawn as a page, where commands are typed and their real output appears. |
| `views.ts` | What the engine answers the dashboard, the chat site and Cori about this memory. |
