/**
 * Where Get started, Add to Chrome and Install again lead: the Chrome Web
 * Store listing once COERE_STORE_URL names it, else the site's /install page.
 */
export function storeRule(env: Record<string, string | undefined> = process.env): string {
  return env.COERE_STORE_URL || "/install";
}

/** The same as an absolute address, for a redirect. */
export function storeAddress(base: string, env: Record<string, string | undefined> = process.env): URL {
  return new URL(storeRule(env), base);
}
