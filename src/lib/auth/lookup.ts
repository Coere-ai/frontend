import "server-only";

import { supabase } from "@/lib/supabase";

/**
 * What sign in and sign up need the secret key for: finding the account a
 * username or an email belongs to, checking a username or an email is free,
 * and reading the username a page shows. Each reads only `profiles`, and no
 * email leaves the server except to the account's own owner.
 */

export interface AccountRef {
  id: string;
  email: string;
  username: string | null;
}

function ref(data: { id?: unknown; email?: unknown; username?: unknown } | null): AccountRef | null {
  if (!data || typeof data.id !== "string" || typeof data.email !== "string") return null;
  return { id: data.id, email: data.email, username: typeof data.username === "string" ? data.username : null };
}

/** The account with this username, or null. Takes a username already in stored form. */
export async function accountByUsername(username: string): Promise<AccountRef | null> {
  const { data, error } = await supabase().from("profiles").select("id, email, username").eq("username", username).maybeSingle();
  if (error) throw new Error(`profile lookup failed (${error.code})`);
  return ref(data);
}

/** The account with this email, or null. Takes an address already in stored form (lowercase). */
export async function accountByEmail(email: string): Promise<AccountRef | null> {
  const { data, error } = await supabase().from("profiles").select("id, email, username").eq("email", email).limit(1).maybeSingle();
  if (error) throw new Error(`profile lookup failed (${error.code})`);
  return ref(data);
}

/** The email of the account with this username, or null. Takes a username already in stored form. */
export async function emailForUsername(username: string): Promise<string | null> {
  const { data, error } = await supabase().from("profiles").select("email").eq("username", username).maybeSingle();
  if (error) throw new Error(`profile lookup failed (${error.code})`);
  return typeof data?.email === "string" ? data.email : null;
}

export async function usernameTaken(username: string): Promise<boolean> {
  const { count, error } = await supabase()
    .from("profiles")
    .select("id", { count: "exact", head: true })
    .eq("username", username);
  if (error) throw new Error(`profile lookup failed (${error.code})`);
  return (count ?? 0) > 0;
}

/** The account's username, the name the site shows it by, or null when it has none. */
export async function usernameOf(userId: string): Promise<string | null> {
  const { data, error } = await supabase().from("profiles").select("username").eq("id", userId).maybeSingle();
  if (error) throw new Error(`profile lookup failed (${error.code})`);
  return typeof data?.username === "string" ? data.username : null;
}
