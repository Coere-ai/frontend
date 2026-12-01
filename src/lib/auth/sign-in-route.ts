/**
 * Which step a right password leads to (docs/accounts.md 3.3). Pure, so the
 * tests pin the rule every existing account depends on.
 *
 * - "password": signed in by the password alone. That is the answer while
 *   email is not set up (no device id, since the steps are off), before
 *   migration 20261203100000_email_auth runs (trust "missing"), and on a
 *   device the account trusts.
 * - "add_email": an account made before email codes adds and confirms an
 *   email first.
 * - "code": a device this account has not used in the last 30 days gets a
 *   code by email.
 */

export type SignInRoute = "password" | "code" | "add_email";

export function signInRoute(o: { deviceId: string | null; trust: boolean | "missing"; legacy: boolean }): SignInRoute {
  if (o.deviceId === null || o.trust === "missing") return "password";
  if (o.legacy) return "add_email";
  return o.trust ? "password" : "code";
}
