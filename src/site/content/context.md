# src/site/content

The site's content as data: products, features, films, posts, pricing, privacy, cookies, roles, search text and the developer docs. Pages read their facts and lists from here; translated words live in src/site/i18n/messages.

| Name | What it does |
|---|---|
| `agents.ts` | Coere's agents, one Cori per field. |
| `backgrounds.ts` | Artwork backgrounds for demo panels and cards. |
| `code/` | Code samples shown on pages. |
| `compliance.ts` | The standards Coere must meet per industry. |
| `compliance.test.ts` | Tests for the standards. |
| `cookies.ts` | Every cookie and storage key the site uses, for /privacy. |
| `cookies.test.ts` | Checks every cookie in the code is listed. |
| `docs/` | The developer docs, one Markdown file per page. Shipped with the server build, so it holds no context.md. |
| `faqs.ts` | Questions people ask about Coere, with answers. |
| `features.ts` | Features with the film that shows each. |
| `films.ts` | The live product films and their chapters. |
| `forge-walkthrough.ts` | The Coere Forge walkthrough screens. |
| `guides.ts` | The guide pages for common searches. |
| `industries.ts` | The industries Coere serves. |
| `industry-stories/` | Each industry page's stories and demos. |
| `launch.ts` | When unreleased products open and their coming soon words. |
| `live.ts` | Which part of a live film to loop. |
| `navigation.ts` | The navbar's tabs and links. |
| `pages/` | Each product page's films, links and icons. |
| `post-parts.ts` | A blog post's shape and helpers. |
| `posts.ts` | The blog posts, server only. |
| `posts.test.ts` | Checks posts stay out of client chunks. |
| `pricing.ts` | The three plans. |
| `privacy.ts` | The privacy policy's words. |
| `privacy.test.ts` | Checks the policy matches the product. |
| `products.ts` | Coere's three products. |
| `roles.ts` | Open roles for the careers page. |
| `seo.ts` | Search titles, descriptions and phrases per page. |
| `social.ts` | The company's social links. |
| `solves.ts` | What Coere solves, for the home page. |
