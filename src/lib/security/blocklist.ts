import { isSingle, parseIp, parseRange, rangeHas, type IpRange } from "./ip";

/**
 * The blocked addresses as one server instance sees them, for src/proxy.ts
 * (docs/security.md 4). The list is read from active_ip_blocks at most once
 * every `ttlMs` (30 seconds), never once per request: a stale list keeps
 * answering while a fresh one loads in the background. Only the first
 * request of a new instance waits for the list, and then at most
 * `firstWaitMs`; if the database cannot answer the site stays open (a
 * blocklist that fails shut would take the whole site down with the
 * database).
 *
 * Single addresses and IPv6 /64s sit in sets, so most lookups are one or
 * two hash lookups; other ranges are checked one by one, and an operator
 * keeps few of them.
 */

export type BlockLoader = () => Promise<string[]>;

export interface Blocklist {
  /**
   * True when a live block covers the address. `background` receives the
   * refresh promise when one starts while a stale list answers, so the
   * caller can keep the instance alive for it (the proxy's waitUntil).
   */
  isBlocked(address: string | null, background?: (p: Promise<void>) => void): Promise<boolean>;
  /** Drops the cached list, so the next lookup reads it again (after an operator's change in this instance). */
  invalidate(): void;
}

interface Snapshot {
  singles: Set<string>;
  /** IPv6 /64 blocks (every automatic IPv6 block), by their top 64 bits. */
  nets64: Set<string>;
  ranges: IpRange[];
}

const SIXTY_FOUR = BigInt(64);

export function compileBlocks(targets: readonly string[]): Snapshot {
  const singles = new Set<string>();
  const nets64 = new Set<string>();
  const ranges: IpRange[] = [];
  for (const t of targets) {
    const r = parseRange(t);
    if (!r) continue;
    if (isSingle(r)) singles.add(`${r.family}:${r.base}`);
    else if (r.family === 6 && r.bits === 64) nets64.add(String(r.base >> SIXTY_FOUR));
    else ranges.push(r);
  }
  return { singles, nets64, ranges };
}

export function snapshotHas(s: Snapshot, address: string | null): boolean {
  const ip = parseIp(address);
  if (!ip) return false;
  if (s.singles.has(`${ip.family}:${ip.value}`)) return true;
  if (ip.family === 6 && s.nets64.has(String(ip.value >> SIXTY_FOUR))) return true;
  return s.ranges.some((r) => rangeHas(r, ip));
}

export function createBlocklist(o: { load: BlockLoader; ttlMs?: number; firstWaitMs?: number; staleWaitMs?: number; now?: () => number; onError?: () => void }): Blocklist {
  const ttl = o.ttlMs ?? 30_000;
  const firstWait = o.firstWaitMs ?? 1500;
  const staleWait = o.staleWaitMs ?? 250;
  const now = o.now ?? Date.now;
  let snapshot: Snapshot | null = null;
  let loadedAt = -Infinity;
  let inflight: Promise<void> | null = null;

  function refresh(): Promise<void> {
    if (inflight) return inflight;
    // Counted from the start, so a database that hangs is asked again only once the ttl has passed.
    loadedAt = now();
    inflight = o
      .load()
      .then((targets) => {
        snapshot = compileBlocks(targets);
      })
      .catch(() => {
        o.onError?.();
      })
      .finally(() => {
        inflight = null;
      });
    return inflight;
  }

  return {
    async isBlocked(address, background) {
      if (now() - loadedAt >= ttl) {
        const p = refresh();
        let settled = false;
        void p.then(() => (settled = true));
        await Promise.race([p, new Promise<void>((resolve) => setTimeout(resolve, snapshot === null ? firstWait : staleWait))]);
        if (!settled) background?.(p);
      }
      return snapshot !== null && snapshotHas(snapshot, address);
    },
    invalidate() {
      loadedAt = -Infinity;
    },
  };
}

/**
 * Folds a burst of notes into few rows: per key (a kind and an address
 * unit), the first hit is written at once, then the hits since are written
 * together once `everyMs` has passed or `batch` have piled up. A flood of
 * 1000 requests from one address writes about 50 rows, and the automatic
 * rules still see every hit through the weight.
 *
 * New keys are capped too: at most `newPerMinute` a minute get their own
 * row. Past that, hits from new addresses are added up per kind and written
 * as one row with no address every `manyEveryMs`, so a flood from rotating
 * addresses costs a bounded number of writes. Those hits count toward no
 * block: rotation already defeats a block per address. The map is swept of
 * quiet keys once it grows, and the next sweep waits for it to double, so a
 * flood never makes each request walk the whole map.
 */
export function createNoteFolder(o: { everyMs?: number; batch?: number; newPerMinute?: number; manyEveryMs?: number; now?: () => number } = {}) {
  const every = o.everyMs ?? 10_000;
  const batch = o.batch ?? 20;
  const newPerMinute = o.newPerMinute ?? 60;
  const manyEvery = o.manyEveryMs ?? 10_000;
  const now = o.now ?? Date.now;
  const state = new Map<string, { pending: number; lastAt: number }>();
  const many = new Map<string, { pending: number; lastAt: number }>();
  let sweepAt = 1_000;
  let minuteStart = -Infinity;
  let newThisMinute = 0;

  function spill(group: string, t: number, add: number): number {
    let m = many.get(group);
    if (!m) {
      m = { pending: 0, lastAt: -Infinity };
      many.set(group, m);
    }
    m.pending += add;
    if (m.pending > 0 && t - m.lastAt >= manyEvery) {
      const w = m.pending;
      m.pending = 0;
      m.lastAt = t;
      return w;
    }
    return 0;
  }

  return {
    /** Counts one hit; the weight to write for this key now (or 0), and the spilled hits of `group` to write now (or 0). */
    take(key: string, group: string = key.split("|")[0]): { weight: number; many: number } {
      const t = now();
      const s = state.get(key);
      if (!s) {
        if (t - minuteStart >= 60_000) {
          minuteStart = t;
          newThisMinute = 0;
        }
        if (newThisMinute >= newPerMinute) return { weight: 0, many: spill(group, t, 1) };
        newThisMinute += 1;
        state.set(key, { pending: 0, lastAt: t });
        if (state.size > sweepAt) {
          for (const [k, v] of state) if (t - v.lastAt >= every) state.delete(k);
          sweepAt = Math.max(1_000, state.size * 2);
        }
        return { weight: 1, many: spill(group, t, 0) };
      }
      s.pending += 1;
      if (s.pending >= batch || t - s.lastAt >= every) {
        const w = s.pending;
        s.pending = 0;
        s.lastAt = t;
        return { weight: w, many: spill(group, t, 0) };
      }
      return { weight: 0, many: spill(group, t, 0) };
    },
    /** How many keys the folder holds. */
    size: () => state.size,
  };
}
