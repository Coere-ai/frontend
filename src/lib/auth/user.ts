import "server-only";

import { redirect } from "next/navigation";

import { accountsConfigured, sessionClient } from "@/lib/supabase/server";

import { claimsUser } from "./claims-user";
import { safeNext } from "./next-path";
import { signedInRecently } from "./recent-sign-in";

export { safeNext } from "./next-path";

/**
 * The signed in account, checked on the server.
 *
 * Every page, action and route that acts for a person calls one of these
 * itself, even behind the proxy: the proxy refreshes the session but is never
 * the only gate. `getUser` asks Supabase Auth to vouch for the token rather
 * than trusting the cookie's contents.
 */

export interface AccountUser {
  id: string;
  email: string;
}

export async function getUser(): Promise<AccountUser | null> {
  if (!accountsConfigured()) return null;
  const client = await sessionClient();
  const { data, error } = await client.auth.getUser();
  if (error || !data.user || !data.user.email) return null;
  return { id: data.user.id, email: data.user.email };
}

/**
 * The account, or a redirect to sign in that comes back to `next`. `next`
 * must be a path on this site; anything else falls back to the dashboard.
 */
export async function requireUser(next = "/dashboard"): Promise<AccountUser> {
  const user = await getUser();
  if (!user) redirect(`/sign-in?next=${encodeURIComponent(safeNext(next))}`);
  return user;
}

/**
 * The account for the two pages that only frame Coere, /dashboard and
 * /welcome, or a redirect to sign in that comes back to `next`. The proxy
 * has just refreshed the session with `getUser`, so this checks the access
 * token's signature with `getClaims` instead of asking Supabase Auth a
 * second time: with the project's asymmetric signing keys that check is
 * local against the cached JWKS, and with a shared secret getClaims asks
 * Auth as getUser does. The trade off: a session revoked elsewhere still
 * frames Coere until its access token expires, at most an hour. These
 * pages write nothing and the framed extension checks its own token, so
 * every page, action and route that reads or writes keeps `requireUser`.
 */
export async function requireFramingUser(next: string): Promise<AccountUser> {
  const { data, error } = accountsConfigured() ? await (await sessionClient()).auth.getClaims() : { data: null, error: null };
  const user = claimsUser(data, error);
  if (!user) redirect(`/sign-in?next=${encodeURIComponent(safeNext(next))}`);
  return user;
}

/**
 * Whether this browser's session signed in within the last few minutes
 * (recent-sign-in.ts). `getClaims` checks the token's signature before its
 * claims are read, so a cookie edited by hand never passes.
 */
export async function signedInJustNow(): Promise<boolean> {
  if (!accountsConfigured()) return false;
  const { data, error } = await (await sessionClient()).auth.getClaims();
  return !error && signedInRecently(data?.claims?.amr);
}
