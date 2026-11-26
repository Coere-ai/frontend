import assert from "node:assert/strict";
import { test } from "node:test";

import {
  CONSENT_COOKIE,
  CONSENT_MAX_AGE_SECONDS,
  CONSENT_VERSION,
  choiceFromCookieHeader,
  clearConsentCookie,
  consentCookie,
  makeChoice,
  parseChoice,
  readCookie,
  resolveConsent,
  serializeChoice,
  signalsFromHeaders,
  signalsFromNavigator,
  withdrawn,
} from "./consent";

const NOW = Date.UTC(2026, 10, 26, 12, 0, 0);
const DAY = 24 * 60 * 60 * 1000;
const NONE = { gpc: false, dnt: false };

test("a choice survives serialize and parse", () => {
  const choice = makeChoice({ analytics: true, booking: false }, NOW);
  assert.deepEqual(choice, { version: CONSENT_VERSION, analytics: true, booking: false, at: NOW / 1000 });
  const value = serializeChoice(choice);
  assert.equal(value, `${CONSENT_VERSION}.1.0.${NOW / 1000}`);
  assert.deepEqual(parseChoice(value, NOW), choice);
  assert.deepEqual(parseChoice(serializeChoice(makeChoice({ analytics: false, booking: true }, NOW)), NOW), {
    version: CONSENT_VERSION,
    analytics: false,
    booking: true,
    at: NOW / 1000,
  });
});

test("a malformed value or an old version means no choice", () => {
  for (const bad of [null, undefined, "", "1", "1.1.0", "1.2.0.1764158400", "1.1.x.1764158400", "x.1.0.1764158400", "1.1.0.abc", "1.1.0.-5", "1.1.0.1764158400.9", "1.1.0.1764158400;", " 1.1.0.1764158400"]) {
    assert.equal(parseChoice(bad, NOW), null, String(bad));
  }
  assert.equal(parseChoice(`0.1.1.${NOW / 1000}`, NOW), null, "an older version asks again");
  assert.equal(parseChoice(`${CONSENT_VERSION + 1}.1.1.${NOW / 1000}`, NOW), null, "an unknown version asks again");
  assert.equal(parseChoice(`${CONSENT_VERSION}.1.1.${NOW / 1000 + 3600}`, NOW), null, "a time far in the future is forged");
});

test("a choice lasts 180 days, then the banner asks again", () => {
  assert.equal(CONSENT_MAX_AGE_SECONDS, 180 * 24 * 60 * 60);
  const value = serializeChoice(makeChoice({ analytics: true, booking: true }, NOW));
  assert.notEqual(parseChoice(value, NOW + 179 * DAY), null);
  assert.equal(parseChoice(value, NOW + 181 * DAY), null);
  const cookie = consentCookie(makeChoice({ analytics: true, booking: false }, NOW), { secure: true });
  assert.equal(cookie, `${CONSENT_COOKIE}=1.1.0.${NOW / 1000}; Path=/; Max-Age=${CONSENT_MAX_AGE_SECONDS}; SameSite=Lax; Secure`);
  assert.doesNotMatch(consentCookie(makeChoice({ analytics: true, booking: false }, NOW), { secure: false }), /Secure/);
  assert.match(clearConsentCookie({ secure: true }), /^coere_consent=; Path=\/; Max-Age=0; SameSite=Lax; Secure$/);
});

test("the cookie is read from a Cookie header or document.cookie", () => {
  const value = serializeChoice(makeChoice({ analytics: true, booking: false }, NOW));
  const header = `coere_signed_in=1; ${CONSENT_COOKIE}=${value}; sb-x-auth-token=abc`;
  assert.equal(readCookie(header, CONSENT_COOKIE), value);
  assert.equal(readCookie("xcoere_consent=1.1.1.1", CONSENT_COOKIE), null);
  assert.equal(readCookie(null, CONSENT_COOKIE), null);
  assert.deepEqual(choiceFromCookieHeader(header, NOW)?.analytics, true);
  assert.equal(choiceFromCookieHeader("", NOW), null);
});

test("no choice means nothing optional and the banner shows", () => {
  const c = resolveConsent(null, NONE);
  assert.deepEqual({ decided: c.decided, analytics: c.analytics, booking: c.booking, signal: c.signal }, { decided: false, analytics: false, booking: false, signal: null });
});

test("a stored choice is honoured", () => {
  const c = resolveConsent(makeChoice({ analytics: true, booking: false }, NOW), NONE);
  assert.equal(c.decided, true);
  assert.equal(c.analytics, true);
  assert.equal(c.booking, false);
});

test("Global Privacy Control and Do Not Track refuse everything optional and need no banner", () => {
  const granted = makeChoice({ analytics: true, booking: true }, NOW);
  for (const [signals, name] of [[{ gpc: true, dnt: false }, "gpc"], [{ gpc: false, dnt: true }, "dnt"], [{ gpc: true, dnt: true }, "gpc"]] as const) {
    for (const choice of [null, granted]) {
      const c = resolveConsent(choice, signals);
      assert.equal(c.decided, true, "no banner");
      assert.equal(c.analytics, false);
      assert.equal(c.booking, false);
      assert.equal(c.signal, name);
    }
  }
});

test("the signals are read from the browser and from request headers", () => {
  assert.deepEqual(signalsFromNavigator({ globalPrivacyControl: true }), { gpc: true, dnt: false });
  assert.deepEqual(signalsFromNavigator({ doNotTrack: "1" }), { gpc: false, dnt: true });
  assert.deepEqual(signalsFromNavigator({ doNotTrack: "0", globalPrivacyControl: false }), NONE);
  assert.deepEqual(signalsFromNavigator({ doNotTrack: "unspecified" }), NONE);
  assert.deepEqual(signalsFromNavigator(undefined), NONE);
  assert.deepEqual(signalsFromHeaders(new Headers({ "sec-gpc": "1" })), { gpc: true, dnt: false });
  assert.deepEqual(signalsFromHeaders(new Headers({ dnt: "1" })), { gpc: false, dnt: true });
  assert.deepEqual(signalsFromHeaders(new Headers({ "sec-gpc": "0", dnt: "0" })), NONE);
});

test("withdrawing turns every optional purpose off and is itself a choice", () => {
  const w = withdrawn(NOW);
  assert.deepEqual(w, { version: CONSENT_VERSION, analytics: false, booking: false, at: NOW / 1000 });
  const c = resolveConsent(parseChoice(serializeChoice(w), NOW), NONE);
  assert.equal(c.decided, true);
  assert.equal(c.analytics, false);
  assert.equal(c.booking, false);
});
