/**
 * apps/cloud's origin from COERE_CLOUD_ORIGIN, such as
 * `https://coere-cloud.vercel.app` (coere-v2 docs/design/v4-thin.md 7.1):
 * https only, or plain http to this computer outside production, with no
 * path. Null when unset or not one, and then the cloud routes answer 503
 * and `/app-assets` is not rewritten.
 *
 * Pure, and free of server-only imports, so next.config.ts reads it too.
 */
export function cloudOrigin(env: Readonly<Record<string, string | undefined>> = process.env): string | null {
  const raw = env.COERE_CLOUD_ORIGIN?.trim();
  if (!raw) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  const local = url.protocol === "http:" && (url.hostname === "localhost" || url.hostname === "127.0.0.1") && env.NODE_ENV !== "production";
  if ((url.protocol !== "https:" && !local) || url.pathname !== "/" || url.search || url.hash || url.username || url.password) return null;
  return url.origin;
}
