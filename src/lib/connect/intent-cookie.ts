import "server-only";

import { cookies } from "next/headers";

import { sessionCookieOptions } from "@/lib/supabase/cookie-options";

import { CONNECT_INTENT_COOKIE, CONNECT_INTENT_MAX_AGE, connectStateOf } from "./intent";

/**
 * Sets and clears the `coere_connect` mark (intent.ts). Only a Server
 * Function may call these, as only they can set cookies.
 */

/** After a sign in or sign up whose `next` is a /connect address: marks that request for 15 minutes. */
export async function rememberConnectIntent(next: string): Promise<void> {
  const state = connectStateOf(next);
  if (!state) return;
  (await cookies()).set(CONNECT_INTENT_COOKIE, state, { ...sessionCookieOptions, maxAge: CONNECT_INTENT_MAX_AGE });
}

/** Once a connect code is made: the mark has done its job. */
export async function forgetConnectIntent(): Promise<void> {
  const jar = await cookies();
  if (jar.has(CONNECT_INTENT_COOKIE)) jar.delete(CONNECT_INTENT_COOKIE);
}
