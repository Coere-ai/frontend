import { consoleTabFor } from "./console-tab";
import { SHELLS } from "./frame-ancestors";

/**
 * Thin v4's Console on the site itself (coere-v2 docs/design/v4-thin.md
 * 3.1, 3.2). The Console, onboarding and the toolbar popup are built for
 * the web from the extension's own sources (coere-v2 `apps/cloud/web`) and
 * served by apps/cloud under `/app-assets/<hash>/`. A host document names
 * the entry script and what only the site knows: the extension ids the
 * page may talk to and the account signed in.
 *
 * Which requests get it:
 *
 * - a thin v4 shell's frame (`?shell=ext` or `?shell=popup`), always:
 *   the extension frames the site, never the other way round;
 * - `/dashboard/popup`, always: it exists for the popup's frame alone;
 * - every other `/dashboard` and `/welcome` address only while
 *   COERE_WEB_CONSOLE is `1`. Until then a tab keeps framing the
 *   extension's own Console (docs/accounts.md 7), which today's v4
 *   builds need. Phase 3 of the thin design turns it on.
 *
 * The proxy rewrites those requests to the host route below
 * WEB_CONSOLE_PATH, so the document is the bare page the web build was
 * made for: no site style sheet, no site script, the nonce policy only.
 * Pure, so the proxy, the route and the tests share it.
 */

export const WEB_CONSOLE_PATH = "/web-console";

export type HostPage = "dashboard" | "popup" | "welcome";

const HOST_PATH = /^\/dashboard(\/|$)|^\/welcome$/;

/** The shell a request names, when it names exactly one the site knows. */
export function shellOf(search: URLSearchParams): "ext" | "popup" | null {
  const shells = search.getAll("shell");
  return shells.length === 1 && SHELLS.has(shells[0]!) ? (shells[0] as "ext" | "popup") : null;
}

/** True when COERE_WEB_CONSOLE turns the web Console on for every tab. */
export const webConsoleOn = (env: Readonly<Record<string, string | undefined>> = process.env): boolean => env.COERE_WEB_CONSOLE?.trim() === "1";

/** True when this request to a host path gets the web Console. */
export function servesWebConsole(pathname: string, search: URLSearchParams, env: Readonly<Record<string, string | undefined>> = process.env): boolean {
  if (!HOST_PATH.test(pathname)) return false;
  if (pathname === "/dashboard/popup") return true;
  return shellOf(search) !== null || webConsoleOn(env);
}

/** Which page an address is, or null for one the dashboard does not have. `path` is the site's own path. */
export function hostPageOf(path: string): HostPage | null {
  if (path === "/welcome") return "welcome";
  if (path === "/dashboard/popup") return "popup";
  if (path !== "/dashboard" && !path.startsWith("/dashboard/")) return null;
  const section = path.slice("/dashboard".length).split("/").filter(Boolean);
  return consoleTabFor(section) ? "dashboard" : null;
}

const TITLES: Readonly<Record<HostPage, string>> = { dashboard: "Dashboard", popup: "Coere", welcome: "Welcome" };

export interface HostAccount {
  userId: string;
  email: string;
  username: string | null;
  /** The profile picture, or null for the initials. */
  avatarUrl?: string | null;
}

const escape = (s: string): string => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/**
 * The host document: the mount element with `data-extensions` and
 * `data-account` (`{ userId, email, username, avatarUrl }`, no token), and the entry
 * as a module script with the request's nonce, which `strict-dynamic`
 * then lets load the build's chunks. A frame's first request may carry no
 * session yet; its account is then null and the page reads it once it has
 * traded its ticket.
 */
export function hostDocument(o: { page: HostPage; script: string; candidates: readonly string[]; account: HostAccount | null; nonce: string }): string {
  const account = o.account ? JSON.stringify({ userId: o.account.userId, email: o.account.email, username: o.account.username, avatarUrl: o.account.avatarUrl ?? null }) : "null";
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="robots" content="noindex, nofollow" />
    <title>${TITLES[o.page]}</title>
  </head>
  <body>
    <div id="app" data-extensions="${escape(o.candidates.join(","))}" data-account="${escape(account)}"></div>
    <script type="module" nonce="${escape(o.nonce)}" src="${escape(o.script)}"></script>
  </body>
</html>
`;
}

/** The plain page when the web build cannot be found: the Console's own line for coere.ai out of reach. */
export function unavailableDocument(): string {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="robots" content="noindex, nofollow" />
    <title>Coere</title>
  </head>
  <body>
    <p role="status">Coere cannot reach coere.ai right now. It picks up by itself.</p>
  </body>
</html>
`;
}
