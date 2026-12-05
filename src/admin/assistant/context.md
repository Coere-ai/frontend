# src/admin/assistant

The admin AI assistant, a sidebar on every admin page that answers questions and proposes changes for approval.

| Name | What it does |
|---|---|
| `assistant-panel.tsx` | The sidebar: conversation, streamed answers and approval cards. |
| `assistant-space.tsx` | Makes room for the sidebar on wide screens. |
| `markdown.tsx` | Draws answers as safe Markdown, with links into the panel. |
| `run-approved.ts` | Runs an approved change through the panel's own server actions. |
| `store.ts` | The sidebar's state and conversation for the page session. |
| `store.test.ts` | Tests for the assistant state and streaming. |
