# src/lib/admin/db

The Database page's server side: the schema read from the database's own API description, the table browser's reads and its checked writes.

| Name | What it does |
|---|---|
| `fixtures/` | A recorded API description for the tests. |
| `openapi.ts` | Reads tables and columns from the API description. |
| `policy.ts` | What the table browser may show and change. |
| `rows-query.ts` | Checks and shapes a rows query. |
| `rows-read.ts` | Reads a page of rows or one row. |
| `schema-read.ts` | Reads the schema the map and writes use. |
| `schema.test.ts` | Tests for the schema read. |
| `types.ts` | Shapes the map, browser and routes share. |
| `values.ts` | Turns a sent value into one the database takes. |
| `write-live.ts` | Runs writes against the real database. |
| `write-plan.ts` | Checks a write against the schema and plans it. |
| `write-run.ts` | Runs a planned write and logs it. |
| `write.test.ts` | Tests for planning and running writes. |
