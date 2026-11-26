/**
 * The line /account shows when Download my data or Download memory file
 * makes no file (privacy/P2). The routes answer 401, 429 with retry-after,
 * 404 or 503 as JSON; a plain link would drop that and leave a failed
 * download in the browser's list with no word on the page.
 */

export type DownloadKind = "data" | "memory";
export type DownloadFailure = { status: number; retryAfter?: string | null } | "broken" | "offline";

const HOURLY: Record<DownloadKind, string> = { data: "five", memory: "twenty" };

export function downloadLine(kind: DownloadKind, failure: DownloadFailure): string {
  if (failure === "offline") return "Coere cannot reach coere.ai right now. Try again when you are back online.";
  if (failure === "broken") return "The download stopped before the end. Try again in a minute.";
  if (failure.status === 401) return "You were signed out. Reload the page to sign in again.";
  if (failure.status === 429) {
    const seconds = Number(failure.retryAfter);
    const wait = Number.isFinite(seconds) && seconds > 0 ? minutes(seconds) : null;
    return `You downloaded this ${HOURLY[kind]} times this hour. Try again ${wait ? `in ${wait}` : "later"}.`;
  }
  if (failure.status === 404 && kind === "memory") return "There is no memory copy on coere.ai.";
  return "coere.ai could not make the file just now. Try again in a minute.";
}

function minutes(seconds: number): string {
  const m = Math.max(1, Math.ceil(seconds / 60));
  return m === 1 ? "1 minute" : `${m} minutes`;
}
