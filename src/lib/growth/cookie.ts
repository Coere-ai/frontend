import "server-only";

import { cookies } from "next/headers";

import { authSecret } from "@/lib/auth/secret";

import { GROWTH_COOKIE, GROWTH_DAYS, mergeGrowth, openGrowth, sealGrowth, type GrowthUpdate, type GrowthValue } from "./cookie-core";

export { GROWTH_COOKIE, type GrowthValue } from "./cookie-core";

/**
 * The growth cookie in a request (cookie-core.ts): HttpOnly, Secure in
 * production, SameSite=Lax so it rides along when the store sends the
 * person back, 30 days. Without a server secret nothing is set, and codes
 * only work typed.
 */

export const growthCookieOptions = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  path: "/",
  maxAge: GROWTH_DAYS * 86_400,
};

/** The value in a raw cookie, or null. */
export function growthFrom(raw: string | undefined): GrowthValue | null {
  const secret = authSecret();
  return secret ? openGrowth(secret, raw) : null;
}

/**
 * The cookie's next value after an update, for a Route Handler to set on its
 * answer. Null when nothing can be set (no server secret, or too large).
 */
export function nextGrowthCookie(raw: string | undefined, update: GrowthUpdate): string | null {
  const secret = authSecret();
  if (!secret) return null;
  return sealGrowth(secret, mergeGrowth(openGrowth(secret, raw), update));
}

/** What this browser holds, in a page or a Server Function. */
export async function readGrowth(): Promise<GrowthValue | null> {
  return growthFrom((await cookies()).get(GROWTH_COOKIE)?.value);
}

/** Merges the update into what the browser holds and sets it. Only a Server Function may call it. */
export async function writeGrowth(update: GrowthUpdate): Promise<boolean> {
  const jar = await cookies();
  const next = nextGrowthCookie(jar.get(GROWTH_COOKIE)?.value, update);
  if (!next) return false;
  jar.set(GROWTH_COOKIE, next, growthCookieOptions);
  return true;
}

/** Forgets it, after a sign up that used it. */
export async function clearGrowth(): Promise<void> {
  const jar = await cookies();
  if (jar.has(GROWTH_COOKIE)) jar.set(GROWTH_COOKIE, "", { ...growthCookieOptions, maxAge: 0 });
}
