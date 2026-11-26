// The tracker's plumbing: consent, ids, framing, and the send itself.
//
// Nothing here runs before the visitor says yes to site statistics in the
// cookie banner: without that yes (or with Global Privacy Control or Do Not
// Track) no id is stored and nothing is sent. The gate lives here rather than
// in the tracker so every send passes it. After Accept, counting starts with
// the next page view.
//
// Everything here is best-effort. A tracking failure must never affect the
// page, so every call is wrapped and every failure is silent.

import { choiceFromCookieHeader, resolveConsent, signalsFromNavigator } from "@/lib/consent/consent";

const TRACK_URL = "/api/site/track";
/** Outside the films' wipe of every key that starts with "coere" (demos/stage/player.ts). */
const VISITOR_KEY = "site.vid";
/** The id before consent existed. Moved into site.vid once, or deleted. */
const LEGACY_VISITOR_KEY = "coere_vid";
/** A visitor id is replaced after 395 days, so no browser is followed for longer. */
export const VISITOR_ID_MAX_AGE_MS = 395 * 24 * 60 * 60 * 1000;

export function uuid(): string {
  try {
    if (typeof crypto !== "undefined" && crypto.randomUUID) {
      return crypto.randomUUID();
    }
  } catch {
    /* fall through */
  }
  return `v-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/** True when this visitor granted site statistics and the browser sends no refusal signal. */
export function analyticsGranted(now = Date.now()): boolean {
  try {
    if (typeof document === "undefined") return false;
    const nav = typeof navigator === "undefined" ? undefined : (navigator as Navigator & { globalPrivacyControl?: unknown });
    return resolveConsent(choiceFromCookieHeader(document.cookie, now), signalsFromNavigator(nav)).analytics;
  } catch {
    return false;
  }
}

/** Deletes the visitor id and its older form. Called when the visitor says no. */
export function forgetVisitor(): void {
  for (const key of [VISITOR_KEY, LEGACY_VISITOR_KEY]) {
    try {
      localStorage.removeItem(key);
    } catch {
      // Storage is off; there is nothing to delete.
    }
  }
}

/** The stored id, while it is younger than 395 days. */
function storedId(now: number): string | null {
  const raw = localStorage.getItem(VISITOR_KEY);
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as { id?: unknown; at?: unknown };
    if (typeof v.id !== "string" || !v.id || typeof v.at !== "number") return null;
    return now - v.at < VISITOR_ID_MAX_AGE_MS && v.at <= now + 60_000 ? v.id : null;
  } catch {
    return null;
  }
}

/** A random id kept in localStorage as site.vid, { id, at }. Its only job is
 *  to tell a returning browser from a new one. It is kept only with the
 *  visitor's yes to site statistics; without it each load gets an id kept
 *  nowhere, and any stored one is deleted. */
export function visitorId(now = Date.now()): string {
  if (!analyticsGranted(now)) {
    forgetVisitor();
    return uuid();
  }
  try {
    const existing = storedId(now);
    if (existing) return existing;
    const legacy = localStorage.getItem(LEGACY_VISITOR_KEY);
    const id = legacy && legacy.length <= 64 ? legacy : uuid();
    localStorage.setItem(VISITOR_KEY, JSON.stringify({ id, at: now }));
    localStorage.removeItem(LEGACY_VISITOR_KEY);
    return id;
  } catch {
    // Private mode, or storage disabled. A per-load id still records the visit;
    // it just cannot be recognised as a return.
    return uuid();
  }
}

/** True when this document is inside a frame.
 *
 *  The statistics dashboard previews the live pages in small frames. Those are
 *  the operator looking at their own site, not traffic, and counting them would
 *  make the dashboard change the numbers it is reporting. */
export function framed(): boolean {
  try {
    return window.self !== window.top;
  } catch {
    // A cross-origin parent throws on access, which itself means we are framed.
    return true;
  }
}

/** POST, or sendBeacon when the page is going away. Beacon is the only
 *  transport that survives an unload. */
export function send(body: Record<string, unknown>, beacon = false): void {
  if (!analyticsGranted()) return;
  const json = JSON.stringify(body);
  try {
    if (beacon && typeof navigator !== "undefined" && navigator.sendBeacon) {
      navigator.sendBeacon(TRACK_URL, new Blob([json], { type: "text/plain" }));
      return;
    }
    void fetch(TRACK_URL, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: json,
      keepalive: true,
    }).catch(() => {});
  } catch {
    /* tracking never throws into the page */
  }
}
