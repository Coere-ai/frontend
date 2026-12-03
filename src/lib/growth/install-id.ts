/**
 * The extension's install id (docs/accounts.md 2): a lowercase UUIDv7 made
 * on install, whose first 48 bits are the millisecond it was made. The site
 * reads that time to tell a fresh id from an old one it never heard of.
 */

export const INSTALL_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/** The millisecond a well formed id was made. */
export function installIdAt(id: string): number {
  return parseInt(id.slice(0, 8) + id.slice(9, 13), 16);
}

export function parseInstallId(raw: unknown): { id: string; at: number } | null {
  if (typeof raw !== "string" || !INSTALL_ID.test(raw)) return null;
  return { id: raw, at: installIdAt(raw) };
}

const DAY = 24 * 3_600_000;

/**
 * How far ahead of this server's clock an id's time may be: a day. A
 * computer whose clock runs fast makes ids from the future, and refusing
 * them would lock that person out of sign up for good.
 */
export const CLOCK_AHEAD_MS = DAY;

/** Made in the last 24 hours, or at most a day ahead of this server's clock. */
export function isFresh(at: number, now: number): boolean {
  return at >= now - DAY && at <= now + CLOCK_AHEAD_MS;
}
