# demos/films/industry-legal

The live demo on the legal industry page: a made up litigation associate on the morning of a deposition, told in four chapters with Smart context, Coere for Teams, Cori and an app built with Coere Forge.

| Name | What it does |
|---|---|
| `apps.ts` | The Apps page of the dashboard for the field's app built with Coere Forge, as coere-server answers it. |
| `clock.ts` | Sets the film's day, so every date the real code reads comes out the same whenever it plays. |
| `config.json` | The film's title, Coere version and edition, and any pages of its own to bundle. |
| `console.ts` | Entry that loads Coere for Teams' dashboard from coere-v2 on the film's day. |
| `context.ts` | What the Smart context strip shows when the person starts a draft on ChatGPT. |
| `cori.ts` | Runs Cori, Coere's assistant, in the demo page with the real host code from coere-v2. |
| `film.ts` | The film's script: the four stories of the legal page, one chapter each. |
| `firm-world.ts` | Answers every memory and Teams call the dashboard and chat site make, read off the firm's memory. |
| `firm.ts` | The law firm's memory as Coere for Teams files it, with a folder per client. |
| `grow.ts` | Grows the hand built memory to the firm's real size from the roster, seeded so it is the same each time. |
| `helpers.ts` | Finds things on the page the way coere-v2's test helpers do, plus a few moves the stage lacks. |
| `roster.ts` | The rest of the organisation at its real size: more clients, staff and what their chats said. |
| `sites.mjs` | The replica ChatGPT pages the film opens, with the person's chats in the sidebar. |
| `terminal.ts` | A terminal window drawn as a page, where commands are typed and their real output appears. |
| `views.ts` | What the engine answers the dashboard, the chat site and Cori about this memory. |
