import "server-only";

import { cookies } from "next/headers";

import { authSecret } from "@/lib/auth/secret";

import { GROWTH_COOKIE, GROWTH_DAYS, mergeGrowth, openGrowth, sealGrowth, type GrowthUpdate, type GrowthValue } from "./cookie-core";

export { GROWTH_COOKIE, type GrowthValue } from "./cookie-core";

/**
 * The growth cookie in a request (cookie-core.ts): HttpOnly, Secure in
 * production, SameSite=Lax so it rides along when the store sends the
 * person back, 30 days. Without a server secret nothing is set, and codes
 * only work typed. Only a Server Function or a Route Handler may write it.
 */

const options = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  path: "/",
  maxAge: GROWTH_DAYS * 86_400,
};

export async function readGrowth(): Promise<GrowthValue | null> {
  const secret = authSecret();
  if (!secret) return null;
  return openGrowth(secret, (await cookies()).get(GROWTH_COOKIE)?.value);
}

/** Merges the update into what the browser holds and sets it. False when nothing was set. */
export async function writeGrowth(update: GrowthUpdate): Promise<boolean> {
  const secret = authSecret();
  if (!secret) return false;
  const jar = await cookies();
  const next = mergeGrowth(openGrowth(secret, jar.get(GROWTH_COOKIE)?.value), update);
  const sealed = sealGrowth(secret, next);
  if (!sealed) return false;
  jar.set(GROWTH_COOKIE, sealed, options);
  return true;
}

export async function clearGrowth(): Promise<void> {
  const jar = await cookies();
  if (jar.has(GROWTH_COOKIE)) jar.set(GROWTH_COOKIE, "", { ...options, maxAge: 0 });
}
