# demos/films/benchmarks-evals

The live demo of Benchmarks and Evals: with Dev Tools on, the dashboard downloads memory benchmarks and runs them, played back from one real run.

| Name | What it does |
|---|---|
| `bake.mts` | Runs the extension's own lab once in Node and saves what it answered to data/lab.json. |
| `config.json` | The film's title, Coere version and edition, and any pages of its own to bundle. |
| `console-world.ts` | What the dashboard's Settings page asks the extension once the person's memory is built. |
| `data/` | The answers the real lab gave when bake.mts ran it. |
| `film.ts` | The film's script, after coere-v2's benchmarks-evals film. |
| `lab-world.ts` | The lab's side of the film, answered from data/lab.json. |
