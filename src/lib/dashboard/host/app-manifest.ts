import type { HostPage } from "./web-console";

/**
 * Which web build the host pages load (coere-v2 docs/design/v4-thin.md
 * 3.2). apps/cloud serves the Console's web build under
 * `/app-assets/<hash>/`, immutable, and its manifest at
 * `/app-assets/manifest.json`, never cached (coere-v2
 * `apps/cloud/build/app-assets.ts`): `{ hash, base, entries: { dashboard,
 * welcome, popup } }`. The site reads the manifest from apps/cloud on the
 * server and keeps it for 30 seconds per instance, so a new apps/cloud
 * deploy reaches the pages within that and the site needs no deploy of
 * its own. The browser reaches the files through the site's own
 * `/app-assets/*` rewrite (next.config.ts), so the policy's `'self'` and
 * the nonce cover them.
 */

export interface AppManifest {
  hash: string;
  base: string;
  entries: Record<HostPage, string>;
}

const HASH = /^[0-9a-f]{16}$/;
const ENTRY = /^assets\/[A-Za-z0-9_.-]+\.js$/;

/** The manifest when it has the shape the pages can use, else null. Only paths under the build's own folder pass. */
export function readAppManifest(value: unknown): AppManifest | null {
  if (typeof value !== "object" || value === null) return null;
  const m = value as { hash?: unknown; base?: unknown; entries?: unknown };
  if (typeof m.hash !== "string" || !HASH.test(m.hash) || m.base !== `/app-assets/${m.hash}/`) return null;
  if (typeof m.entries !== "object" || m.entries === null) return null;
  const entries = m.entries as Record<string, unknown>;
  const out = {} as Record<HostPage, string>;
  for (const page of ["dashboard", "welcome", "popup"] as const) {
    const file = entries[page];
    if (typeof file !== "string" || !ENTRY.test(file)) return null;
    out[page] = file;
  }
  return { hash: m.hash, base: m.base, entries: out };
}

/** The entry script's address for a page. */
export const entryScript = (m: AppManifest, page: HostPage): string => `${m.base}${m.entries[page]}`;

export const MANIFEST_TTL_MS = 30_000;

export interface ManifestLoader {
  get(): Promise<AppManifest | null>;
}

/**
 * Reads the manifest from apps/cloud at most every 30 seconds. A failed
 * read keeps the last good one, so a blip in apps/cloud does not take the
 * pages down; with none ever read it answers null.
 */
export function manifestLoader(o: { origin: () => string | null; fetch: typeof fetch; now: () => number; ttlMs?: number }): ManifestLoader {
  let held: { at: number; manifest: AppManifest } | null = null;
  let pending: Promise<AppManifest | null> | null = null;
  const ttl = o.ttlMs ?? MANIFEST_TTL_MS;

  const load = async (): Promise<AppManifest | null> => {
    const origin = o.origin();
    if (!origin) return null;
    try {
      const res = await o.fetch(`${origin}/app-assets/manifest.json`, { cache: "no-store", redirect: "manual", signal: AbortSignal.timeout(2_000) });
      if (!res.ok) return held?.manifest ?? null;
      const manifest = readAppManifest(await res.json());
      if (!manifest) return held?.manifest ?? null;
      held = { at: o.now(), manifest };
      return manifest;
    } catch {
      return held?.manifest ?? null;
    }
  };

  return {
    async get() {
      if (held && o.now() - held.at < ttl) return held.manifest;
      pending ??= load().finally(() => {
        pending = null;
      });
      return pending;
    },
  };
}
