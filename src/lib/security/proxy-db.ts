import { createHmac } from "node:crypto";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { isAllowedIp } from "./allow";
import { createBlocklist } from "./blocklist";
import { parseIp } from "./ip";
import { orphanResumes } from "../requests/upkeep";

/**
 * The proxy's two database calls: the live block list (active_ip_blocks,
 * read at most every 30 seconds) and a security note for a refused request
 * (security_note, sent after the answer through waitUntil). Its own client
 * rather than src/lib/supabase.ts, whose `server-only` marker is for page
 * code; the proxy runs only on the server, and this file is imported by
 * src/proxy.ts alone.
 */

if (typeof window !== "undefined") throw new Error("proxy-db is server only");

let client: SupabaseClient | null = null;

function db(): SupabaseClient | null {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) return null;
  client ??= createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { headers: { "x-application-name": "coere-site-proxy" } },
  });
  return client;
}

export const blocklist = createBlocklist({
  load: async () => {
    const c = db();
    if (!c) return [];
    const { data, error } = await c.rpc("active_ip_blocks");
    // Before migration 20261203000000_security_core there is no function: no blocks.
    if (error) {
      if (error.code === "PGRST202" || error.code === "42883") return [];
      throw new Error(error.code);
    }
    return ((data ?? []) as Array<{ target: unknown }>).map((r) => String(r.target));
  },
  onError: () => console.error("block list not read"),
});

/** The same keyed hash as src/lib/security/events.ts ipHash. */
function hashOf(address: string): string {
  const salt = process.env.SECURITY_SALT || process.env.SUPABASE_SECRET_KEY || "coere";
  return createHmac("sha256", salt).update(address).digest("hex").slice(0, 16);
}

export interface ProxyNote {
  kind: "scanner_probe" | "suspicious_request" | "blocked_request";
  address: string | null;
  route: string;
  reason: string;
  country: string | null;
  weight: number;
  /** False when the hit must not count toward an automatic block (front-door.ts). */
  auto: boolean;
}

/** Writes one note. Never throws; a failure is one line in the server log. */
export async function noteFromProxy(n: ProxyNote): Promise<void> {
  const c = db();
  if (!c) return;
  // One spelling per address, the same as events.ts writes.
  const address = parseIp(n.address)?.text ?? null;
  try {
    const { data, error } = await c.rpc("security_note", {
      p_kind: n.kind,
      p_ip: address,
      p_ip_hash: address ? hashOf(address) : null,
      p_user: null,
      p_org: null,
      p_route: n.route.slice(0, 200),
      p_reason: n.reason.slice(0, 200),
      p_country: n.country?.slice(0, 8) ?? null,
      p_weight: n.weight,
      p_auto: n.auto && !isAllowedIp(address),
    });
    if (error && error.code !== "PGRST202" && error.code !== "42883") console.error("security note not stored", n.kind, error.code);
    // A note that started a block shows on the next refresh; drop the cache so this instance sees it at once.
    if (!error && (data as { blocked?: unknown } | null)?.blocked === true) blocklist.invalidate();
  } catch {
    console.error("security note not stored", n.kind);
  }
}

const HOUR = 3_600_000;
let upkeepAt = -Infinity;

/**
 * At most once an hour per server instance: security_upkeep, which drops
 * the raw addresses and rows the 30 day promise covers (docs/security.md
 * 3), growth_upkeep (docs/accounts.md 17), requests_upkeep (docs/security.md
 * 13), whose list of resume files no application points to any more is
 * removed from the private bucket here, and dev_errors_upkeep (docs/security.md 17),
 * which costs one index read when nothing is due. The database runs the first three at most once an hour across every instance, so
 * the promise holds even when no security event is written for a while.
 * Null when it is not this instance's turn.
 */
export function proxyUpkeep(now: number = Date.now()): Promise<void> | null {
  if (now - upkeepAt < HOUR) return null;
  upkeepAt = now;
  const c = db();
  if (!c) return null;
  const security = Promise.resolve(c.rpc("security_upkeep"))
    .then(({ error }) => {
      if (error && error.code !== "PGRST202" && error.code !== "42883") console.error("security upkeep failed", error.code);
    })
    .catch(() => console.error("security upkeep failed"));
  // The growth upkeep (migration 14) in the same turn: grants that ended lapse, old pending referrals
  // expire, old rows go. The database runs it at most once an hour across every instance.
  const growth = Promise.resolve(c.rpc("growth_upkeep"))
    .then(({ error }) => {
      if (error && error.code !== "PGRST202" && error.code !== "42883") console.error("growth upkeep failed", error.code);
    })
    .catch(() => console.error("growth upkeep failed"));
  // The requests upkeep (the admin round's section R): contact requests, access requests and
  // applications past 12 months go, then the resume files no row points to are removed.
  const requests = Promise.resolve(c.rpc("requests_upkeep"))
    .then(async ({ data, error }) => {
      if (error) {
        if (error.code !== "PGRST202" && error.code !== "42883") console.error("requests upkeep failed", error.code);
        return;
      }
      const orphans = orphanResumes(data);
      if (!orphans.length) return;
      const removed = await c.storage.from("resumes").remove(orphans);
      if (removed.error) console.error("resume removal failed; the next upkeep tries again");
    })
    .catch(() => console.error("requests upkeep failed"));
  // The dev round's section E: browser errors older than 30 days go, then the groups left empty.
  const devErrors = Promise.resolve(c.rpc("dev_errors_upkeep"))
    .then(({ error }) => {
      if (error && error.code !== "PGRST202" && error.code !== "42883") console.error("dev errors upkeep failed", error.code);
    })
    .catch(() => console.error("dev errors upkeep failed"));
  return Promise.all([security, growth, requests, devErrors]).then(() => undefined);
}
