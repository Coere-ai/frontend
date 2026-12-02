import { limitUnit } from "../security/ip";
import { ipSubject, LIMITS, type LimitAnswer, type LimitName } from "../security/limit-core";

/**
 * The rules behind the sign in and admin sign in limits (docs/security.md
 * 2), apart from the database so the tests hand them a stand in. The live
 * limiter is src/lib/security/limit.ts sharedLimits.
 */

export interface LimitDeps {
  hit(name: LimitName, subject: string): Promise<LimitAnswer>;
  peek(name: LimitName, subject: string): Promise<LimitAnswer>;
}

export type SignInLimit = { spent: false } | { spent: true; reason: "address" | "username" };

/** The mark for "this network signed in to this username lately". Null with no usable address. */
function knownSubject(username: string, address: string | null): string | null {
  const unit = limitUnit(address);
  return unit ? `known:${username}|${unit}` : null;
}

/**
 * One sign in try: 10 in 15 minutes for each address (an IPv6 /64 counts as
 * one), then 50 for each username, counted only from addresses still within
 * their own 10. Others spending a username's 50 cannot lock its owner out
 * of a network the owner signed in from lately: there the username budget
 * is passed over and only the address limit holds.
 */
export async function checkSignInLimit(d: LimitDeps, address: string | null, username: string | null): Promise<SignInLimit> {
  if (!(await d.hit("sign_in.ip", ipSubject(address))).allowed) return { spent: true, reason: "address" };
  if (!username) return { spent: false };
  if ((await d.hit("sign_in.user", `username:${username}`)).allowed) return { spent: false };
  const known = knownSubject(username, address);
  if (known && (await d.peek("sign_in.known", known)).hits > 0) return { spent: false };
  return { spent: true, reason: "username" };
}

/** After a right password: marks the network as one this username signs in from. */
export async function rememberSignIn(d: LimitDeps, address: string | null, username: string): Promise<void> {
  const known = knownSubject(username, address);
  if (known) await d.hit("sign_in.known", known);
}

const EVERYONE = "admin:all";

export type AdminGate = "ok" | "address" | "all";

/**
 * Whether the admin form may check this try: 10 tries in 15 minutes for
 * each address, and none at all once 30 tries from every address together
 * failed in the hour, unless the address is on SECURITY_ALLOW_IPS. The
 * admin password is one shared secret, so the ceiling for everyone is what
 * stops a guesser with many addresses.
 */
export async function adminSignInGate(d: LimitDeps, address: string | null, allowListed: boolean): Promise<AdminGate> {
  if (!(await d.hit("admin_sign_in.ip", ipSubject(address))).allowed) return "address";
  if (!allowListed && (await d.peek("admin_sign_in.all", EVERYONE)).hits >= LIMITS["admin_sign_in.all"].max) return "all";
  return "ok";
}

/** Counts one failed admin sign in toward the ceiling for everyone. */
export async function adminSignInFailed(d: LimitDeps): Promise<void> {
  await d.hit("admin_sign_in.all", EVERYONE);
}
