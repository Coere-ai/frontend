# demos

The live demos the site plays in its pages. Each one runs Coere's real code from the coere-v2 source, driven by a script, and is built into public/preview/live.

| Name | What it does |
|---|---|
| `README.md` | How the demos are built, how a film works, and what differs from the real extension. |
| `build.mjs` | Builds the shared bundles and every film from a coere-v2 checkout into public/preview/live. |
| `films/` | One folder per film (products, industries, memory, teams and more), each with its script, config and replica sites. It holds no context.md, since the build treats every entry there as a film; each film folder has its own. |
| `industries/` | The made up people, firms and memory graphs the industry films share. |
| `stage/` | The player every film runs on: the tabs, the scripted hand, the pointer and title cards, and the extension's side. |
| `tools/` | Helper scripts to test a demo, time its steps and make its poster stills. |
