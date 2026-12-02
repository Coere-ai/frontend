/**
 * The caller's address as the platform reports it: the first entry of
 * x-forwarded-for, or x-real-ip. On Vercel the platform sets both and
 * drops what the client sent, so they can be trusted there; behind any
 * other host they can be forged, and docs/security.md says so.
 */
export function addressOf(headers: Headers): string | null {
  const fwd = headers.get("x-forwarded-for");
  return fwd?.split(",")[0]?.trim() || headers.get("x-real-ip") || null;
}
