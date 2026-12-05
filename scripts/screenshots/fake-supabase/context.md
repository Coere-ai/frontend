# scripts/screenshots/fake-supabase

A stand in for a Supabase project, for the screenshot tool and the e2e walkthroughs only. The real migration runs in PGlite behind the routes supabase-js calls.

| Name | What it does |
|---|---|
| `auth.mjs` | The Auth routes: sign in, the session's user, sign out, and the admin user routes. |
| `openapi.mjs` | The OpenAPI description PostgREST serves at its root, read from the database's catalog. |
| `rest-parse.mjs` | Reads the parts of a PostgREST request the site's queries use, and refuses anything else. |
| `rest.mjs` | The PostgREST routes for tables and functions, each run as the caller's role so Row Level Security applies. |
| `server.mjs` | Starts the fake: the migration in PGlite and the REST, Auth and Storage routes on one port. |
| `storage.mjs` | The Storage routes in memory, mirrored into storage.objects so the admin totals count them. |
