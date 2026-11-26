import { choiceFromCookieHeader, resolveConsent, signalsFromHeaders, type Consent } from "./consent";

/**
 * The visitor's choice as a request carries it: the coere_consent cookie,
 * overruled by Sec-GPC: 1 or DNT: 1. Route Handlers read it from the
 * request they are given, so no public page reads cookies() and every
 * public page stays static.
 */
export function consentFromRequest(req: Request, now = Date.now()): Consent {
  return resolveConsent(choiceFromCookieHeader(req.headers.get("cookie"), now), signalsFromHeaders(req.headers));
}

/** True only when this request's visitor granted site statistics and sends no refusal signal. */
export function analyticsAllowed(req: Request, now = Date.now()): boolean {
  return consentFromRequest(req, now).analytics;
}
