# src/app

The Next.js app router. Every page, API route, icon and share picture of coere.ai starts here; the parts they draw live in src/site, src/admin and src/lib.

| Name | What it does |
|---|---|
| `(app)/` | Pages outside the public site: the admin panel, the dashboard and the welcome page. |
| `[lang]/` | The public site, one copy of every page per language. |
| `api/` | API routes for the account pages, admin panel, extension, emails and the v1 API. |
| `auth/` | The route Continue with Google comes back to. |
| `apple-icon.png` | Home screen icon for Apple devices. |
| `favicon.ico` | Browser tab icon for older browsers. |
| `globals.css` | Site wide styles and colour tokens, with Tailwind. |
| `icon.svg` | Browser tab icon as a vector. |
| `icon1.png` | Browser tab icon as a large picture. |
| `llms-full.txt/` | Serves /llms-full.txt, the whole site and docs in one Markdown file for AI tools. |
| `manifest.ts` | The web app manifest: name, colours and icons. |
| `opengraph-image.tsx` | The site's default share picture, drawn at build time. |
| `r/` | Referral links at /r/<code>. |
| `robots.ts` | robots.txt: which paths crawlers must skip. |
| `robots.test.ts` | Tests for robots.txt. |
| `sitemap.ts` | sitemap.xml: every public page with the date its words last changed. |
| `sitemap.test.ts` | Tests for the sitemap. |
| `twitter-image.tsx` | The site's default share picture for X, drawn at build time. |
| `web-console/` | Thin v4's web Console host document, which the proxy's rewrite of `/dashboard` and `/welcome` alone reaches. |
