import { isAllowedIp } from "./allow";
import type { ProxyNote } from "./proxy-db";
import { inspectRequest } from "./suspicious";

/**
 * The first thing src/proxy.ts does with every request it sees
 * (docs/security.md 4): refuse a blocked address with a plain 403, and a
 * suspicious request (suspicious.ts) with a plain 404, and note either in
 * the security log after the answer is out. Null lets the request go on.
 *
 * Two ways past a block: an address on SECURITY_ALLOW_IPS, and a valid
 * admin session on the admin paths, so the operator can always reach the
 * Security page to lift a block that caught them. The admin cookie opens
 * nothing else.
 */

export interface FrontDoorRequest {
  pathname: string;
  search: string;
  address: string | null;
  userAgent: string | null;
  country: string | null;
  /** True when the admin cookie verified. */
  admin: boolean;
}

export interface FrontDoorDeps {
  isBlocked(address: string | null, background: (p: Promise<void>) => void): Promise<boolean>;
  /** The weight to write for this key now, or 0 (createNoteFolder). */
  fold(key: string): number;
  note(n: ProxyNote): Promise<void>;
  /** Keeps the instance alive for work after the answer (the proxy's waitUntil). */
  later(p: Promise<unknown>): void;
}

export type FrontDoorAnswer = { status: 403 | 404; body: string } | null;

const ADMIN_PATH = /^\/(api\/)?admin(\/|$)/;

export async function frontDoor(r: FrontDoorRequest, deps: FrontDoorDeps): Promise<FrontDoorAnswer> {
  const allowed = isAllowedIp(r.address);
  const route = r.pathname.slice(0, 200);
  const record = (kind: ProxyNote["kind"], reason: string) => {
    const weight = deps.fold(`${kind}|${r.address ?? "unknown"}`);
    if (weight > 0) deps.later(deps.note({ kind, address: r.address, route, reason, country: r.country, weight }));
  };

  if (!allowed && !(r.admin && ADMIN_PATH.test(r.pathname))) {
    if (await deps.isBlocked(r.address, deps.later)) {
      record("blocked_request", "Address is blocked");
      return { status: 403, body: "Forbidden" };
    }
  }

  const suspicion = inspectRequest({ pathname: r.pathname, search: r.search, userAgent: r.userAgent });
  if (suspicion) {
    // An allowed address is still refused, so the owner can try the rules, but it never counts toward a block.
    record(suspicion.kind, suspicion.reason);
    return { status: 404, body: "Not found" };
  }
  return null;
}
