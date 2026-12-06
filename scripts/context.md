# scripts

Tools run by hand or by npm scripts, never by the site itself: database checks, the screenshot tool, end to end walkthroughs, and art and image builders.

| Name | What it does |
|---|---|
| `agents/` | Draws Cori's still for each agent from coere-v2's Cori art. |
| `blog-art/` | How the blog cover images were made, one folder per post. |
| `cloud/` | Brings coere-v2's apps/cloud into this site (`npm run sync:cloud`). |
| `context/` | The `npm run check:context` check that every folder has an up to date context.md. |
| `db/` | `npm run db:check` and the other database checks, run on Postgres in WebAssembly. |
| `e2e/` | End to end walkthroughs of real site pages on next dev against the screenshot tool's fake Supabase. |
| `email-images/` | Draws the image bank emails use into public/email. |
| `memory/` | A one time deploy script that removes stored memory copies an account should no longer keep. |
| `screenshots/` | The screenshot tool that takes every picture under docs/screenshots. |
