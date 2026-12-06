import { NextResponse, type NextRequest } from "next/server";

import { safeNext } from "@/lib/auth/next-path";
import { entryScript, manifestLoader } from "@/lib/dashboard/host/app-manifest";
import { helloCandidates } from "@/lib/dashboard/host/frame-id";
import { everConnected, pageAccount } from "@/lib/dashboard/host/page-account";
import { hostDocument, hostPageOf, shellOf, unavailableDocument } from "@/lib/dashboard/host/web-console";
import { EXTENSION_COOKIE } from "@/lib/supabase/cookie-options";
import { cloudFetch, cloudTarget } from "@/lib/v1/cloud/inproc";

// The web Console's host document for /dashboard, its sections, /dashboard/popup and /welcome
// (coere-v2 docs/design/v4-thin.md 3.1 to 3.3; src/lib/dashboard/host/web-console.ts). The proxy
// rewrites those addresses here when they get the web Console, with the nonce policy on the request,
// and answers this path 404 when it is asked for by name. A tab must be signed in on the site; a
// thin v4 shell's frame may arrive with no session yet, since it signs in by trading its ticket.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const manifests = manifestLoader({ origin: () => cloudTarget(), fetch: (input, init) => cloudFetch(String(input), init), now: Date.now });

const HEADERS = { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex, nofollow, noarchive" };

export async function GET(req: NextRequest, ctx: RouteContext<"/web-console/[[...path]]">): Promise<Response> {
  const url = req.nextUrl;
  // The site's own path from the segments, since the request's address may be the one the browser asked for.
  const parts = (await ctx.params).path ?? [];
  const path = `/${parts.map((p) => encodeURIComponent(p)).join("/")}`;
  const page = hostPageOf(path);
  const nonce = req.headers.get("x-nonce");
  if (!page || !nonce) return new Response("Not found", { status: 404, headers: { "cache-control": "no-store" } });

  const shell = shellOf(url.searchParams);
  const account = await pageAccount(req.headers.get("cookie"));
  if (!account && !shell) {
    const next = safeNext(`${path}${url.search}`);
    return NextResponse.redirect(new URL(`/sign-in?next=${encodeURIComponent(next)}`, url.origin), 303);
  }

  // A tab (no shell) for an account that never connected Coere has nothing to show yet: Download Coere instead.
  // A shell's frame comes from Coere itself, so it never meets this.
  if (page === "dashboard" && !shell && account && !(await everConnected(account.userId))) {
    return NextResponse.redirect(new URL("/get-coere", url.origin), 303);
  }

  const manifest = await manifests.get();
  if (!manifest) return new Response(unavailableDocument(), { status: 503, headers: HEADERS });

  const rules = { ids: process.env.COERE_EXTENSION_IDS, production: process.env.NODE_ENV === "production" };
  const candidates = helloCandidates(req.cookies.get(EXTENSION_COOKIE)?.value, rules);
  return new Response(hostDocument({ page, script: entryScript(manifest, page), candidates, account, nonce }), { status: 200, headers: HEADERS });
}
