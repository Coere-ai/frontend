# src/lib/email/campaign

Email campaigns from the admin Email page.

| Name | What it does |
|---|---|
| `addresses.ts` | Every link and image address in an email's HTML. |
| `audience.ts` | Who a campaign goes to. |
| `built-in.ts` | The site's own emails, shown read only beside the admin's templates. |
| `campaign.test.ts` | Tests for campaigns, from templates to unsubscribe. |
| `images.ts` | The email image bank served from public/email. |
| `input.ts` | Checks a template from the editor or the assistant. |
| `outbound-load.ts` | Loads the Outbound view: sent emails and newest campaigns. |
| `outbound.ts` | Words and filters for the Outbound view. |
| `plain-text.ts` | Makes the plain text part from the HTML. |
| `prompt.ts` | The prompt the admin copies to have an AI write an email. |
| `render.ts` | Turns a template into one person's email. |
| `sanitize.ts` | Cleans template HTML before storing and sending. |
| `sending.ts` | Sends a campaign a chunk at a time. |
| `server.ts` | The database and provider side of campaigns. |
| `starters.ts` | Templates to start from, in Coere's look. |
| `studio.ts` | What the Templates and Send tabs need from the server. |
| `unsubscribe-page.ts` | The small unsubscribe page. |
| `unsubscribe-route.ts` | The unsubscribe route's logic. |
| `unsubscribe.ts` | Makes and checks signed unsubscribe links. |
| `variables.ts` | The variables a template may use. |
