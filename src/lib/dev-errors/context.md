# src/lib/dev-errors

Browser and server error reporting for the admin Dev page.

| Name | What it does |
|---|---|
| `ingest.ts` | Checks, scrubs, groups and limits reported errors on the server. |
| `ingest.test.ts` | Tests for the ingest. |
| `reporter.ts` | Hears errors and warnings on a page and sends them. |
| `reporter.test.ts` | Tests for the reporter. |
| `scrub.ts` | Removes personal data from an error, in the page and again on the server, and names a failed API call. |
| `server.ts` | Writes the server's own errors, scrubbed and folded, with source server. |
| `server.test.ts` | Tests for the server recorder and the failed call line. |
| `scrub.test.ts` | Tests for the scrub. |
