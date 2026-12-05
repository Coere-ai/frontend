# src/lib/connect

Linking the Coere extension to an account, and talking to the extension from the site.

| Name | What it does |
|---|---|
| `auto.ts` | Whether /connect may connect without a press. |
| `bridge.ts` | Messages between site pages and the extension. |
| `code.ts` | Makes and hashes connect codes. |
| `device-name.ts` | A short name for this browser. |
| `extension-sign-out.ts` | Tells the extension when the site signs out. |
| `intent-cookie.ts` | Sets and clears the connect mark cookie. |
| `intent.ts` | The mark that the person signed in on the way to /connect. |
| `loaded-path.ts` | Where the page was first loaded, for the extension's sender check. |
| `params.ts` | Checks on the address the extension opened. |
| `store-code.ts` | Stores a new connect code with limits. |
| `tried.ts` | Remembers which request this tab already connected. |
| `*.test.ts` | Tests for the files beside them. |
