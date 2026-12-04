import { installReporter } from "@/lib/dev-errors/reporter";

// Runs on every page of coere.ai before React hydrates, signed in or not:
// the browser error reporter behind the admin Dev page (docs/admin.md, Dev;
// docs/security.md 17). It scrubs each error, warning and rejection before
// it leaves, and sends a small batch to the site's own /api/dev-errors with
// sendBeacon, or a keepalive fetch where that is missing. A visitor who is
// signed in sends their session cookie with it, as any request to the site
// does; nobody else is identified.

const ENDPOINT = "/api/dev-errors";

function send(body: string): boolean {
  const blob = new Blob([body], { type: "application/json" });
  if (typeof navigator.sendBeacon === "function" && navigator.sendBeacon(ENDPOINT, blob)) return true;
  void fetch(ENDPOINT, { method: "POST", body, keepalive: true, credentials: "same-origin", headers: { "content-type": "application/json" } }).catch(() => undefined);
  return true;
}

try {
  installReporter({
    scope: window,
    source: "site",
    page: () => location.pathname,
    app: process.env.NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA?.slice(0, 7) || null,
    send,
  });
} catch {
  // The reporter must never stop a page from loading.
}
