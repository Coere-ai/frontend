import { NextResponse, type NextFetchEvent, type NextRequest } from "next/server";

import { adminGate } from "@/lib/auth/admin-gate";
import { SESSION_COOKIE, verifySessionToken } from "@/lib/auth/session-token";
import { shellFrameAncestors } from "@/lib/dashboard/host/frame-ancestors";
import { frameExtensionId, frameSource } from "@/lib/dashboard/host/frame-id";
import { servesWebConsole, WEB_CONSOLE_PATH } from "@/lib/dashboard/host/web-console";
import { createNoteFolder } from "@/lib/security/blocklist";
import { addressOf } from "@/lib/security/address";
import { frontDoor, type FrontDoorDeps } from "@/lib/security/front-door";
import { blocklist, noteFromProxy, proxyUpkeep } from "@/lib/security/proxy-db";
import { EXTENSION_COOKIE } from "@/lib/supabase/cookie-options";
import { refreshSession } from "@/lib/supabase/refresh";

/**
 * The front door for every request, then the gate in front of the private
 * pages.
 *
 * First, for every path but the built assets (see the matcher), the front
 * door (src/lib/security/front-door.ts): a blocked address gets a plain
 * 403 and a request that matches a suspicious pattern a plain 404, each
 * noted in the security log after the answer. The block list is held in
 * memory and read again about every 30 seconds, so this costs no database
 * read per request. A public page then passes on untouched: it is served
 * exactly as it was built, static, with no header added here.
 *
 * The rest is for the private pages alone. This is a second gate, never
 * the only one. Every admin page, action and data route checks the admin
 * session again on the server.
 *
 * The admin panel, signed out:
 *   /admin             passes, because signed out that page IS the form
 *   /admin/anything    goes to the home page, not to a login screen or a
 *                      401, either of which would confirm something is there
 *   /api/admin/...     answers 404, not 401, for the same reason
 *
 * Only the admin cookie (USER and PASSWORD) opens the panel. An account
 * session never does, and the admin paths never refresh one. The old
 * /statistics addresses are sent to /admin by next.config.ts, which runs
 * before this file.
 *
 * Everything here is also marked noindex, and every page gets a per-request
 * nonce Content-Security-Policy.
 *
 * The account pages (sign in, sign up, /connect, /account, the
 * person's dashboard) pass through here too, for two things only: the
 * Supabase session is refreshed before they render, and they get the same
 * nonce policy and noindex. Who may see what is decided by each page, action
 * and route itself. A dashboard or welcome address that gets thin v4's web
 * Console (web-console.ts) is rewritten to its host route, which only that
 * rewrite reaches.
 */

const NOINDEX = "noindex, nofollow, noarchive";

/**
 * The dashboard's policy. Next reads the nonce out of the request's own
 * `content-security-policy` header while it renders and stamps it on every
 * script it emits, so this is set on the request as well as the response.
 * `'strict-dynamic'` then lets those scripts load the hashed chunks, while an
 * injected script, with no nonce and no trusted loader, never runs. Frames are
 * same origin only, except on /dashboard, which frames the extension's own
 * Console: there `frameSrc` names exactly that one extension's origin.
 * Nothing may frame these pages, except thin v4's shell pages
 * (`/dashboard` and `/welcome` with `?shell=`), which Coere's own extension
 * pages frame: there `frameAncestors` names them (frame-ancestors.ts).
 */
