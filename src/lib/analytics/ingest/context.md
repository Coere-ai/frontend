# src/lib/analytics/ingest

Server checks on what the beacon sends.

| Name | What it does |
|---|---|
| `beacon-body.ts` | Reads the body as JSON within a size cap. |
| `beacon-body.test.ts` | Tests for the body cap. |
| `rate-limit.ts` | A per address budget for the beacon. |
| `rate-limit.test.ts` | Tests for the budget. |
| `validate.ts` | Checks each view and section reading. |
| `validate.test.ts` | Tests for the checks. |
