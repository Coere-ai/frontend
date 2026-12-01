import "server-only";

import { hitLimit, ipSubject, LIMITS } from "@/lib/security/limit";
import { addressOf, logSecurityEvent } from "@/lib/security/events";

import { WRONG_GUESS_DELAY_MS } from "./credentials";

/**
 * The limits on every sign in path and every check of a current password
 * (docs/accounts.md section 3.1): 10 tries in 15 minutes for each network
 * address, and 50 for each username, counted only from addresses still
 * within their own 10. One machine gets 10 guesses and cannot lock anyone
 * out; many machines aimed at one account get 50.
 *
 * Both are kept in the shared limiter (src/lib/security/limit.ts), so they
 * hold across every server instance. Before, they lived in each instance's
 * memory, and every cold start gave an address a fresh 10.
 */
export async function overLimit(headers: Headers, username: string | null): Promise<boolean> {
  const address = ipSubject(addressOf(headers));
  const byAddress = await hitLimit("sign_in.ip", address);
  let spent = !byAddress.allowed;
  if (!spent && username) spent = !(await hitLimit("sign_in.user", `username:${username}`)).allowed;
  if (spent) await logSecurityEvent("rate_limited", { headers, reason: byAddress.allowed ? "Sign in limit for one username" : "Sign in limit for one address" });
  return spent;
}

/**
 * Sign up's own limit: 10 accounts an hour from one address
 * (LIMITS["sign_up.ip"]), shared across server instances. Sign up needs
 * only a username and each new account gets a first build on Coere's key,
 * so a limit per instance let a script make accounts as fast as new
 * instances started. A school or an office behind one address still fits.
 * The site wide first build budget (reserve_spend) bounds the rest.
 */
export const SIGN_UPS_PER_ADDRESS = LIMITS["sign_up.ip"].max;
export const SIGN_UP_WINDOW_SECONDS = LIMITS["sign_up.ip"].windowSeconds;

/**
 * Counts one sign up attempt for the caller's address; true, and a
 * `rate_limited` event, when its hour is spent. With no address it answers
 * false and leaves the sign in limit (overLimit) to hold.
 */
export async function signUpOverLimit(headers: Headers): Promise<boolean> {
  const address = addressOf(headers);
  if (!address) return false;
  if ((await hitLimit("sign_up.ip", ipSubject(address))).allowed) return false;
  await logSecurityEvent("rate_limited", { headers, route: "/sign-up", reason: "Sign up limit for one address" });
  return true;
}

/**
 * The wait before a wrong answer. At least 800 ms, and long enough that every
 * wrong answer takes about the same total time, so a username that does not
 * exist (no Supabase Auth call) answers no faster than a wrong password (one call).
 */
const FLOOR_MS = 1500;

export function wrongAnswerDelay(startedAt: number): Promise<void> {
  const wait = Math.max(WRONG_GUESS_DELAY_MS, FLOOR_MS - (Date.now() - startedAt));
  return new Promise((resolve) => setTimeout(resolve, wait));
}
