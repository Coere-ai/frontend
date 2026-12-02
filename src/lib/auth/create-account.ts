import "server-only";

import { supabase } from "@/lib/supabase";

import { usernameTaken } from "./lookup";

/**
 * Makes a Supabase Auth user for a new username, email and password, with
 * the secret key, once the email's code was right (docs/accounts.md 3.2).
 * `email_confirm: true` marks the address confirmed, since Coere's own code
 * just proved it, so Supabase never sends a confirmation email, whatever
 * the dashboard's Confirm email setting says. The signup trigger then sets
 * the profile's username from `user_metadata` and counts the sign up.
 *
 * Two people taking one free name at the same moment both pass the form's
 * check; the trigger gives the name to the first, and the second user, left
 * without one, is deleted again and told the name is taken.
 */

export type Created = { ok: true; userId: string; email: string } | { ok: false; reason: "taken" | "email_taken" | "weak_password" | "unavailable" };

const EMAIL_TAKEN = new Set(["email_exists", "user_already_exists"]);

/**
 * Takes a username already in stored form (identity.ts), an address in
 * stored form, and a password that passed passwordProblem. `shareUsage:
 * false` (a sign up with Global Privacy Control) puts share_usage false in
 * the metadata, and the profile starts with usage statistics off
 * (migration 20261126100000_activity).
 */
export async function createAccount(username: string, email: string, password: string, options: { shareUsage?: boolean } = {}): Promise<Created> {
  const db = supabase();
  const { data, error } = await db.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { username, ...(options.shareUsage === false ? { share_usage: false } : {}) } });
  if (error && EMAIL_TAKEN.has(error.code ?? "")) return { ok: false, reason: (await usernameTaken(username)) ? "taken" : "email_taken" };
  if (error?.code === "weak_password") return { ok: false, reason: "weak_password" };
  if (error || !data.user) {
    console.error("auth user not made", error?.code ?? error?.status ?? "");
    return { ok: false, reason: "unavailable" };
  }
  const userId = data.user.id;
  const { data: profile } = await db.from("profiles").select("username").eq("id", userId).maybeSingle();
  if (profile?.username !== username) {
    await removeAccount(userId);
    return { ok: false, reason: "taken" };
  }
  return { ok: true, userId, email };
}

/** Deletes a user made a moment ago that may not stay: its name or its device lost a race. */
export async function removeAccount(userId: string): Promise<void> {
  const removed = await supabase().auth.admin.deleteUser(userId);
  if (removed.error) console.error("auth user not deleted again", removed.error.status ?? "");
}
