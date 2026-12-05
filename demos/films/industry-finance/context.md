# demos/films/industry-finance

The live demo on the finance industry page: a made up advisor preparing a client's annual review, told in four chapters with Smart context, Coere for Teams, Cori and a terminal.

| Name | What it does |
|---|---|
| `clock.ts` | Sets the film's day in a dashboard tab, so the dates read the same whenever it plays. |
| `config.json` | The film's title, Coere version and edition, and any pages of its own to bundle. |
| `console.ts` | Entry that loads Coere for Teams' dashboard from coere-v2 on the film's day. |
| `css-fix.ts` | Inlines the Memory page's CSS imports, which the demo build leaves unresolved. |
| `film.ts` | The film's script: the four stories of the finance page, one chapter each. |
| `grow.ts` | Grows the hand built memory to the firm's real size from the roster, seeded so it is the same each time. |
| `memory.ts` | The advisory firm's memory as Coere for Teams files it, with a folder per household. |
| `prep.ts` | The advisor's own memory as the Smart context strip reads it in the first chapter. |
| `roster.ts` | The rest of the organisation at its real size: more clients, staff and what their chats said. |
| `sites-world.ts` | What the content script is answered on the two ChatGPT tabs. |
| `sites.mjs` | The replica ChatGPT pages the film opens, with the person's chats in the sidebar. |
| `team.ts` | Coere for Teams' side of the demo: answers every memory and Teams call, read off the firm's memory. |
| `terminal.ts` | A terminal window drawn as a page, where commands are typed and their real output appears. |
| `views.ts` | What the engine answers the dashboard, the chat site and Cori about this memory. |
