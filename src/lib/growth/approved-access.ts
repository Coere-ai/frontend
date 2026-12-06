import "server-only";

import { supabase, supabaseConfigured } from "@/lib/supabase";

import { inviteState } from "./growth-db";

/**
 * An admin's grant for an email that has no account yet: an access request
 * an admin approved (docs/admin.md 11). It lets that email make an account
 * without Coere installed, as its invite link would; the email code still
 * proves the address before the account is made. When the approval's
 * invite still works, it comes along, so the account gets the Premium the
 * approval gave. Null for any other email, and when the database cannot
 * answer: an approval nobody can read lets nothing through.
 */
export async function approvedAccess(email: string): Promise<{ invite: string | null } | null> {
  if (!email || !supabaseConfigured()) return null;
  try {
    const db = supabase();
    const { data, error } = await db.from("access_requests").select("invite_id").eq("email", email.toLowerCase()).eq("status", "approved").maybeSingle();
    if (error || !data) return null;
    const id = (data as { invite_id?: unknown }).invite_id;
    let invite: string | null = null;
    if (typeof id === "number") {
      const read = await db.from("growth_invites").select("code").eq("id", id).maybeSingle();
      const code = read.error ? null : (read.data as { code?: unknown } | null)?.code;
      if (typeof code === "string" && (await inviteState(code)) === "live") invite = code;
    }
    return { invite };
  } catch {
    return null;
  }
}
