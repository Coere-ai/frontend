# src/lib/dev-errors

Browser error reporting for the admin Dev page.

| Name | What it does |
|---|---|
| `ingest.ts` | Checks, scrubs, groups and limits reported errors on the server. |
| `ingest.test.ts` | Tests for the ingest. |
| `reporter.ts` | Hears errors and warnings on a page and sends them. |
| `reporter.test.ts` | Tests for the reporter. |
| `scrub.ts` | Removes personal data from an error, in the page and again on the server. |
| `scrub.test.ts` | Tests for the scrub. |
