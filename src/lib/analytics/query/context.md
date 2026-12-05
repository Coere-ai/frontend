# src/lib/analytics/query

Reads analytics rows for a window and rolls them up for the dashboard.

| Name | What it does |
|---|---|
| `content.ts` | One row per page, most viewed first. |
| `content.test.ts` | Tests for the page rows. |
| `fetch.ts` | Pages through rows rather than truncating. |
| `index.ts` | Reads the window and builds everything the panel shows. |
| `paging.ts` | Pages a window newest first so caps drop the oldest rows. |
| `paging.test.ts` | Tests for paging. |
| `rollups.ts` | Headline numbers for a set of visits. |
| `rollups.test.ts` | Tests from tracker to stored rows to rollups. |
| `rows.ts` | The stored row shapes. |
| `sections.ts` | Rolls up section reading by page. |
| `sections.test.ts` | Tests for section rollups. |
| `stats.ts` | Small number helpers. |
| `timeline.ts` | Views over time in the viewer's zone. |
| `timeline.test.ts` | Tests for the timeline across clock changes. |
