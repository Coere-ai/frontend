# scripts/context

The `npm run check:context` check, which makes sure every folder has a context.md that describes each file and subfolder in it.

| Name | What it does |
|---|---|
| `check.mjs` | Walks the git tracked folders and lists each folder with no context.md, each file or subfolder without a row, and each row for something gone. |
| `exclusions.json` | The folders that must not hold a context.md, each with the reason, such as public/ which is served on the web. |
