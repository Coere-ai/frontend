import type { Consent, Purpose } from "./consent";

/**
 * Every script coere.ai may load from another host, with the purpose that
 * must be granted first. A script from another host anywhere else in the code
 * fails registry.test.ts, which stands in for a script-src policy on the
 * public pages (one there would need unsafe-inline or hashes on static
 * pages). Add a row here, a row to src/site/content/cookies.ts, and a switch
 * in the cookie settings for its purpose, or the script does not ship.
 */
export const THIRD_PARTY_SCRIPTS = {
  /** The booking calendar in Book a demo. Cal.com sets its own cookies and receives the visitor's IP address. */
  cal: {
    name: "Cal.com",
    purpose: "booking",
    src: "https://app.cal.com/embed/embed.js",
    origin: "https://app.cal.com",
  },
} as const satisfies Record<string, { name: string; purpose: Purpose; src: string; origin: string }>;

export type ThirdPartyScript = keyof typeof THIRD_PARTY_SCRIPTS;

/** The script's address once its purpose is granted, else null. */
export function scriptSrc(id: ThirdPartyScript, granted: Pick<Consent, Purpose>): string | null {
  const entry = THIRD_PARTY_SCRIPTS[id];
  return granted[entry.purpose] ? entry.src : null;
}
