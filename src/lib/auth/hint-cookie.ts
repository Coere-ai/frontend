import "server-only";

import { cookies } from "next/headers";

import { EXTENSION_COOKIE, readableCookieOptions, SIGNED_IN_COOKIE } from "@/lib/supabase/cookie-options";

/**
 * The `coere_signed_in=1` hint the navbar reads to say Dashboard instead of
 * Sign in. It grants nothing; the session cookies do that. Only a Server
 * Function or a Route Handler may call these, as only they can set cookies.
 */
export async function markSignedIn(): Promise<void> {
  (await cookies()).set(SIGNED_IN_COOKIE, "1", readableCookieOptions);
}

type Jar = { set: (name: string, value: string, options: typeof readableCookieOptions) => unknown };

/**
 * Deletes the cookies only a signed in browser needs: the hint, and
 * `coere_ext`, the extension id /connect remembered for the dashboard. The
 * sign out form reads `coere_ext` before it submits, so the extension is
 * still told to sign out. The next sign in finds the extension again.
 */
export function clearHints(jar: Jar): void {
  for (const name of [SIGNED_IN_COOKIE, EXTENSION_COOKIE]) jar.set(name, "", { ...readableCookieOptions, maxAge: 0 });
}

export async function clearSignedIn(): Promise<void> {
  clearHints(await cookies());
}
