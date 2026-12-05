# src/app/[lang]/(site)

Route group for every public page. Each folder is one address on coere.ai; the page parts come from src/site.

| Name | What it does |
|---|---|
| `[...missing]/` | Catches unknown addresses so the 404 shows inside the site. |
| `about/` | The About page. |
| `account/` | The account page and its writes. |
| `ai-agent-memory/` | Guide page about memory for AI agents. |
| `blog/` | The blog and each post. |
| `careers/` | The job board and each role. |
| `chatgpt-to-claude-memory/` | Guide page about moving memory from ChatGPT to Claude. |
| `connect/` | Connects the extension to the account with a one time code. |
| `contact/` | The contact form on its own page. |
| `demo/` | The full product film. |
| `developers/` | The developer waitlist. |
| `goodbye/` | The page shown after the extension is removed, with a reason form. |
| `industries/` | The industries overview and each industry. |
| `install/` | Where Install buttons lead before the store listing. |
| `layout.tsx` | Wraps every page in the navbar, footer, tracker and contact layer. |
| `not-found.tsx` | The site's 404 page. |
| `page.tsx` | The home page. |
| `portable-ai-memory/` | Guide page about portable AI memory. |
| `pricing/` | The plans and their questions. |
| `privacy/` | The privacy policy. |
| `products/` | One page per product. |
| `request-access/` | Request access while Coere is invite only. |
| `reset-password/` | Reset a password with an emailed code. |
| `resources/` | The developer docs. |
| `sign-in/` | Sign in. |
| `sign-out/` | Sign out. |
| `sign-up/` | Make an account. |
| `start/` | Where Start for free leads. |
| `try-teams/` | Where Try it free for Teams leads. |
| `welcome/` | Invite landing pages at /welcome/<code>. |
