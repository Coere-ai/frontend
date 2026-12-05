# demos/films/cori-chat

The live demo of Cori chat: the dashboard's Cori page keeps every chat with Cori from any surface, with answers baked from a real memory.

| Name | What it does |
|---|---|
| `bake.mts` | Asks Cori the film's lines once against a real memory in Node and saves what he read to data/. |
| `config.json` | The film's title, Coere version and edition, and any pages of its own to bundle. |
| `console-world.ts` | The rest of what the dashboard and popup ask the extension, from the dashboard's own test fakes. |
| `cori.ts` | Runs Cori with the real host code, one per surface: the dashboard, the popup and Claude. |
| `data/` | Cori's baked reads and the Claude chat titles the sidebar shows. |
| `film.ts` | The film's script, after coere-v2's cori-chat film. |
| `gmail.mts` | Writes the fake Gmail mailbox with coere-v2's own page builder. |
| `history.ts` | Cori's single chat history that every surface writes to and the Cori page lists. |
| `lines.ts` | What the person asks Cori in the film and where. |
| `popup-frame.ts` | The toolbar popup's size and place under Coere's button. |
| `popup-over.ts` | The toolbar popup drawn over the page it was opened on. |
| `sites.mjs` | The pages the film opens: a fresh Claude chat with the person's chats in the sidebar, and Gmail. |
