import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { after } from "next/server";

import { serverErrors } from "@/lib/dev-errors/server";

import { cloudOrigin } from "./origin";

/**
 * coere-v2's apps/cloud inside this deployment (coere-v2
 * docs/design/v4-thin.md 13.11). `npm run sync:cloud` builds apps/cloud's
 * route handlers from a coere-v2 commit into one module,
 * `vendor/coere-cloud/cloud.mjs`, with the engine's model and wasm files
 * beside it and the Console's web build in `public/app-assets`. The front
 * door keeps every check it makes, then hands the signed request to the
 * module's `dispatch` in this process instead of sending it to a second
 * project. With `COERE_CLOUD_ORIGIN` set (a local apps/cloud on next dev),
 * calls still go there.
 *
 * The module is loaded by its file address, outside the site's bundler, so
 * Node itself resolves `node:sqlite`. Its `after` is this site's, handed in,
 * so work after an answer runs in this request's scope, and so is
 * `__coereServerError`, which writes a fault it records to the Dev page.
 */

/** The address the front door forwards to when apps/cloud runs in this process. It never leaves the process. */
export const IN_PROCESS_ORIGIN = "https://cloud.in-process.invalid";

export const VENDOR_DIR = "vendor/coere-cloud";

const vendor = (...parts: string[]) => join(process.cwd(), VENDOR_DIR, ...parts);

/** True when the vendored module is in this deployment. */
export function inProcessCloud(): boolean {
  return existsSync(vendor("cloud.mjs"));
}

type CloudModule = { dispatch(req: Request): Promise<Response>; CLOUD_COMMIT: string };
let loading: Promise<CloudModule> | null = null;

function load(): Promise<CloudModule> {
  loading ??= (async () => {
    process.env.COERE_CLOUD_ASSETS ??= vendor("assets");
    (globalThis as { __coereCloudAfter?: (work: () => unknown) => void }).__coereCloudAfter = (work) => after(async () => void (await work()));
    // A fault apps/cloud records (a failed build step) goes to the admin Dev page with source 'server'.
    (globalThis as { __coereServerError?: (e: { route: string; message: string }) => void }).__coereServerError = (e) => {
      const write = () => serverErrors.record({ route: String(e.route), message: String(e.message) });
      try {
        after(write);
      } catch {
        // Outside a request's scope: write now.
        void write();
      }
    };
    return (await import(/* webpackIgnore: true */ pathToFileURL(vendor("cloud.mjs")).href)) as CloudModule;
  })();
  loading.catch(() => (loading = null));
  return loading;
}

/**
 * The front door's fetch: a request to the in-process origin is answered
 * by apps/cloud's route in this process, and its web build's manifest from
 * the vendored file; any other address is fetched.
 */
export async function cloudFetch(input: string, init: RequestInit = {}): Promise<Response> {
  if (!input.startsWith(`${IN_PROCESS_ORIGIN}/`)) return fetch(input, init);
  const url = new URL(input);
  if (url.pathname === "/app-assets/manifest.json") {
    const text = await readFile(vendor("app-manifest.json"), "utf8").catch(() => null);
    return text === null ? new Response(null, { status: 404 }) : new Response(text, { headers: { "content-type": "application/json" } });
  }
  // A Request takes no cache mode or redirect rule worth keeping in process.
  const rest: RequestInit = { ...init };
  delete rest.cache;
  delete rest.redirect;
  return (await load()).dispatch(new Request(input, rest));
}

/** Where the front door sends a call: `COERE_CLOUD_ORIGIN` when set, else apps/cloud in this process when it is vendored here, else nowhere (503). */
export function cloudTarget(): string | null {
  return cloudOrigin() ?? (inProcessCloud() ? IN_PROCESS_ORIGIN : null);
}
