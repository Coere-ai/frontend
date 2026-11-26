/**
 * The visitor's cookie choice, as plain functions with no browser or server
 * imports, so the banner, the analytics transport and /api/site/track all
 * read it the same way.
 *
 * The choice lives in the necessary cookie `coere_consent`: a version, the
 * two optional purposes (site statistics and the Cal.com booking calendar)
 * as 0 or 1, and the time it was made in epoch seconds, joined by dots
 * ("1.1.0.1764158400"). It lasts 180 days, then the banner asks again. The
 * page writes it, since the banner is a Client Component, and the server
 * reads it from the Cookie header. The cookie itself is the record of the
 * choice (GDPR Art 7(1)): what was chosen, under which version of the
 * banner, and when.
 *
 * Global Privacy Control and Do Not Track are a refusal of everything
 * optional. They win over a stored yes, and need no banner.
 */

export const CONSENT_COOKIE = "coere_consent";

/** Raise this when the purposes change, so every visitor is asked again. */
export const CONSENT_VERSION = 1;

/** 180 days. */
export const CONSENT_MAX_AGE_SECONDS = 180 * 24 * 60 * 60;

/** The optional purposes. Everything else the site stores is necessary. */
export type Purpose = "analytics" | "booking";

export type Choice = {
  version: typeof CONSENT_VERSION;
  analytics: boolean;
  booking: boolean;
  /** When it was made, epoch seconds. */
  at: number;
};

export type Signals = { gpc: boolean; dnt: boolean };

export type Consent = {
  /** True once there is a choice or a browser signal: no banner. */
  decided: boolean;
  /** The browser signal that refuses everything optional, if any. */
  signal: "gpc" | "dnt" | null;
  analytics: boolean;
  booking: boolean;
  /** The stored choice, whatever the signal says. */
  choice: Choice | null;
};

/** A clock skew allowance: a choice made a little in the future is kept, one far ahead is forged. */
const FUTURE_SLACK_SECONDS = 10 * 60;

export function makeChoice(purposes: Record<Purpose, boolean>, now = Date.now()): Choice {
  return { version: CONSENT_VERSION, analytics: purposes.analytics, booking: purposes.booking, at: Math.floor(now / 1000) };
}

/** Every optional purpose off: Reject all, or a withdrawal. */
export function withdrawn(now = Date.now()): Choice {
  return makeChoice({ analytics: false, booking: false }, now);
}

export function serializeChoice(c: Choice): string {
  return `${c.version}.${c.analytics ? 1 : 0}.${c.booking ? 1 : 0}.${c.at}`;
}

/** The choice a cookie value holds, or null for a malformed, older or expired one. */
export function parseChoice(value: string | null | undefined, now = Date.now()): Choice | null {
  if (!value) return null;
  const m = /^(\d{1,3})\.([01])\.([01])\.(\d{1,12})$/.exec(value);
  if (!m || Number(m[1]) !== CONSENT_VERSION) return null;
  const at = Number(m[4]);
  const nowSeconds = Math.floor(now / 1000);
  if (at > nowSeconds + FUTURE_SLACK_SECONDS || nowSeconds - at > CONSENT_MAX_AGE_SECONDS) return null;
  return { version: CONSENT_VERSION, analytics: m[2] === "1", booking: m[3] === "1", at };
}

/** One cookie's value from a Cookie header or document.cookie, or null. */
export function readCookie(header: string | null | undefined, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(";")) {
    const eq = part.indexOf("=");
    if (eq < 0) continue;
    if (part.slice(0, eq).trim() === name) return part.slice(eq + 1).trim();
  }
  return null;
}

export function choiceFromCookieHeader(header: string | null | undefined, now = Date.now()): Choice | null {
  return parseChoice(readCookie(header, CONSENT_COOKIE), now);
}

/** The string to write to document.cookie. Readable by the page, so not HttpOnly. */
export function consentCookie(c: Choice, { secure }: { secure: boolean }): string {
  return `${CONSENT_COOKIE}=${serializeChoice(c)}; Path=/; Max-Age=${CONSENT_MAX_AGE_SECONDS}; SameSite=Lax${secure ? "; Secure" : ""}`;
}

export function clearConsentCookie({ secure }: { secure: boolean }): string {
  return `${CONSENT_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax${secure ? "; Secure" : ""}`;
}

/** What the browser itself says: navigator.globalPrivacyControl and doNotTrack. */
export function signalsFromNavigator(nav: { globalPrivacyControl?: unknown; doNotTrack?: unknown } | undefined | null): Signals {
  return { gpc: nav?.globalPrivacyControl === true, dnt: nav?.doNotTrack === "1" };
}

/** The same signals as request headers: Sec-GPC: 1 and DNT: 1. */
export function signalsFromHeaders(headers: Headers): Signals {
  return { gpc: headers.get("sec-gpc")?.trim() === "1", dnt: headers.get("dnt")?.trim() === "1" };
}

/** What may run now: the stored choice, overruled by any browser signal. */
export function resolveConsent(choice: Choice | null, signals: Signals): Consent {
  const signal = signals.gpc ? "gpc" : signals.dnt ? "dnt" : null;
  if (signal) return { decided: true, signal, analytics: false, booking: false, choice };
  return { decided: choice !== null, signal: null, analytics: choice?.analytics ?? false, booking: choice?.booking ?? false, choice };
}
