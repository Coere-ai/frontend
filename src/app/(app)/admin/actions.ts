"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";

import { configuredCredentials, credentialsMatch, wrongGuessDelay } from "@/lib/auth/credentials";
import { cookieOptions } from "@/lib/auth/session";
import { SESSION_COOKIE, SESSION_MAX_AGE_SECONDS, issueSessionToken } from "@/lib/auth/session-token";
import { addressOf, logSecurityEvent } from "@/lib/security/events";
import { hitLimit, ipSubject } from "@/lib/security/limit";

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
 * Per-IP attempt budget: 10 in 15 minutes (LIMITS["admin_sign_in.ip"]).
 *
 * The 800 ms wait already makes each guess slow; this caps how many one
 * address gets at all, in the shared limiter, so it holds across server
 * instances. Before, each instance kept its own count in memory, and every
 * cold start gave a guesser 10 more. Repeated failures also block the
 * address for a while (security_note's automatic rules).
 */

export type SignInState = { error: string | null };

export async function signIn(_prev: SignInState, formData: FormData): Promise<SignInState> {
  const head = await headers();
  if (!(await hitLimit("admin_sign_in.ip", ipSubject(addressOf(head)))).allowed) {
    await logSecurityEvent("rate_limited", { headers: head, route: "/admin", reason: "Admin sign in limit for one address" });
    return { error: "Too many attempts. Try again in a few minutes." };
  }

  const username = String(formData.get("username") ?? "");
  const password = String(formData.get("password") ?? "");

  if (!configuredCredentials()) {
    // Said in the server log, where the owner looks, and not on the page.
    console.error("[admin] USER and PASSWORD must both be set for sign-in");
  }
  if (!credentialsMatch(username, password)) {
    await logSecurityEvent("admin_sign_in_failed", { headers: head, route: "/admin" });
    await wrongGuessDelay();
    return { error: REJECTED };
  }

  const jar = await cookies();
  jar.set(SESSION_COOKIE, issueSessionToken(), cookieOptions(SESSION_MAX_AGE_SECONDS));
  await logSecurityEvent("admin_sign_in", { headers: head, route: "/admin" });
  redirect("/admin");
}

export async function signOut(): Promise<void> {
  const jar = await cookies();
  jar.set(SESSION_COOKIE, "", cookieOptions(0));
  redirect("/");
}
