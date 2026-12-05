# scripts/screenshots

The screenshot tool. It takes every picture under docs/screenshots by running the real site on next dev against a fake Supabase filled with a made up world.

| Name | What it does |
|---|---|
| `README.md` | How to run the tool, what it needs, and its options. |
| `fake-supabase/` | A stand in for a Supabase project: the real migration in PGlite behind the REST, Auth and Storage routes. |
| `lib/` | The parts a run starts and uses: the browser, the dev server, the https proxy, the fake AI and the camera. |
| `maya/` | The made up person whose account, chats and memory the dashboard pictures show. |
| `run.mjs` | Starts the stack and takes every picture: the site, the dashboard, the admin panel and the welcome page. |
| `seed/` | Fills the fake Supabase with the made up world the pictures show. |
| `shots/` | The list of pictures to take for each area. |
