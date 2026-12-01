import "server-only";

import { headers } from "next/headers";

import { isSignedIn } from "@/lib/auth/session";
import { addressOf, logSecurityEvent } from "@/lib/security/events";
import { hitLimit, ipSubject, type LimitName } from "@/lib/security/limit";
import { supabaseConfigured } from "@/lib/supabase";

/**
 * The shape of every admin write. Each server action checks the admin
 * session itself, since a server action is a public endpoint whatever page
 * it sits on, then the admin write limit for the caller's address (120 a
 * minute, LIMITS["admin_action.ip"]; `limit` names a tighter bucket), so a
 * stolen admin cookie in a loop is slowed and shows in the security log. A
 * failure answers fixed words and logs the error's code only.
 */

/** `id` names a row the action made, such as a new organization, for the page to open. */
export type AdminResult = { ok: true; notice: string; id?: string } | { ok: false; error: string };

export const UNAVAILABLE = "That did not work. Try again in a minute.";
export const done = (notice: string): AdminResult => ({ ok: true, notice });
export const refused = (error: string): AdminResult => ({ ok: false, error });

export const TOO_FAST = "That is a lot of changes at once. Wait a minute and try again.";

export async function adminAction(label: string, run: () => Promise<AdminResult>, o: { limit?: LimitName } = {}): Promise<AdminResult> {
  if (!(await isSignedIn())) return refused("You were signed out. Reload the page to sign in again.");
  if (!supabaseConfigured()) return refused("Storage is not configured.");
  const head = await headers();
  const subject = ipSubject(addressOf(head));
  for (const name of o.limit ? (["admin_action.ip", o.limit] as const) : (["admin_action.ip"] as const)) {
    if (!(await hitLimit(name, subject)).allowed) {
      await logSecurityEvent("rate_limited", { headers: head, route: "/admin", reason: `Admin write limit (${label})` });
      return refused(TOO_FAST);
    }
  }
  try {
    return await run();
  } catch (err) {
    console.error(`[admin] ${label} failed:`, err instanceof Error ? err.message : "unknown");
    return refused(UNAVAILABLE);
  }
}

/** A Supabase error, thrown with its code only, which names no person. */
export function check(error: { code?: string } | null, what: string): void {
  if (error) throw new Error(`${what}: ${error.code ?? "unknown"}`);
}
