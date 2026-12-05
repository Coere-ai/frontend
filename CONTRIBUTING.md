# Working on coere.ai

These rules apply to every change, by a person or an agent.

## A context.md in every folder

Each folder holds a `context.md` that says, at a high level, what the folder
is for and what each file and subfolder in it does:

```
# <folder path from the repo root, or frontend for the root>

<One or two plain sentences: what this folder is for and how it fits the product.>

| Name | What it does |
|---|---|
| `file.ts` | One short line. |
| `sub/` | One short line. |
```

- One row per file and per subfolder. A folder of many like files may use
  one glob row instead, such as `` `*.png` ``, that matches only files there.
- Every change adds or updates the `context.md` of each folder it touches:
  a new file gets a row, a removed one loses its row, and a file whose job
  changed gets its line rewritten.
- Some folders must not hold one, since a build, a copy step or a script
  would pick it up (all of `public/`, for one). They are listed with a reason
  in `scripts/context/exclusions.json`, and the nearest parent's
  `context.md` describes them.
- `npm run check:context` fails when a folder has no `context.md`, a file
  or subfolder has no row, or a row names something that is gone. Pass
  folders to check only those: `npm run check:context -- scripts docs`.
