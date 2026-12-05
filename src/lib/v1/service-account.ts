import "server-only";

import { supabase, supabaseConfigured } from "@/lib/supabase";
import { ipHash, logSecurityEventAfter } from "@/lib/security/events";
import { securityOnce } from "@/lib/security/once";

import { toAccount, type Account, type AccountRow } from "./device-auth";
import { checkService, SERVICE_HEADER, SERVICE_USER_HEADER, serviceSecrets } from "./service-auth";

/**
 * The gate's service path (coere-v2 docs/design/v4-thin.md 7.2). A call
 * that carries the service headers is thin v4's cloud acting for one
 * account: the MAC is checked over the method, the path with its query, the
 * account and the exact body (service-auth.ts), and the account is read
 * with `cloud_service_account`, which answers device_auth's columns with no
 * device. From there the gate applies every limit as it does for a browser.
 *
 * A bad credential is a 401, since only apps/cloud sends these headers, and
 * is noted as `token_rejected` once a minute per reason and address, never
 * with the header itself. A site with no secret set answers 503, so the
 * cloud waits instead of taking the account as signed out.
 */

export type ServiceAuth = { ok: true; account: Account } | { ok: false; reason: "absent" | "signed_out" | "unavailable" };

/** True when the request carries either service header. */
export function hasServiceHeaders(headers: Headers): boolean {
  return headers.get(SERVICE_HEADER) !== null || headers.get(SERVICE_USER_HEADER) !== null;
}

function noteRefused(headers: Headers, reason: string): void {
  if (securityOnce.firstIn(`service_rejected:${reason}:${ipHash(headers) ?? "unknown"}`, 60_000)) {
    logSecurityEventAfter("token_rejected", { headers, reason: `Service credential refused (${reason})` });
  }
}

/**
 * Checks the service headers. `body` gives the exact bytes the route read,
 * or null when they could not be read; it is asked only when a header is
 * there. `absent` means neither header was sent, so the gate goes on to the
 * device token.
 */
export async function authenticateService(req: Request, body: () => Promise<Uint8Array | null>, now: number = Date.now()): Promise<ServiceAuth> {
  const header = req.headers.get(SERVICE_HEADER);
  const user = req.headers.get(SERVICE_USER_HEADER);
  if (header === null && user === null) return { ok: false, reason: "absent" };
  const bytes = await body();
  if (bytes === null) {
    noteRefused(req.headers, "body");
    return { ok: false, reason: "signed_out" };
  }
  const url = new URL(req.url);
  const check = checkService(serviceSecrets(process.env), { method: req.method, path: url.pathname + url.search, body: bytes, header, user }, now);
  if (!check.ok) {
    if (check.reason === "no_secret") {
      if (securityOnce.firstIn("service_no_secret", 60_000)) console.error("a service credential came but COERE_SERVICE_SECRET is not set");
      return { ok: false, reason: "unavailable" };
    }
    noteRefused(req.headers, check.reason);
    return { ok: false, reason: "signed_out" };
  }
  if (!supabaseConfigured()) return { ok: false, reason: "unavailable" };
  const { data, error } = await supabase().rpc("cloud_service_account", { p_user: check.userId });
  if (error) {
    console.error("cloud_service_account failed", error.code);
    return { ok: false, reason: "unavailable" };
  }
  const row = (Array.isArray(data) ? data[0] : data) as AccountRow | undefined;
  if (!row) {
    noteRefused(req.headers, "no_account");
    return { ok: false, reason: "signed_out" };
  }
  return { ok: true, account: { ...toAccount(row), deviceId: null } };
}
