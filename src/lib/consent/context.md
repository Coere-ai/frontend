# src/lib/consent

The visitor's cookie choice and every outside script that needs it.

| Name | What it does |
|---|---|
| `consent.ts` | Reads and writes the cookie choice. |
| `consent.test.ts` | Tests for the choice. |
| `registry.ts` | Every outside script the site may load and the purpose it needs. |
| `registry.test.ts` | Checks no outside script is loaded outside the registry. |
| `server.ts` | The choice as a request carries it, honouring privacy signals. |
