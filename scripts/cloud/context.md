# scripts/cloud

Brings coere-v2's apps/cloud into this site.

| Name | What it does |
|---|---|
| `sync.mjs` | `npm run sync:cloud`: builds apps/cloud's in-process bundle in a coere-v2 checkout and copies it, its assets and its web build in. |
| `vendor.test.ts` | Holds the vendored copy whole: its VERSION, a clean commit, the manifest and the web build's folder. |
