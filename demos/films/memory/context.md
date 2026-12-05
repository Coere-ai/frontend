# demos/films/memory

The live demo of Coere Memory: onboarding builds the person's memory, the graph grows, and the Memory page shows what it holds, with answers from a real build.

| Name | What it does |
|---|---|
| `bake.mts` | Builds the person's memory once through coere-v2's real pipeline in Node and saves the answers to data/. |
| `calls.json` | The memory calls bake.mts asks after the build, so the film can replay their answers. |
| `config.json` | The film's title, Coere version and edition, and any pages of its own to bundle. |
| `console.ts` | Entry that loads Coere's dashboard from coere-v2 with the Memory page's styles in place. |
| `data/` | The memory build and answers baked from coere-v2's real code. |
| `engine-calls.json` | The library calls bake.mts asks, so the film can replay their answers. |
| `film.ts` | The film's script, after coere-v2's memory film. |
| `maya-library.mts` | The made up person's library, shaped as the owner wants the memory graph drawn. |
| `shape.mts` | Reshapes the baked memory into tidy sections and folders for the graph. |
| `world.ts` | The extension's side of the film, answering every memory call from the baked data. |
