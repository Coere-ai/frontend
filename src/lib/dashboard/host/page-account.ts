import "server-only";

import { claimsUser } from "@/lib/auth/claims-user";
import { avatarOf } from "@/lib/account/avatar-read";
import { supabase, supabaseConfigured } from "@/lib/supabase";
import { accountsConfigured, sessionClient } from "@/lib/supabase/server";
import { appSessionUser } from "@/lib/v1/cloud/live";

import type { HostAccount } from "./web-console";

/**
 * Who a web Console host page is for (coere-v2 docs/design/v4-thin.md
 * 3.3): the frame session's account when the request carries a
 * `coere_app` cookie (a thin v4 shell that traded its ticket), else the
 * site's own signed in person, by the access token's checked signature as
 * the framing pages read it. The username and picture come from the profile. Null
 * when neither signs anyone in; a shell's first request is often so, and
 * its page reads the account after the trade.
 */
export async function pageAccount(cookieHeader: string | null): Promise<HostAccount | null> {
  let userId: string | null = null;
  let email: string | null = null;
  const frame = await appSessionUser(cookieHeader);
  if (frame) userId = frame.userId;
  else if (accountsConfigured()) {
    const { data, error } = await (await sessionClient()).auth.getClaims();
    const user = claimsUser(data, error);
    if (user) ({ id: userId, email } = user);
  }
  if (!userId) return null;
  if (!supabaseConfigured()) return email ? { userId, email, username: null } : null;
  const { data, error } = await supabase().from("profiles").select("email, username").eq("id", userId).maybeSingle();
  if (error) return email ? { userId, email, username: null } : null;
  const row = data as { email?: string | null; username?: string | null } | null;
  const known = email ?? row?.email ?? null;
  return known ? { userId, email: known, username: row?.username ?? null, avatarUrl: await avatarOf(userId) } : null;
}

/**
 * Whether the account ever connected Coere: a row in devices, live or
 * revoked. True when the database cannot answer, so the web Console is never
 * held back by a failed read.
 */
export async function everConnected(userId: string): Promise<boolean> {
  if (!supabaseConfigured()) return true;
  try {
    const { count, error } = await supabase().from("devices").select("id", { count: "exact", head: true }).eq("user_id", userId);
    return error ? true : (count ?? 0) > 0;
  } catch {
    return true;
  }
}
