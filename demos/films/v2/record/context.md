# demos/films/v2/record

The v2 film's recorder. It runs Coere's real engine worker in Node and saves every answer to a tape the film plays back.

| Name | What it does |
|---|---|
| `corpus.mts` | The person's chats at a person's scale for the recorder. |
| `date-shim.mjs` | Fixes the recorder's clock on the film's day. |
| `library.mts` | The made up person's library of chats, written so the stand in models answer from it. |
| `server.mts` | Serves the engine's answers to the demo in record mode and writes the tape. |
| `thin.mts` | Keeps the tape small by dropping repeated graph answers. |
| `world.mts` | Coere's engine worker in Node: the real library and memory core on wasm SQLite. |
