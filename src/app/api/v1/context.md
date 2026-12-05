# src/app/api/v1

The API the extension and apps call with a device token. The account routes the web Console calls also take a page session (`src/lib/v1/page-auth.ts`).

| Name | What it does |
|---|---|
| `account/` | The account, deleting it and memory backup switches. |
| `ai-gate.test.ts` | Checks only the allowed routes can reach an AI provider. |
| `anthropic/` | The extension's Claude calls through Coere's key. |
| `auth/` | Trading a connect code for a token, and revoking one. |
| `cloud/` | The front door of thin v4's cloud routes. |
| `devices/` | The caller's connected browsers. |
| `events/` | Feature count batches from the extension. |
| `install/` | The anonymous install ping. |
| `jev/` | The extension's Jev calls through Coere's key. |
| `memory/` | Uploading, committing, downloading and deleting the memory file. |
| `org/` | The caller's organization, its pages, graph and actions. |
| `page-gate.test.ts` | Checks the page session the web Console's account rows call with: a frame's cookie from this site only. |
| `settings/` | The synced settings. |
| `service-gate.test.ts` | Checks the service credential thin v4's cloud calls the AI routes with. |
