# src/lib/v1

The server side of the v1 API the extension calls: token checks, limits, spend, metering and the shapes each route answers.

| Name | What it does |
|---|---|
| `account-body.ts` | Builds the account answer. |
| `account.ts` | Reads everything the account answer needs. |
| `anthropic/` | The Claude proxy's checks, forwarding, metering and batches. |
| `body.ts` | Reads a request body under a cap. |
| `cloud/` | The front door of thin v4's cloud routes: auth, limits, switches, the frame sign in and the forward. |
| `developer.ts` | Whether the account is a developer account. |
| `device-auth.ts` | Checks the bearer token and returns the account and its limits. |
| `devices-body.ts` | Builds the devices answer. |
| `events.ts` | Checks feature count batches. |
| `exchange.ts` | Trades a connect code for a device token. |
| `full-reset-state.ts` | An account's full reset state, and whether a backup waits for a reset. |
| `gate-types.ts` | Why the gate refused a request. |
| `gate.ts` | The checks every bearer route makes first. |
| `hold-rules.ts` | The numbers for spend reservations. |
| `http.ts` | The answers every v1 route gives. |
| `jev-rules.ts` | Checks and usage reading for the Jev proxy. |
| `lanes.ts` | Which per minute bucket a call counts against. |
| `limit-marker.ts` | Says which system refused a call. |
| `limiter.ts` | A per minute window per key, in memory. |
| `memory-reset-state.ts` | An account's memory reset state. |
| `meter.ts` | Records usage for each metered answer. |
| `org-page.ts` | Builds the organization page answer. |
| `outcome-answer.ts` | An organization action's outcome as an answer. |
| `page-auth.ts` | The page session for the account routes: a thin v4 frame's cookie or the site's session, from this site's pages only. |
| `prices.ts` | What a Claude or Jev call costs. |
| `refusals.ts` | Gate refusals in each route family's shape. |
| `service-account.ts` | The gate's service path: the cloud acting for an account. |
| `service-auth.ts` | Checks the service credential thin v4's cloud signs a build's AI calls with, and says in words why a secret is refused. |
| `share-usage.ts` | Whether the person shares usage statistics. |
| `spend-holds.ts` | Spend reservations before a call is forwarded. |
| `spend.ts` | Which spend limit, if any, stops a call. |
| `token-request.ts` | Checks the token exchange body. |
| `token.ts` | Makes and hashes device tokens. |
| `web-only.ts` | What a device token may not do. |
| `*.test.ts` | Tests for the files beside them. |
