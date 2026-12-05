import { extensionAllowed, parseExtensionIds } from "@/lib/connect/params";

import type { IdRules } from "./frame-id";

/**
 * Who may frame a page (coere-v2 docs/design/v4-thin.md 3.3). In thin v4 the
 * extension's own pages (console.html, popup.html, onboarding.html) frame
 * the site's `/dashboard` and `/welcome` with `?shell=ext` or
 * `?shell=popup`. Those answers, and only those, name Coere's extensions in
 * `frame-ancestors`: each id in COERE_EXTENSION_IDS. Outside production with
 * the list unset, any extension may, as /connect lets a developer's
 * unpacked build connect; in production an unset list lets none. Every
 * other private page keeps `frame-ancestors 'none'`, and the public pages
 * `'self'` (next.config.ts).
 *
 * Pure, so the proxy and the tests share it.
 */

/** The `shell` values the extension's frames load: its Console and onboarding pages, and its toolbar popup. */
export const SHELLS: ReadonlySet<string> = new Set(["ext", "popup"]);

const SHELL_PATH = /^\/dashboard(\/|$)|^\/welcome$/;

/**
 * The sources for `frame-ancestors` on a shell page, `'self'` first, or null
 * for any other request, which keeps its own policy.
 */
export function shellFrameAncestors(pathname: string, search: URLSearchParams, rules: IdRules): string[] | null {
  if (!SHELL_PATH.test(pathname)) return null;
  const shells = search.getAll("shell");
  if (shells.length !== 1 || !SHELLS.has(shells[0]!)) return null;
  const listed = parseExtensionIds(rules.ids);
  if (listed.length === 0) return rules.production ? ["'self'"] : ["'self'", "chrome-extension:"];
  const ids = listed.filter((id) => extensionAllowed(id, rules.ids, rules.production));
  return ["'self'", ...ids.map((id) => `chrome-extension://${id}`)];
}
