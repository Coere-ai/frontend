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
const AHEAD = 10 * 60_000;

/** Made in the last 24 hours, or at most 10 minutes ahead of this server's clock. */
export function isFresh(at: number, now: number): boolean {
  return at >= now - DAY && at <= now + AHEAD;
}
