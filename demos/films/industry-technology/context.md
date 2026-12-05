# demos/films/industry-technology

The live demo on the technology industry page: a made up backend engineer debugs with Claude, moves to ChatGPT, and Coere carries the stack and decisions along.

| Name | What it does |
|---|---|
| `config.json` | The film's title, Coere version and edition, and any pages of its own to bundle. |
| `context.ts` | What the strip on ChatGPT shows in the Connect chapter. |
| `cori.ts` | Runs Cori, Coere's assistant, in the demo page with the real host code from coere-v2. |
| `css-fix.ts` | Inlines the Memory page's CSS imports, which the demo build leaves unresolved. |
| `field.ts` | The made up firm and engineer, with the chats they had on each AI. |
| `film.ts` | The film's script, chapter by chapter. |
| `grow.ts` | Grows the hand built memory to the firm's real size from the roster, seeded so it is the same each time. |
| `helpers.ts` | Finds things on the page the way coere-v2's test helpers do, plus a few moves the stage lacks. |
| `lines.mjs` | The words of the chats the film shows, shared by the replica pages and the script. |
| `memory.ts` | The firm's memory as Coere for Teams files it from the team's chats. |
| `roster.ts` | The rest of the organisation at its real size: more clients, staff and what their chats said. |
| `sites.mjs` | The replica Claude and ChatGPT pages the film opens. |
| `teams-answers.ts` | Answers every memory and Teams call the Teams dashboard and chat site make. |
| `terminal-out.ts` | What the coding assistant's terminal prints, taken from coere-v2's SDK example. |
| `terminal.ts` | A terminal window drawn as a page, a little larger so it reads in the site's frame. |
| `views.ts` | What the engine answers the dashboard, the chat site and Cori about this memory. |
