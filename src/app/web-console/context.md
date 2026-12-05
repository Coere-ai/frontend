# src/app/web-console

Thin v4's web Console host (coere-v2 docs/design/v4-thin.md 3.2). The proxy rewrites a `/dashboard` or `/welcome` address that gets the web Console here, with the nonce policy, and answers this path 404 when asked for by name.

| Name | What it does |
|---|---|
| `[[...path]]/` | The host document for every dashboard section, the popup and welcome. |
