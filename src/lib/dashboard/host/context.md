# src/lib/dashboard/host

The dashboard host page's logic: finding and framing the extension, and serving thin v4's web Console in its place.

| Name | What it does |
|---|---|
| `app-manifest.ts` | Reads which web build to load from apps/cloud's manifest, kept for 30 seconds. |
| `console-tab.ts` | Which Console section each dashboard address opens. |
| `find-extension.ts` | Finds Coere in this browser. |
| `frame-ancestors.ts` | Which extension pages may frame a shell page. |
| `frame-id.ts` | Which extension the dashboard may frame. |
| `page-account.ts` | The account a web Console page is for: the frame session's or the site's own. |
| `sign-out-message.ts` | The sign out message from the framed Console. |
| `web-console.ts` | Which requests get thin v4's web Console, and its host document. |
| `*.test.ts` | Tests for the files beside them. |
