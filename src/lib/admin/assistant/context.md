# src/lib/admin/assistant

The admin AI assistant's server side. Reads run through the panel's own readers; changes only happen after the admin approves a card.

| Name | What it does |
|---|---|
| `deps.ts` | The Email page readers the email tools use. |
| `email-tools.ts` | Email tools: read templates, count an audience, propose a save or send. |
| `fixtures.ts` | Stand in data for the assistant's tests. |
| `handler.ts` | The assistant route's checks in order. |
| `loop.ts` | One turn: streams the answer and runs tool calls. |
| `messages.ts` | Checks the conversation the browser posts. |
| `model.ts` | The model and request limits. |
| `prompt.ts` | The system prompt, with every page of the panel. |
| `protocol.ts` | What passes between the sidebar and the route. |
| `redact.ts` | Removes secrets and personal links before the model sees a tool answer. |
| `spend-ledger.ts` | The assistant's spend rules. |
| `spend.ts` | Records the assistant's AI spend. |
| `tools.ts` | The tools the model may call and how each is checked. |
| `*.test.ts` | Tests for the files beside them. |
