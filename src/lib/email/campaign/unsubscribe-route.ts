import { readUnsubscribeToken } from "./unsubscribe";
import { unsubscribePage, type UnsubscribeOutcome } from "./unsubscribe-page";

/**
 * GET and POST /api/email/unsubscribe?t=<token> (docs/admin.md, Emails),
 * with what they read handed in, so the tests drive both.
 *
 * - GET is the link a person presses. It checks the token and shows a small
 *   page with a Confirm unsubscribe button. It records nothing, so a mail
 *   scanner or a link preview that fetches every link unsubscribes nobody.
 * - POST records the unsubscribe. The page's button posts confirm=1 and
 *   gets the page saying it is done. A mail app's one click
 *   (List-Unsubscribe-Post: List-Unsubscribe=One-Click, RFC 8058) posts
 *   List-Unsubscribe=One-Click and gets a plain 200, with no page.
 *
 * The token is the address and the campaign, signed by the server and
 * compared in constant time (unsubscribe.ts), so only someone who got the
 * email can use it. A token that is not Coere's changes nothing.
 */

export interface UnsubscribeDeps {
  /** The server secret, or null when it is not set. */
  secret(): string | null;
  /** The per address limit on recording. */
  allowed(req: Request): Promise<boolean>;
  /** Records it: true when new, false when the address was already off the list. Throws when it could not be stored. */
  store(email: string, campaignId: string | null): Promise<boolean>;
  log(campaignId: string | null): Promise<void>;
}

const HEADERS = { "cache-control": "no-store", "x-robots-tag": "noindex, nofollow, noarchive", "referrer-policy": "no-referrer" };
/** The page loads nothing, runs nothing and posts only to this site. */
const PAGE_CSP = "default-src 'none'; style-src 'unsafe-inline'; img-src 'none'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'";
const MAX_BODY = 8192;

const statusOf = (o: UnsubscribeOutcome) => (o === "bad" ? 400 : o === "later" ? 503 : 200);

function page(outcome: UnsubscribeOutcome, email: string | null, action?: string): Response {
  return new Response(unsubscribePage(outcome, email, action), {
    status: statusOf(outcome),
    headers: { ...HEADERS, "content-type": "text/html; charset=utf-8", "content-security-policy": PAGE_CSP },
  });
}

export async function unsubscribeGet(req: Request, deps: UnsubscribeDeps): Promise<Response> {
  const secret = deps.secret();
  if (!secret) return page("later", null);
  const token = new URL(req.url).searchParams.get("t");
  const read = readUnsubscribeToken(secret, token);
  if (!read || !token) return page("bad", null);
  return page("confirm", read.email, `/api/email/unsubscribe?t=${encodeURIComponent(token)}`);
}

/** The fields a POST carries: the page's confirm, or the one click. A body that is not a form reads as empty. */
async function fieldsOf(req: Request): Promise<{ confirm: boolean }> {
  const length = Number(req.headers.get("content-length") ?? "0");
  if (length > MAX_BODY) return { confirm: false };
  try {
    const form = await req.formData();
    return { confirm: form.get("confirm") === "1" };
  } catch {
    return { confirm: false };
  }
}

export async function unsubscribePost(req: Request, deps: UnsubscribeDeps): Promise<Response> {
  const { confirm } = await fieldsOf(req);
  const outcome = await record(req, deps);
  if (confirm) return page(outcome.outcome, outcome.email);
  const status = statusOf(outcome.outcome);
  return new Response(status === 200 ? "Unsubscribed" : "Not changed", { status, headers: { ...HEADERS, "content-type": "text/plain; charset=utf-8" } });
}

async function record(req: Request, deps: UnsubscribeDeps): Promise<{ outcome: UnsubscribeOutcome; email: string | null }> {
  const secret = deps.secret();
  if (!secret) return { outcome: "later", email: null };
  const read = readUnsubscribeToken(secret, new URL(req.url).searchParams.get("t"));
  if (!read) return { outcome: "bad", email: null };
  if (!(await deps.allowed(req))) return { outcome: "later", email: null };
  let fresh: boolean;
  try {
    fresh = await deps.store(read.email, read.campaignId);
  } catch {
    return { outcome: "later", email: read.email };
  }
  if (fresh) await deps.log(read.campaignId);
  return { outcome: fresh ? "done" : "already", email: read.email };
}
