# src/lib/v1/anthropic

The Claude proxy: only the paths the extension uses pass, with Coere's key, worst case spend holds, metering and per account batches.

| Name | What it does |
|---|---|
| `answers.ts` | What the proxy does with each answer: meter, store or settle. |
| `batch-list.ts` | Lists the caller's own batches. |
| `batch-page.ts` | Paging rules for the batch list. |
| `batches.ts` | Keeps each batch to the account that made it. |
| `errors.ts` | Errors in Anthropic's own shape. |
| `forward.ts` | Sends one request upstream with Coere's key. |
| `headers.ts` | Which headers cross the proxy. |
| `params.ts` | Checks each request's params. |
| `paths.ts` | The allowed paths. |
| `prepare.ts` | Every check before a request is forwarded. |
| `prompt-shas.ts` | Hashes of the system prompts the extension may send. |
| `proxy.ts` | The proxy in the order its checks run. |
| `replay.ts` | Keyed message calls that can resume after a cut. |
| `results-stream.ts` | Passes batch results through while tallying usage. |
| `server-errors.ts` | Upstream errors about Coere's own account. |
| `upstream-cut.ts` | Ends a call that runs too long. |
| `usage.ts` | Reads usage from answers for metering. |
| `worst-case.ts` | The most a request can cost. |
| `*.test.ts` | Tests for the files beside them. |
