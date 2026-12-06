# frontend

The coere.ai website: the public site in five languages, the dashboard that frames Coere Connect's own Console, the admin panel, and the accounts and API the extension runs on. Built with Next.js and Supabase.

| Name | What it does |
|---|---|
| `.gitignore` | Files git leaves out: dependencies, build output, env files and local tooling. |
| `AGENTS.md` | The Next.js note that next dev writes for coding agents. Leave its block as it is. |
| `CLAUDE.md` | Points coding agents to AGENTS.md and CONTRIBUTING.md. |
| `CONTRIBUTING.md` | The rules every change follows, including keeping each folder's context.md current. |
| `README.md` | What the repo holds, with screenshots, commands, where things live, and how each part works. |
| `demos/` | Builds the live demos the site plays, from coere-v2's real code, into public/preview/live. |
| `docs/` | The accounts contract, launch steps, security, admin tools, SEO report, decision log and screenshots. |
| `eslint.config.mjs` | Lint rules: Next's recommended sets, with build output and the demo bundles left out. |
| `next.config.ts` | Next settings: security headers, language redirects and rewrites, and what ships with the server build. |
| `package-lock.json` | The exact dependency versions npm installs. |
| `package.json` | Dependencies and the npm scripts: dev, build, lint, test, db:check and check:context. |
| `postcss.config.mjs` | Loads Tailwind CSS into the build. |
| `public/` | Files served as is on the web: AI logos and the Coere marks, llms.txt, email images, founder photos, blog art, and preview/ with the artwork, industry photos, Forge screens and the built live demos. It holds no context.md, since everything in it is public. |
| `scripts/` | Tools run by hand or by npm: database checks, the screenshot tool, e2e walkthroughs, image builders and check:context. |
| `src/` | The site's source: the routes, the website's parts, the admin panel, the analytics panel and the server side. |
| `supabase/` | The database migrations and the full schema in one file. |
| `vendor/` | Code built elsewhere and committed here: coere-v2's apps/cloud for the cloud front door. |
| `tsconfig.json` | TypeScript settings and the @/ path alias for src/. |