function buildCsp(nonce: string, isDev: boolean, frameSrc: string | null = null, frameAncestors: string[] | null = null): string {
  const directives: Array<[string, string[]]> = [
    ["default-src", ["'self'"]],
    // `https:` is the fallback for browsers that do not know strict-dynamic;
    // React's dev tooling needs eval, in development only.
    ["script-src", ["'self'", `'nonce-${nonce}'`, "'strict-dynamic'", "https:", ...(isDev ? ["'unsafe-eval'"] : [])]],
    // For the inline style attributes React writes; a nonce cannot cover those.
    ["style-src", ["'self'", "'unsafe-inline'"]],
    ["img-src", ["'self'", "data:", "blob:", "https://lh3.googleusercontent.com"]],
    ["font-src", ["'self'"]],
    ["connect-src", ["'self'", ...(isDev ? ["ws:", "wss:"] : [])]],
    ["object-src", ["'none'"]],
    ["base-uri", ["'none'"]],
    // Continue with Google posts here and is sent on to Supabase, then Google: a form's redirects must be allowed too.
    ["form-action", ["'self'", ...googleFormTargets()]],
    ["frame-ancestors", frameAncestors ?? ["'none'"]],
    ["frame-src", frameSrc ? [frameSrc] : ["'self'"]],
  ];
  const policy = directives.map(([name, values]) => `${name} ${values.join(" ")}`).join("; ");
  return isDev ? policy : `${policy}; upgrade-insecure-requests`;
}

function notFound(): NextResponse {
  return new NextResponse("Not found", {
    status: 404,
    headers: { "cache-control": "no-store", "x-robots-tag": NOINDEX },
  });
}

/** Where Continue with Google's form goes after this site, while GOOGLE_AUTH=1. */
function googleFormTargets(): string[] {
  if (process.env.GOOGLE_AUTH !== "1") return [];
  try {
    return [new URL(process.env.SUPABASE_URL ?? "").origin, "https://accounts.google.com"];
  } catch {
    return [];
  }
}

/** The private account paths, which get a session refresh and the nonce policy. */
const ACCOUNT_PATH = /^\/(sign-in|sign-up|reset-password|sign-out|connect|account|welcome|get-coere)$|^\/dashboard(\/|$)/;

/** The dashboard and welcome host pages, the two places an extension frame may load. */
const DASHBOARD_PATH = /^\/dashboard(\/|$)|^\/welcome$/;

/**
 * The extension the dashboard may frame: the `coere_ext` cookie's id when
 * the server allows it, the same rule the host page uses to decide what to
 * frame. Anywhere else, no extension frame at all.
 */
function dashboardFrame(request: NextRequest): string | null {
  if (!DASHBOARD_PATH.test(request.nextUrl.pathname)) return null;
  const id = frameExtensionId(request.cookies.get(EXTENSION_COOKIE)?.value, {
    ids: process.env.COERE_EXTENSION_IDS,
    production: process.env.NODE_ENV === "production",
  });
  return frameSource(id);
}

/** A fresh 16 byte nonce, well past the 128 bits the CSP spec asks for. */
function newNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes));
}

/**
 * An account page: refresh the session first, so the request headers built
 * after it carry the new cookies to the page, then add the policy. Every
 * account page renders per request (it reads the session), which a nonce
 * needs anyway.
 */
async function accountPage(request: NextRequest): Promise<NextResponse> {
  const refreshed = await refreshSession(request);
  const { pathname, searchParams } = request.nextUrl;
  // Thin v4's web Console (web-console.ts): the same address, answered by the bare host document.
  if (servesWebConsole(pathname, searchParams)) {
    const to = new URL(`${WEB_CONSOLE_PATH}${pathname}${request.nextUrl.search}`, request.url);
    return refreshed.apply(withNonce(request, null, shellAncestors(request), to));
  }
  return refreshed.apply(withNonce(request, dashboardFrame(request), shellAncestors(request)));
}

/** Who may frame this answer: Coere's extension pages on a shell page, else null for nobody. */
function shellAncestors(request: NextRequest): string[] | null {
  return shellFrameAncestors(request.nextUrl.pathname, request.nextUrl.searchParams, {
    ids: process.env.COERE_EXTENSION_IDS,
    production: process.env.NODE_ENV === "production",
  });
}

