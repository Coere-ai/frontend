import "server-only";

import { isPlaceholderEmail } from "@/lib/auth/identity";
import { readMembership } from "@/lib/org/membership";
import { countAdmins } from "@/lib/org/queries";
import { supabase } from "@/lib/supabase";

import { confirmWord, refusalFor, removalLines, type DeletionPreview } from "./account-deletion";

/** The account's id, username and real email, for the confirm. Null when there is no such account. */
export async function readDeletionWho(userId: string): Promise<{ id: string; username: string | null; email: string | null } | null> {
  const { data, error } = await supabase().from("profiles").select("id, username, email").eq("id", userId).maybeSingle<{ id: string; username: string | null; email: string | null }>();
  if (error) throw new Error(`profiles read failed: ${error.code}`);
  if (!data) return null;
  return { id: data.id, username: data.username ?? null, email: data.email && !isPlaceholderEmail(data.email) ? data.email : null };
}

/**
 * What deleting one account would remove, for the confirm on the account
 * page, in the terminal and in the quick security panel. Reads the profile,
 * the live device count and the organization role with its admin and
 * member counts. Null when there is no such account.
 */
export async function loadDeletionPreview(userId: string): Promise<DeletionPreview | null> {
  const db = supabase();
  const { data: p, error } = await db
    .from("profiles")
    .select("id, username, email, display_name, plan_id")
    .eq("id", userId)
    .maybeSingle<{ id: string; username: string | null; email: string | null; display_name: string | null; plan_id: string }>();
  if (error) throw new Error(`profiles read failed: ${error.code}`);
  if (!p) return null;
  const [devices, membership] = await Promise.all([
    db.from("devices").select("id", { count: "exact", head: true }).eq("user_id", userId).is("revoked_at", null),
    readMembership(userId),
  ]);
  if (devices.error) throw new Error(`devices count failed: ${devices.error.code}`);
  let org: DeletionPreview["org"] = null;
  if (membership) {
    const [admins, members] = await Promise.all([
      countAdmins(membership.orgId),
      db.from("org_members").select("user_id", { count: "exact", head: true }).eq("org_id", membership.orgId),
    ]);
    org = { name: membership.name, role: membership.role, admins, members: members.count ?? 1 };
  }
  const who = { id: p.id, username: p.username ?? null, email: p.email && !isPlaceholderEmail(p.email) ? p.email : null };
  const base = { ...who, displayName: p.display_name ?? null, plan: p.plan_id, liveDevices: devices.count ?? 0, org };
  return { ...base, confirmWord: confirmWord(who), lines: removalLines(base), refusal: refusalFor(org) };
}
