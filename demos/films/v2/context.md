# demos/films/v2

The live demo "Coere v2: memory": the person installs Coere, Extract all saves their chats, and Coere builds their memory, replayed from a recorded run of the real engine.

| Name | What it does |
|---|---|
| `batch.ts` | Extract all as the service worker runs it, for onboarding to follow. |
| `config.json` | The film's title, Coere version and edition, and any pages of its own to bundle. |
| `cori.ts` | Runs Cori with the real host code, one per surface. |
| `data/` | The chats and the recorded engine answers the film plays back. |
| `days.ts` | The film's day, as the recorder's clock has it. |
| `engine.ts` | Coere's engine worker for the film: replays the tape, or asks the recorder in record mode. |
| `film.ts` | The film's entry: sets up the extension's side and the service worker's parts, then plays the script. |
| `helpers.ts` | The film's own helpers, ported from coere-v2's end to end test helpers. |
| `pages/` | The extension pages of this film, each with the film's clock. |
| `record/` | The recorder that runs the real engine in Node and writes the tape. |
| `script.ts` | The film's script in four chapters, from coere-v2's v2 film. |
| `sites.mjs` | The replica chat pages the film opens, from the recorded chats. |
