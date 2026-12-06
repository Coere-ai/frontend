import { installReporter } from "@/lib/dev-errors/reporter";
import { httpLine, reportedFailure } from "@/lib/dev-errors/scrub";

// Runs on every page of coere.ai before React hydrates, signed in or not:
// the browser error reporter behind the admin Dev page (docs/admin.md, Dev;
// docs/security.md 17). It scrubs each error, warning and rejection before
// it leaves, and sends a small batch to the site's own /api/dev-errors with
// sendBeacon, or a keepalive fetch where that is missing. A visitor who is
// signed in sends their session cookie with it, as any request to the site
// does; nobody else is identified. A call to one of the site's own /api/
// routes that answers 5xx is reported too, by method, route and status.

const ENDPOINT = "/api/dev-errors";

function send(body: string): boolean {
  const blob = new Blob([body], { type: "application/json" });
  if (typeof navigator.sendBeacon === "function" && navigator.sendBeacon(ENDPOINT, blob)) return true;
  void fetch(ENDPOINT, { method: "POST", body, keepalive: true, credentials: "same-origin", headers: { "content-type": "application/json" } }).catch(() => undefined);
  return true;
}

/**
 * The site's own fetch, so a call to one of its /api/ routes that answers
 * 5xx is an error on the Dev page: "POST /api/v1/cloud/app/call 503", the
 * route without its query and ids, grouped by route and status. Only this
 * site's pages run this file; the answer is passed on untouched.
 */
function reportFailedCalls(note: (message: string) => void): void {
  const original = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    const res = await original(input, init);
    try {
      const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url, location.href);
      const method = init?.method ?? (input instanceof Request ? input.method : "GET");
      if (url.origin === location.origin && reportedFailure(url.pathname, res.status)) note(httpLine(method, url.pathname, res.status));
    } catch {
      // Reporting never fails a call.
    }
    return res;
  };
}

try {
  const reporter = installReporter({
    scope: window,
    source: "site",
    page: () => location.pathname,
    app: process.env.NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA?.slice(0, 7) || null,
    send,
  });
  reportFailedCalls((message) => reporter.note("error", message, null));
} catch {
  // The reporter must never stop a page from loading.
}
