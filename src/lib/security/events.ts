import "server-only";

import { createHmac } from "node:crypto";

import { after } from "next/server";

import { supabase, supabaseConfigured } from "@/lib/supabase";

import { addressOf } from "./address";
import { isAllowedIp } from "./allow";
import { parseIp } from "./ip";

/**
 * Security events: who signed in, who failed, which token was refused.
 *
 * Each is one `security_events` row with an account or organization id where
 * there is one, the address as a keyed hash for as long as the row is kept,
 * and the address itself for 30 days (docs/security.md 3), so the Security
 * console can show and block it. A row may also name the route and a short
 * plain reason; never a password, code, token or anything a person typed.
 * Logging never throws.
 *
 * Rows are written by security_note (migration 20261203000000_security_core),
 * which also applies the automatic block rules. Before that migration runs,
 * the row is inserted as it was before, without the new columns.
 */

export { addressOf } from "./address";

export type SecurityKind =
  | "sign_in"
  | "sign_in_failed"
  | "code_sent"
  | "sign_up"
  | "password_set"
  | "username_set"
  | "sign_out"
  | "device_connected"
  | "device_revoked"
  | "token_rejected"
  | "rate_limited"
  | "usage_limited"
  | "connect_refused"
  | "memory_deleted"
  | "memory_backup_on"
  | "account_deleted"
  | "org_created"
  | "org_deleted"
  | "org_invite_sent"
  | "org_joined"
  | "org_left"
  | "org_member_removed"
  | "admin_sign_in"
  | "admin_sign_in_failed"
  | "admin_viewed_memory"
  | "admin_set_password"
  | "admin_set_username"
  | "scanner_probe"
  | "suspicious_request"
  | "blocked_request"
  | "ip_blocked"
  | "ip_unblocked"
  | "limit_lifted"
  | "code_failed"
  | "sign_up_refused"
  | "password_reset"
  | "email_set"
  | "device_trusted"
  | "email_bounced"
  | "email_failed"
  | "email_campaign_sent"
  | "email_unsubscribed"
  | "admin_row_updated"
  | "admin_row_inserted"
  | "admin_row_deleted"
  | "admin_reset_memory"
  | "admin_reset_everything"
  | "admin_set_developer"
  | "cloud_rate_limited"
  | "cloud_bulk_read"
  | "frame_session"
  | "rules_refused";

/** The first 16 hex characters of HMAC-SHA256(address, SECURITY_SALT). Null with no address. */
export function ipHash(headers: Headers): string | null {
  const raw = addressOf(headers);
  if (!raw) return null;
  // One spelling per address, so ::ffff:203.0.113.7 and 203.0.113.7 hash alike.
  const address = parseIp(raw)?.text ?? raw;
  const salt = process.env.SECURITY_SALT || process.env.SUPABASE_SECRET_KEY || "coere";
  return createHmac("sha256", salt).update(address).digest("hex").slice(0, 16);
}

export interface SecurityContext {
  userId?: string | null;
  orgId?: string | null;
  headers?: Headers;
  /** The path the request was for, such as "/sign-in". */
  route?: string | null;
  /** A short plain line: what was refused and why. Never anything the person typed. */
  reason?: string | null;
  /** How many requests this row stands for, when a burst is folded into one. */
  weight?: number;
}

/** PostgREST's "no such function" and Postgres's: the migration has not run yet. */
const MISSING = new Set(["PGRST202", "42883"]);

/** True once the row is stored. Most callers ignore it; a read that must be on the record checks it. */
export async function logSecurityEvent(kind: SecurityKind, o: SecurityContext = {}): Promise<boolean> {
  if (!supabaseConfigured()) return false;
  const address = o.headers ? parseIp(addressOf(o.headers))?.text ?? null : null;
  const base = {
    user_id: o.userId ?? null,
    org_id: o.orgId ?? null,
    ip_hash: o.headers ? ipHash(o.headers) : null,
    country: o.headers?.get("x-vercel-ip-country")?.slice(0, 8) ?? null,
  };
  try {
    const noted = await supabase().rpc("security_note", {
      p_kind: kind,
      p_ip: address,
      p_ip_hash: base.ip_hash,
      p_user: base.user_id,
      p_org: base.org_id,
      p_route: o.route?.slice(0, 200) ?? null,
      p_reason: o.reason?.slice(0, 200) ?? null,
      p_country: base.country,
      p_weight: Math.max(1, Math.min(10_000, Math.floor(o.weight ?? 1))),
      p_auto: !isAllowedIp(address),
    });
    if (!noted.error) return true;
    if (!MISSING.has(noted.error.code ?? "")) {
      console.error("security event not stored", kind, noted.error.code);
      return false;
    }
    const { error } = await supabase().from("security_events").insert({ kind, ...base });
    if (!error) return true;
    console.error("security event not stored", kind, error.code);
  } catch {
    console.error("security event not stored", kind);
  }
  return false;
}

/**
 * Logs once the answer is sent, for the API routes that must not wait on
 * the write. A bare unawaited promise can be lost on Vercel, which may freeze
 * the function as soon as the response is out; `after` keeps it alive until
 * the row is written. Outside a request (a script) it simply writes.
 */
export function logSecurityEventAfter(kind: SecurityKind, o: SecurityContext = {}): void {
  try {
    after(() => logSecurityEvent(kind, o));
  } catch {
    void logSecurityEvent(kind, o);
  }
}
