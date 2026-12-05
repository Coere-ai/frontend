# demos/films/forge-dev

The live demo of Coere Forge for developers: a developer adds an app on the dashboard and builds Coere's context into their own code.

| Name | What it does |
|---|---|
| `anywhere.tsx` | A code card showing the same Coere lines in front of each AI's own call. |
| `bake.mts` | Runs coere-v2's real code once in Node to bake the film's memory and Apps answers into data/. |
| `code.ts` | A code editor drawn as a page in VS Code's dark look, where the developer edits their app. |
| `config.json` | The film's title, Coere version and edition, and any pages of its own to bundle. |
| `data/` | The Apps answers baked from a real coere-server paired with the memory. |
| `files.ts` | The developer's small app as it stands before the film adds Coere to it. |
| `film.ts` | The film's script, chapter by chapter. |
| `snippets.ts` | The Coere code the film types, as the site's developer docs write it, for each AI provider. |
| `world.ts` | The extension's side of the film: the dashboard's Apps section, answered from data/. |
