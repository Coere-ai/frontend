# src/lib/memory

Memory files on the server: opening and checking an uploaded .coere file, building its index, storing it, and merging members' parts into an organization's graph.

| Name | What it does |
|---|---|
| `build-index.ts` | Builds the small memory index the dashboard reads. |
| `coere-zip.ts` | Opens and checks a .coere zip. |
| `commit.ts` | Commits an uploaded memory file with its index and totals. |
| `counts.ts` | A memory file's counts from its manifest. |
| `fixture-zip.ts` | Test helper that zips the fixture memory folder. |
| `fixtures/` | A sample memory for the tests. |
| `index-types.ts` | The memory index's shapes. |
| `org-answer.ts` | The organization graph as one API answer within size limits. |
| `org-cut.ts` | Cuts an index down to some sections. |
| `org-index.ts` | Stores and reads the organization's shared graph. |
| `org-live.ts` | Who contributes to an organization's graph. |
| `org-merge.ts` | Merges members' parts into one graph. |
| `records.ts` | Reads a memory file's records. |
| `storage.ts` | The memory storage bucket. |
| `stored-sensitive.ts` | Whether a stored file holds anything sensitive. |
| `sweep-sensitive.ts` | Deploy sweep that rechecks stored files for sensitive sections. |
| `upload-rules.ts` | What may be uploaded and where staged files go. |
| `user-memory.ts` | A person's memory copy: digest, upload, download and delete. |
| `view.ts` | What a dashboard page sends the browser from an index. |
| `*.test.ts` | Tests for the files here, including hostile file checks. |
