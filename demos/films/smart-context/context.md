# demos/films/smart-context

The live demo of Smart context: in a fresh ChatGPT chat the person types a draft, and Coere's strip brings the earlier chats and memories that fit.

| Name | What it does |
|---|---|
| `answers.ts` | What the engine answers the strip for the person's draft. |
| `bake.mts` | Builds the person's memory once through coere-v2's real code and saves the answers to data/. |
| `config.json` | The film's title, Coere version and edition, and any pages of its own to bundle. |
| `console.ts` | What the dashboard's Settings page asks the extension once the memory is built. |
| `data.ts` | The person's memory as the film shows it, in the shapes the strip reads. |
| `data/` | The memory status and answers baked from coere-v2's real code. |
| `film.ts` | The film's script, after coere-v2's smart-context film. |
| `maya-memory.mts` | Writes the made up person's world into a memory file through coere-v2's write path. |
| `maya-world.mts` | The made up person's world after a year of chats on ChatGPT, Claude and Gemini. |
| `sites.mjs` | The replica ChatGPT pages the film opens, before and after the new chats arrive. |
