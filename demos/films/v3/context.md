# demos/films/v3

The live demo "Coere v3: apps": the person sets Coere up, builds their memory, and pairs an app built with Coere Forge, with answers baked from real runs.

| Name | What it does |
|---|---|
| `bake.mts` | Runs coere-v2's real code once in Node to bake the memory, the app's answers and the terminal output into data/. |
| `calls.json` | The memory calls bake.mts asks after the build, so the film can replay their answers. |
| `config.json` | The film's title, Coere version and edition, and any pages of its own to bundle. |
| `data/` | The memory build, the Apps answers and the chats baked from real runs. |
| `extract.ts` | Extract all as the service worker runs it, for onboarding to follow. |
| `film.ts` | The film's script, after coere-v2's v3 film. |
| `maya.mts` | The made up person's library of chats over four months. |
| `onboarding.ts` | Entry that loads Coere's onboarding page from coere-v2's v3 build. |
| `sites.mjs` | The replica ChatGPT page the film opens, with the person's chats in the sidebar. |
| `strip.json` | The Smart context calls bake.mts asks, so the film can replay the strip. |
| `tabs.ts` | Answers chrome.tabs.get for the background tabs Extract all opens. |
| `terminal.ts` | A terminal window drawn as a page, where commands are typed and their real output appears. |
| `world.ts` | The extension's side of the film, every answer one coere-v2's own code gave. |
