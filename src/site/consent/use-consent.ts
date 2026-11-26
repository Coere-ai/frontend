"use client";

import { useEffect, useSyncExternalStore } from "react";

import { forgetVisitor } from "@/lib/analytics/beacon/transport";
import {
  choiceFromCookieHeader,
  consentCookie,
  makeChoice,
  resolveConsent,
  signalsFromNavigator,
  type Consent,
  type Purpose,
} from "@/lib/consent/consent";

/**
 * The cookie choice in the browser: read from the coere_consent cookie and
 * the browser's own signals, written by the banner and the settings. Every
 * reader updates at once when the choice changes. The server render and the
 * first client render read null, so nothing that depends on the choice is
 * drawn before hydration and public pages stay static.
 */

const CHANGED = "coere:consent";
const OPEN_SETTINGS = "coere:cookie-settings";

function subscribe(onChange: () => void): () => void {
  window.addEventListener(CHANGED, onChange);
  // Another tab's choice shows when this one is looked at again.
  document.addEventListener("visibilitychange", onChange);
  return () => {
    window.removeEventListener(CHANGED, onChange);
    document.removeEventListener("visibilitychange", onChange);
  };
}

/** A string, so the snapshot compares by value. */
function snapshot(): string {
  const nav = navigator as Navigator & { globalPrivacyControl?: unknown };
  const signals = signalsFromNavigator(nav);
  const choice = choiceFromCookieHeader(document.cookie);
  return JSON.stringify(resolveConsent(choice, signals));
}

const serverSnapshot = () => "";

/** The visitor's consent, or null on the server and until the page has hydrated. */
export function useConsent(): Consent | null {
  const value = useSyncExternalStore(subscribe, snapshot, serverSnapshot);
  return value ? (JSON.parse(value) as Consent) : null;
}

/**
 * Stores a choice. Saying no to site statistics deletes the visitor id at
 * once; the visit already in progress sends nothing more.
 */
export function saveConsent(purposes: Record<Purpose, boolean>): void {
  document.cookie = consentCookie(makeChoice(purposes), { secure: location.protocol === "https:" });
  if (!purposes.analytics) forgetVisitor();
  window.dispatchEvent(new Event(CHANGED));
}

/** Opens the cookie settings from anywhere on the page: the footer, the privacy policy, /account. */
export function openCookieSettings(): void {
  window.dispatchEvent(new Event(OPEN_SETTINGS));
}

export function useOpenCookieSettings(open: () => void): void {
  useEffect(() => {
    window.addEventListener(OPEN_SETTINGS, open);
    return () => window.removeEventListener(OPEN_SETTINGS, open);
  }, [open]);
}
