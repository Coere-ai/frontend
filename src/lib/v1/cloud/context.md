# src/lib/v1/cloud

The front door of thin v4's cloud routes (coere-v2 docs/design/v4-thin.md 7.1). It checks every `/api/v1/cloud/*` call, answers the rules and the frame sign in, and passes the rest to coere-v2's apps/cloud signed with the service credential.

| Name | What it does |
|---|---|
| `door.ts` | The checks in order, the ticket trade, the forward, the cloud's security events, and the one log line for a 503 when apps/cloud cannot be reached (no apps/cloud, a refused COERE_SERVICE_SECRET, a throw or a redirect). |
| `inproc.ts` | coere-v2's apps/cloud in this process: the vendored module's `dispatch` behind the in-process origin, and where a call goes. |
| `live.ts` | The door's real parts: the database, the limiter, the log and fetch. |
| `origin.ts` | apps/cloud's origin from COERE_CLOUD_ORIGIN. |
| `problems.ts` | The cloud's problem answers. |
| `reads.ts` | Which calls read a chat body, and the day's read marks behind cloud_bulk_read. |
| `routes.ts` | The site's copy of the cloud route table. |
| `rules-cache.ts` | The rules document held in memory for a minute. |
| `rules.ts` | Reads the rules' seq, minimum version and switches. |
| `tickets.ts` | The frame ticket, the session cookie and their hashes. |
| `*.test.ts` | Tests for the files beside them. |
