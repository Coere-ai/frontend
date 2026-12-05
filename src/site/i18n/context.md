# src/site/i18n

Translations: the languages, the routing from addresses to languages, and the messages each page reads.

| Name | What it does |
|---|---|
| `client.tsx` | Hands the language and messages to client components. |
| `english-only.tsx` | Marks a page whose words are still English everywhere. |
| `link.tsx` | A link that keeps the reader in their language. |
| `locales.ts` | The site's languages. |
| `messages.test.ts` | Checks every language matches English key for key. |
| `messages/` | The words of every page in every language. |
| `routing.ts` | How addresses map onto app/[lang], for next.config.ts. |
| `routing.test.ts` | Tests for the routing. |
| `server.ts` | The page's language on the server. |
| `types.ts` | The shape every language's messages must have. |
