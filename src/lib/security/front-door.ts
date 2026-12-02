import { isAllowedIp } from "./allow";
import { limitUnit } from "./ip";
import type { ProxyNote } from "./proxy-db";
import { inspectRequest } from "./suspicious";

/**
 * The first thing src/proxy.ts does with every request it sees
 * (docs/security.md 4): refuse a blocked address with a plain 403, and a
 * suspicious request (suspicious.ts) with a plain 404, and note either in
 * the security log after the answer is out. Null lets the request go on.
 *
 * Two ways past a block: an address on SECURITY_ALLOW_IPS, and a valid
 * admin session on the admin paths, so a signed in operator can reach the
 * Security page to lift a block that caught them. The admin cookie opens
 * nothing else.
 *
 * A probe counts toward an automatic block only when the browser did not
 * say another site asked for it. Any page can make a visitor's browser
 * load coere.ai/wp-login.php in an image or a frame; counted, that would
 * let a stranger block the visitor's whole network. Browsers mark such a
 * request Sec-Fetch-Site cross-site or same-site, and scanners send no such
 * header, so those requests are still refused and logged but never weighed.
 * Browsers too old to send the header stay exposed (docs/security.md 8).
 */

export interface FrontDoorRequest {
  pathname: string;
  search: string;
  address: string | null;
  userAgent: string | null;
  country: string | null;
  /** True when the admin cookie verified. */
  admin: boolean;
  /** The Sec-Fetch-Site header, or null. */
  fetchSite: string | null;
}

export interface FrontDoorDeps {
  isBlocked(address: string | null, background: (p: Promise<void>) => void): Promise<boolean>;
  /**
   * createNoteFolder.take for this kind and address unit: the weight to
   * write for this address now (0 for nothing yet), and the hits of new
   * addresses past the instance's budget, to write as one row with no
   * address (0 for none).
   */
  fold(kind: ProxyNote["kind"], unit: string | null, auto: boolean): { weight: number; many: number };
  note(n: ProxyNote): Promise<void>;
  /** Keeps the instance alive for work after the answer (the proxy's waitUntil). */
  later(p: Promise<unknown>): void;
}

export type FrontDoorAnswer = { status: 403 | 404; body: string } | null;

const ADMIN_PATH = /^\/(api\/)?admin(\/|$)/;

/** True when the browser said another site's page asked for this request. */
export function fromAnotherSite(fetchSite: string | null): boolean {
  return fetchSite === "cross-site" || fetchSite === "same-site";
}

export async function frontDoor(r: FrontDoorRequest, deps: FrontDoorDeps): Promise<FrontDoorAnswer> {
  const allowed = isAllowedIp(r.address);
  const route = r.pathname.slice(0, 200);
  const unit = limitUnit(r.address);
  const auto = !allowed && !fromAnotherSite(r.fetchSite);
  const record = (kind: ProxyNote["kind"], reason: string) => {
    const { weight, many } = deps.fold(kind, unit, auto);
    if (weight > 0) deps.later(deps.note({ kind, address: r.address, route, reason, country: r.country, weight, auto }));
    if (many > 0) deps.later(deps.note({ kind, address: null, route, reason: `${reason}, from many addresses`, country: null, weight: many, auto: false }));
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
