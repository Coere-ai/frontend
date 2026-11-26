/**
 * Retention (docs/accounts.md 15): purge_expired deletes raw site
 * analytics, feature counts and security records past 25 months, and the per
 * person rollups past 25 months, a bounded batch a call. The events route
 * asks for it after its answer, at most once a day per server instance, or
 * a minute later while the last batch left more. The database holds the same
 * rule across instances, so a call that is not due costs one quick read.
 * Before migration 20261126100000_activity there is no function, and the
 * instance asks again a day later.
 */

export const PURGE_BATCH = 5_000;
export const PURGE_EVERY_MS = 24 * 3_600_000;
export const PURGE_MORE_MS = 60_000;

export interface PurgeDb {
  rpc(fn: "purge_expired", args: { p_limit: number }): PromiseLike<{ data: unknown; error: { code?: string } | null }>;
}

export interface Purger {
  /** Whether a call now would ask the database. */
  due(now?: number): boolean;
  /** Asks the database to purge when due. Never throws. */
  run(db: PurgeDb, now?: number): Promise<void>;
}

export function purger(): Purger {
  let nextAt = 0;
  return {
    due: (now = Date.now()) => now >= nextAt,
    async run(db, now = Date.now()) {
      if (now < nextAt) return;
      nextAt = now + PURGE_EVERY_MS;
      try {
        const { data, error } = await db.rpc("purge_expired", { p_limit: PURGE_BATCH });
        if (error) {
          console.error("purge_expired failed", error.code);
          return;
        }
        if (typeof data === "object" && data !== null && (data as { more?: unknown }).more === true) nextAt = now + PURGE_MORE_MS;
      } catch {
        console.error("purge_expired failed");
      }
    },
  };
}

/** The one each server instance keeps. */
export const retention = purger();
