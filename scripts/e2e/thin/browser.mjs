// Chromium for the thin v4 walkthrough: the fake thin build of the
// extension on a fresh profile, www.coere.ai mapped to the local site's
// https proxy, every AI host mapped to coere-v2's fake sites, localhost
// kept (the fake Supabase's signed upload address), and every other name
// going nowhere. Both certificates are trusted by key hash only.

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SITE_HOST } from "../../screenshots/lib/host-proxy.mjs";

export async function launchThin(playwright, { extensionDir, proxy, gate, sites, supabaseSpki, profile }) {
  const dir = profile ?? mkdtempSync(join(tmpdir(), "coere-thin-profile-"));
  const rules = [`MAP ${SITE_HOST} 127.0.0.1:${(gate ?? proxy).port}`, ...sites.hosts.map((h) => `MAP ${h} 127.0.0.1:${sites.port}`), "EXCLUDE localhost", "MAP * ~NOTFOUND"].join(", ");
  const context = await playwright.chromium.launchPersistentContext(dir, {
    channel: "chromium",
    headless: true,
    viewport: { width: 1280, height: 860 },
    args: [
      `--disable-extensions-except=${extensionDir}`,
      `--load-extension=${extensionDir}`,
      "--no-proxy-server",
      `--host-resolver-rules=${rules}`,
      `--ignore-certificate-errors-spki-list=${[proxy.spki, sites.spki, supabaseSpki].filter(Boolean).join(",")}`,
    ],
  });
  return {
    context,
    profile: dir,
    close: async ({ keep = false } = {}) => {
      await context.close();
      if (!keep && !profile) rmSync(dir, { recursive: true, force: true });
    },
  };
}

/** Waits for a tab whose address matches, across every tab of the context. */
export async function tabMatching(context, pattern, timeoutMs = 60_000) {
  const end = Date.now() + timeoutMs;
  for (;;) {
    const tab = context.pages().find((p) => pattern.test(p.url()));
    if (tab) return tab;
    if (Date.now() > end) throw new Error(`no tab matching ${pattern} in ${context.pages().map((p) => p.url()).join(", ")}`);
    await new Promise((r) => setTimeout(r, 250));
  }
}

/** The extension's service worker, for reading its storage. */
export async function worker(context, extensionId, timeoutMs = 30_000) {
  const end = Date.now() + timeoutMs;
  for (;;) {
    const w = context.serviceWorkers().find((s) => s.url().startsWith(`chrome-extension://${extensionId}/`));
    if (w) return w;
    if (Date.now() > end) throw new Error("the extension's worker did not start");
    await new Promise((r) => setTimeout(r, 250));
  }
}

/** Polls `fn` until it answers something truthy; throws with `what` after the time. */
export async function until(fn, what, timeoutMs = 60_000, everyMs = 500) {
  const end = Date.now() + timeoutMs;
  let last;
  for (;;) {
    try {
      last = await fn();
      if (last) return last;
    } catch (e) {
      last = e;
    }
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}${last instanceof Error ? `: ${last.message}` : ""}`);
    await new Promise((r) => setTimeout(r, everyMs));
  }
}
