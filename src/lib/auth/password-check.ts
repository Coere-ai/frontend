import "server-only";

import { createClient } from "@supabase/supabase-js";

import { emailSetup } from "@/lib/email/config";
import { sessionClient } from "@/lib/supabase/server";

import { markSignedIn } from "./hint-cookie";
import { isWrongLogin } from "./password-refusal";
import { authSecret } from "./secret";

/**
 * What the email steps share: whether they can run at all, a password check
 * that leaves no session behind, and the final sign in that sets the
 * browser's session cookies.
 */

/** True when codes can be made (a server secret) and sent (Resend, or the local sink). */
export function emailStepsReady(): boolean {
  return emailSetup().mode !== "off" && authSecret() !== null;
}

export type PasswordCheck = { ok: true; userId: string } | { ok: false; reason: "wrong" | "unavailable" };

/**
 * Checks a password on a throwaway client that keeps its session in memory
 * only, then signs that session out, so a right password before its email
 * code gives the browser nothing.
 */
export async function checkPassword(email: string, password: string): Promise<PasswordCheck> {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) return { ok: false, reason: "unavailable" };
  const client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
  const { data, error } = await client.auth.signInWithPassword({ email, password });
  if (error || !data.user) {
    if (error && !isWrongLogin(error.code)) {
      console.error("password check refused", error.code ?? error.status ?? "unknown");
      return { ok: false, reason: "unavailable" };
    }
    return { ok: false, reason: "wrong" };
  }
  await client.auth.signOut({ scope: "local" }).catch(() => undefined);
  return { ok: true, userId: data.user.id };
}

/** Signs this browser in: the session cookies and the navbar hint. Answers the user id, or null when Supabase refused. */
export async function signInBrowser(email: string, password: string): Promise<string | null> {
  const { data, error } = await (await sessionClient()).auth.signInWithPassword({ email, password });
  if (error || !data.user) {
    if (error && !isWrongLogin(error.code)) console.error("sign in refused", error.code ?? error.status ?? "unknown");
    return null;
  }
  await markSignedIn();
  return data.user.id;
}
