# vendor/coere-cloud

coere-v2's apps/cloud as one ES module (coere-v2 docs/design/v4-thin.md 13.11). `npm run sync:cloud` builds it from a coere-v2 commit and copies it here; never edit these files by hand. The front door loads `cloud.mjs` by its file address (src/lib/v1/cloud/inproc.ts), and next.config.ts traces this folder into that function.

| Name | What it does |
|---|---|
| `app-manifest.json` | The Console web build's manifest; its folder is public/app-assets/<hash>/. |
| `assets/` | The MiniLM model files and onnxruntime-web's wasm build the engine reads (`COERE_CLOUD_ASSETS`). |
| `cloud.mjs` | apps/cloud's route handlers, answered in process by `dispatch`. |
| `previous-web` | The web build the sync before kept, so its folder stays one more deploy for pages open across it. |
| `VERSION` | The coere-v2 commit it came from, and the web build's hash. |
