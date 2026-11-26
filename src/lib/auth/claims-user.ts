/**
 * The signed in account from a session's access token, as `getClaims`
 * returns it once it has checked the token's signature (user.ts,
 * `requireFramingUser`). Pure, so the tests pin it.
 */

export interface ClaimsAccount {
  id: string;
  email: string;
}

type ClaimsData = { claims: { sub?: unknown; email?: unknown; role?: unknown } } | null | undefined;

/** The account the claims name, or null when getClaims failed or the token is not a signed in person's. */
export function claimsUser(data: ClaimsData, error: unknown): ClaimsAccount | null {
  if (error || !data) return null;
  const { sub, email, role } = data.claims;
  if (role !== "authenticated" || typeof sub !== "string" || sub === "" || typeof email !== "string" || email === "") return null;
  return { id: sub, email };
}
