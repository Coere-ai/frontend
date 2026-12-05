import { readRulesText, type RulesSnapshot } from "./rules";

/**
 * The rules document held in this instance's memory, read from apps/cloud,
 * which publishes the signed file (coere-v2 docs/design/v4-thin.md 6.2). A
 * copy is fresh for a minute, so a kill switch reaches every instance within
 * about a minute of its publish. When apps/cloud cannot be read the last
 * good copy stays and the next request tries again 15 seconds on; when it
 * says there is no document (404), there is none, and everything is on.
 *
 * Pure apart from what it is handed: the tests give their own load and clock.
 */

export type RulesLoad = { status: "ok"; text: string } | { status: "none" } | { status: "error" };

export interface RulesCache {
  get(): Promise<RulesSnapshot | null>;
}

export const RULES_FRESH_MS = 60_000;
export const RULES_RETRY_MS = 15_000;

export function createRulesCache(o: { load: () => Promise<RulesLoad>; now?: () => number }): RulesCache {
  const now = o.now ?? Date.now;
  let snapshot: RulesSnapshot | null = null;
  let nextAt = 0;
  let pending: Promise<void> | null = null;

  async function refresh(): Promise<void> {
    let loaded: RulesLoad;
    try {
      loaded = await o.load();
    } catch {
      loaded = { status: "error" };
    }
    if (loaded.status === "none") {
      snapshot = null;
      nextAt = now() + RULES_FRESH_MS;
      return;
    }
    const read = loaded.status === "ok" ? readRulesText(loaded.text) : null;
    // A document that does not read is kept out like an outage: the last good copy stays.
    if (read && (snapshot === null || read.seq >= snapshot.seq)) {
      snapshot = read;
      nextAt = now() + RULES_FRESH_MS;
      return;
    }
    nextAt = now() + RULES_RETRY_MS;
  }

  return {
    async get() {
      if (now() >= nextAt) {
        pending ??= refresh().finally(() => {
          pending = null;
        });
        await pending;
      }
      return snapshot;
    },
  };
}
