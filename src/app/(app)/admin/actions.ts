"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";

import { configuredCredentials, credentialsMatch, wrongGuessDelay } from "@/lib/auth/credentials";
import { recordAdminSignOut } from "@/lib/auth/admin-sign-out";
import { cookieOptions, isSignedIn } from "@/lib/auth/session";
import { SESSION_COOKIE, SESSION_MAX_AGE_SECONDS, issueSessionToken } from "@/lib/auth/session-token";
import { adminSignInFailed, adminSignInGate } from "@/lib/auth/sign-in-limit";
import { isAllowedIp } from "@/lib/security/allow";
import { addressOf, logSecurityEvent } from "@/lib/security/events";
import { ipSubject, LIMITS, sharedLimits } from "@/lib/security/limit";
import { securityOnce } from "@/lib/security/once";

// Sign in and out of /admin.
//
// One operator, one pair of values from the deploy. The form posts to a server
// action, so the password never travels through a URL, a query string or a
// log line. This cookie is the admin session and nothing else: it never
// stands in for an account session, and an account session never opens /admin.

/** The same words for a wrong username, a wrong password and a deploy with no
 *  sign-in set up: telling them apart would say which half was right. */
const REJECTED = "Those details were not recognised.";

/**
 * Two budgets in the shared limiter, so they hold across server instances
 * (src/lib/auth/sign-in-limit.ts): 10 tries in 15 minutes for each address
 * (an IPv6 /64 counts as one), and 30 failures an hour from every address
 * together. Past the second the form refuses everyone but SECURITY_ALLOW_IPS
 * until the hour ends, so a guesser who rotates addresses gets no more
 * than 30 guesses an hour at the one password. Repeated failures from one
 * address also block it for a while (security_note's automatic rules).
 */

export type SignInState = { error: string | null };

export async function signIn(_prev: SignInState, formData: FormData): Promise<SignInState> {
  const head = await headers();
  const address = addressOf(head);
  const gate = await adminSignInGate(sharedLimits, address, isAllowedIp(address));
  if (gate !== "ok") {
    const window = gate === "address" ? LIMITS["admin_sign_in.ip"].windowSeconds : LIMITS["admin_sign_in.all"].windowSeconds;
    if (securityOnce.firstIn(`rate_limited:admin:${gate}:${gate === "address" ? ipSubject(address) : "all"}`, window * 1000)) {
      const reason = gate === "address" ? "Admin sign in limit for one address" : "Admin sign in paused for every address after many failures";
      await logSecurityEvent("rate_limited", { headers: head, route: "/admin", reason });
    }
    return { error: gate === "address" ? "Too many attempts. Try again in a few minutes." : "Too many attempts. Try again within the hour." };
  }

  const username = String(formData.get("username") ?? "");
  const password = String(formData.get("password") ?? "");

  if (!configuredCredentials()) {
    // Said in the server log, where the owner looks, and not on the page.
    console.error("[admin] USER and PASSWORD must both be set for sign-in");
  }
  if (!credentialsMatch(username, password)) {
    await adminSignInFailed(sharedLimits);
    await logSecurityEvent("admin_sign_in_failed", { headers: head, route: "/admin" });
    await wrongGuessDelay();
    return { error: REJECTED };
  }

  const jar = await cookies();
  jar.set(SESSION_COOKIE, issueSessionToken(), cookieOptions(SESSION_MAX_AGE_SECONDS));
  await logSecurityEvent("admin_sign_in", { headers: head, route: "/admin" });
  redirect("/admin");
}

/**
 * Clears the cookie and, for a signed in operator, records the moment, so
 * a copy of the cookie stops working too. A request without a valid
 * session only clears its own cookie: it cannot sign the operator out.
 */
export async function signOut(): Promise<void> {
  if (await isSignedIn()) await recordAdminSignOut();
  const jar = await cookies();
  jar.set(SESSION_COOKIE, "", cookieOptions(0));
  redirect("/");
}