/** Passes the request on, or to `rewrite`, with a fresh nonce policy on the request and the answer, and noindex. */
function withNonce(request: NextRequest, frameSrc: string | null = null, frameAncestors: string[] | null = null, rewrite: URL | null = null): NextResponse {
  const nonce = newNonce();
  const csp = buildCsp(nonce, process.env.NODE_ENV === "development", frameSrc, frameAncestors);

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("content-security-policy", csp);

  const response = rewrite ? NextResponse.rewrite(rewrite, { request: { headers: requestHeaders } }) : NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set("content-security-policy", csp);
  // frame-ancestors 'none' says the same to every current browser; this is for the old ones. A shell page
  // has none: X-Frame-Options cannot name an extension, and a browser that knows CSP ignores it anyway.
  if (frameAncestors === null) response.headers.set("x-frame-options", "DENY");
  response.headers.set("x-robots-tag", NOINDEX);
  return response;
}

/** The admin paths the gate below looks after. Keep in step with adminGate. */
const ADMIN_PATH = /^\/(api\/)?admin(\/|$)/;

const folder = createNoteFolder();

/** The front door's parts on a live request. Tests hand frontDoor their own. */
function liveDoor(event: NextFetchEvent | undefined): FrontDoorDeps {
  const later = (p: Promise<unknown>) => {
    if (event) event.waitUntil(p.catch(() => undefined));
    else void p.catch(() => undefined);
  };
  return {
    isBlocked: (address, background) => blocklist.isBlocked(address, background),
    fold: (kind, unit, auto) => folder.take(`${kind}|${auto ? "counted" : "weightless"}|${unit ?? "unknown"}`, kind),
    note: noteFromProxy,
    later,
  };
}

function refusal(status: 403 | 404, body: string): NextResponse {
  return new NextResponse(body, {
    status,
    headers: { "cache-control": "no-store", "content-type": "text/plain; charset=utf-8", "x-robots-tag": NOINDEX },
  });
}

export async function proxy(request: NextRequest, event?: NextFetchEvent): Promise<NextResponse> {
  const { pathname, search } = request.nextUrl;
  const adminSession = verifySessionToken(request.cookies.get(SESSION_COOKIE)?.value);
  const door = await frontDoor(
    {
      pathname,
      search,
      address: addressOf(request.headers),
      userAgent: request.headers.get("user-agent"),
      country: request.headers.get("x-vercel-ip-country"),
      admin: adminSession,
      fetchSite: request.headers.get("sec-fetch-site"),
    },
    liveDoor(event),
  );
  const upkeep = proxyUpkeep();
  if (upkeep) {
    if (event) event.waitUntil(upkeep);
    else void upkeep;
  }
  if (door) return refusal(door.status, door.body);

  // The web Console's host route answers only through the rewrite above, never by its own name.
  if (pathname === WEB_CONSOLE_PATH || pathname.startsWith(`${WEB_CONSOLE_PATH}/`)) return notFound();
  if (ACCOUNT_PATH.test(pathname)) return accountPage(request);
  if (!ADMIN_PATH.test(pathname)) return NextResponse.next();

  const gate = adminGate(pathname, adminSession);
  if (gate === "not_found") return notFound();
  if (gate === "home") return NextResponse.redirect(new URL("/", request.url));
  if (gate === "api") {
    const response = NextResponse.next();
    response.headers.set("x-robots-tag", NOINDEX);
    return response;
  }
  return withNonce(request);
}

export const config = {
  // Every path but the built assets and the files a browser fetches beside a
  // page, so the front door sees every page, API route and probe. Public
  // pages pass through untouched and stay static. A blocked address still
  // gets those asset files; it gets no page or API answer.
  matcher: [
    "/((?!_next/static|_next/image|favicon\\.ico|robots\\.txt|sitemap\\.xml|.*\\.(?:css|js|mjs|map|png|jpe?g|gif|webp|avif|svg|ico|woff2?|ttf|txt|json|html|webmanifest)$).*)",
  ],
};
