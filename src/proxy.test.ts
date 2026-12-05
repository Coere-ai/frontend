import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import { NextRequest } from "next/server";

import { adminGate } from "./lib/auth/admin-gate";
import { SESSION_COOKIE, issueSessionToken } from "./lib/auth/session-token";
import { proxy } from "./proxy";

// The admin guard as the proxy applies it. USER is set by every shell, so
// each test states both values itself. No Supabase settings are set, so an
// account page's session refresh does nothing here.
beforeEach(() => {
  process.env.USER = "owner";
  process.env.PASSWORD = "correct horse";
  delete process.env.SUPABASE_URL;
  delete process.env.SUPABASE_PUBLISHABLE_KEY;
});

const BASE = "https://www.coere.ai";

function request(path: string, cookies: Record<string, string> = {}): NextRequest {
  const cookie = Object.entries(cookies)
    .map(([k, v]) => `${k}=${v}`)
    .join("; ");
  return new NextRequest(`${BASE}${path}`, { headers: cookie ? { cookie } : {} });
}

const admin = () => ({ [SESSION_COOKIE]: issueSessionToken() });
/** What an account session's cookie looks like; it must open nothing here. */
const account = { "sb-project-auth-token": "base64-eyJhY2Nlc3NfdG9rZW4iOiJ4In0", coere_signed_in: "1" };

test("the gate's answers for every kind of admin path", () => {
  assert.equal(adminGate("/admin", false), "page");
  assert.equal(adminGate("/admin/users", false), "home");
  assert.equal(adminGate("/admin/users", true), "page");
  assert.equal(adminGate("/api/admin/users", false), "not_found");
  assert.equal(adminGate("/api/admin", false), "not_found");
  assert.equal(adminGate("/api/admin/users", true), "api");
});

test("signed out, /admin is the sign in form with the nonce policy", async () => {
  const res = await proxy(request("/admin"));
  assert.equal(res.headers.get("x-middleware-next"), "1");
  assert.match(res.headers.get("content-security-policy") ?? "", /script-src 'self' 'nonce-[^']+' 'strict-dynamic'/);
  assert.match(res.headers.get("x-robots-tag") ?? "", /noindex/);
});

test("signed out, an admin page goes home and a data route answers 404", async () => {
  const page = await proxy(request("/admin/organizations/x"));
  assert.equal(page.status, 307);
  assert.equal(page.headers.get("location"), `${BASE}/`);
  const api = await proxy(request("/api/admin/users"));
  assert.equal(api.status, 404);
  assert.equal(api.headers.get("cache-control"), "no-store");
});

test("an account session never opens the admin panel", async () => {
  const page = await proxy(request("/admin/users", account));
  assert.equal(page.status, 307);
  const api = await proxy(request("/api/admin/statistics", account));
  assert.equal(api.status, 404);
});

/**
 * The token with its signature's first character changed. That character
 * carries six whole bits. The last one carries only four, and the old edit
 * changed the last two characters, which about once in a thousand tokens
 * decoded to the same signature, so the test let a valid cookie through.
 */
function editSignature(token: string): string {
  const dot = token.lastIndexOf(".");
  const first = token[dot + 1];
  return `${token.slice(0, dot + 1)}${first === "A" ? "B" : "A"}${token.slice(dot + 2)}`;
}

test("an edited signature always decodes to other bytes", () => {
  // Endings the old edit left decoding to the same bytes: a second to last A and a last B, C or D.
  for (const sig of ["A".repeat(41) + "AB", "Q".repeat(41) + "AD", "z".repeat(41) + "BA"]) {
    const token = `eyJ4IjoxfQ.${sig}`;
    const bytes = (t: string) => Buffer.from(t.slice(t.lastIndexOf(".") + 1), "base64url");
    assert.notDeepEqual(bytes(editSignature(token)), bytes(token));
  }
});

test("a forged or edited admin cookie is refused", async () => {
  const edited = editSignature(issueSessionToken());
  assert.equal((await proxy(request("/api/admin/users", { [SESSION_COOKIE]: edited }))).status, 404);
  assert.equal((await proxy(request("/api/admin/users", { [SESSION_COOKIE]: "x.y" }))).status, 404);
});

test("a changed password signs the admin out", async () => {
  const cookies = admin();
  process.env.PASSWORD = "a new password";
  assert.equal((await proxy(request("/api/admin/users", cookies))).status, 404);
});

test("signed in, pages pass with a fresh nonce and data routes pass noindex", async () => {
  const cookies = admin();
  const one = await proxy(request("/admin/users", cookies));
  const two = await proxy(request("/admin/users", cookies));
  assert.equal(one.headers.get("x-middleware-next"), "1");
  assert.notEqual(one.headers.get("content-security-policy"), two.headers.get("content-security-policy"));
  const api = await proxy(request("/api/admin/users", cookies));
  assert.equal(api.headers.get("x-middleware-next"), "1");
  assert.match(api.headers.get("x-robots-tag") ?? "", /noindex/);
});

test("the admin cookie is not an account session: account pages pass without it mattering", async () => {
  const res = await proxy(request("/dashboard", admin()));
  // The proxy only refreshes the account session and adds the policy; the
  // dashboard page itself decides, from the Supabase session alone.
  assert.equal(res.headers.get("x-middleware-next"), "1");
  assert.equal(res.headers.get("location"), null);
});

test("/welcome frames the allowed extension as /dashboard does, and no other page does", async () => {
  const id = "a".repeat(32);
  process.env.COERE_EXTENSION_IDS = id;
  try {
    for (const path of ["/welcome", "/dashboard", "/dashboard/memory"]) {
      const csp = (await proxy(request(path, { coere_ext: id }))).headers.get("content-security-policy") ?? "";
      assert.match(csp, new RegExp(`frame-src chrome-extension://${id}/`), path);
    }
    const account = (await proxy(request("/account", { coere_ext: id }))).headers.get("content-security-policy") ?? "";
    assert.doesNotMatch(account, /chrome-extension:/);
  } finally {
    delete process.env.COERE_EXTENSION_IDS;
  }
});

test("/sign-out is an account page: noindex and a nonce policy, with no extension frame", async () => {
  const answer = await proxy(request("/sign-out", { coere_ext: "a".repeat(32) }));
  assert.match(answer.headers.get("content-security-policy") ?? "", /nonce-/);
  assert.doesNotMatch(answer.headers.get("content-security-policy") ?? "", /chrome-extension:/);
  assert.equal(answer.headers.get("x-robots-tag"), "noindex, nofollow, noarchive");
});

test("the public frame headers in next.config.ts leave every page the proxy gives a policy to alone", async () => {
  const { getPathMatch } = await import("next/dist/shared/lib/router/utils/path-match.js");
  const nextConfig = (await import("../next.config")).default;
  const rules = ((await nextConfig.headers?.()) ?? []).filter((rule) => rule.headers.some((h) => /^(content-security-policy|x-frame-options)$/i.test(h.key)));
  const framed = (path: string) => rules.some((rule) => getPathMatch(rule.source, { strict: true })(path) !== false);
  // Two policies on one answer both apply, so the public frame-src 'self' would block the extension frame.
  for (const path of ["/welcome", "/dashboard", "/dashboard/memory", "/sign-in", "/sign-up", "/reset-password", "/sign-out", "/connect", "/account", "/admin", "/admin/users"]) {
    assert.equal(framed(path), false, path);
  }
  for (const path of ["/", "/about", "/install", "/welcome-pack", "/accounts"]) assert.equal(framed(path), true, path);
});

test("a public page passes the front door untouched: no policy, no header added", async () => {
  for (const path of ["/", "/about", "/blog/what-is-memory", "/api/v1/account", "/de/about"]) {
    const res = await proxy(request(path));
    assert.equal(res.headers.get("x-middleware-next"), "1", path);
    assert.equal(res.headers.get("content-security-policy"), null, path);
    assert.equal(res.headers.get("x-robots-tag"), null, path);
  }
});

test("a scanner probe or an attack pattern answers a plain 404 before any page", async () => {
  for (const path of ["/wp-login.php", "/.env", "/.git/config", "/phpmyadmin/", "/admin/../.env", "/api/v1/account?id=1%20union%20select%20password%20from%20users"]) {
    const res = await proxy(request(path));
    assert.equal(res.status, 404, path);
    assert.equal(res.headers.get("cache-control"), "no-store", path);
    assert.equal(await res.text(), "Not found", path);
  }
});

test("the matcher sends every page and API route through the front door, and no built asset", async () => {
  const { config } = await import("./proxy");
  const { getPathMatch } = await import("next/dist/shared/lib/router/utils/path-match.js");
  const seen = (path: string) => config.matcher.some((m: string) => getPathMatch(m, { strict: true, regexModifier: (r: string) => r })(path) !== false);
  for (const path of ["/", "/about", "/admin", "/admin/users", "/api/admin/users", "/api/v1/account", "/api/site/track", "/sign-in", "/dashboard/memory", "/wp-login.php", "/.env", "/xmlrpc.php"]) {
    assert.equal(seen(path), true, path);
  }
  for (const path of ["/_next/static/chunks/a.js", "/_next/image", "/favicon.ico", "/robots.txt", "/brand/logo.svg", "/fonts/geist.woff2", "/preview/live/demo.html"]) {
    assert.equal(seen(path), false, path);
  }
});

test("every answer carries the site wide security headers, and private pages refuse every frame", async () => {
  const nextConfig = (await import("../next.config")).default;
  const all = ((await nextConfig.headers?.()) ?? []).find((rule) => rule.source === "/:path*");
  const header = (key: string) => all?.headers.find((h) => h.key.toLowerCase() === key)?.value ?? "";
  assert.match(header("strict-transport-security"), /max-age=63072000; includeSubDomains/);
  assert.match(header("permissions-policy"), /camera=\(\).*microphone=\(\).*geolocation=\(\)/);
  assert.equal(header("x-content-type-options"), "nosniff");
  assert.equal(header("cross-origin-opener-policy"), "same-origin-allow-popups");
  for (const path of ["/sign-in", "/sign-up", "/reset-password"]) {
    const page = await proxy(request(path));
    assert.equal(page.headers.get("x-frame-options"), "DENY", path);
    assert.match(page.headers.get("content-security-policy") ?? "", /frame-ancestors 'none'/, path);
  }
});

test("only Coere's own extension pages may frame a shell page, and every other page refuses every frame", async () => {
  const id = "c".repeat(32);
  const other = "d".repeat(32);
  process.env.COERE_EXTENSION_IDS = `${id},${other}`;
  try {
    for (const path of ["/dashboard?shell=ext", "/dashboard/library?shell=ext", "/dashboard/popup?shell=popup", "/welcome?shell=ext"]) {
      const res = await proxy(request(path));
      const csp = res.headers.get("content-security-policy") ?? "";
      assert.match(csp, new RegExp(`frame-ancestors 'self' chrome-extension://${id} chrome-extension://${other};`), path);
      assert.equal(res.headers.get("x-frame-options"), null, path);
      assert.match(csp, /nonce-/, path);
    }
    for (const path of ["/dashboard", "/dashboard/memory", "/welcome", "/dashboard?shell=evil", "/account?shell=ext", "/sign-in?shell=ext", "/connect?shell=ext", "/admin?shell=ext"]) {
      const res = await proxy(request(path));
      assert.match(res.headers.get("content-security-policy") ?? "", /frame-ancestors 'none'/, path);
      assert.equal(res.headers.get("x-frame-options"), "DENY", path);
    }
  } finally {
    delete process.env.COERE_EXTENSION_IDS;
  }
});

test("the cloud's API routes pass the front door to their own route, and its Console files are rewritten to apps/cloud", async () => {
  const res = await proxy(request("/api/v1/cloud/state"));
  assert.equal(res.headers.get("x-middleware-next"), "1");
  assert.equal(res.headers.get("content-security-policy"), null);
  const nextConfig = (await import("../next.config")).default;
  process.env.COERE_CLOUD_ORIGIN = "https://cloud.fake";
  try {
    const rewrites = (await nextConfig.rewrites?.()) as { beforeFiles: Array<{ source: string; destination: string }>; afterFiles: Array<{ source: string }> };
    assert.deepEqual(rewrites.beforeFiles, [{ source: "/app-assets/:path*", destination: "https://cloud.fake/app-assets/:path*" }]);
    assert.equal([...rewrites.beforeFiles, ...rewrites.afterFiles].some((r) => r.source.startsWith("/api/v1/cloud")), false);
    process.env.COERE_CLOUD_ORIGIN = "http://cloud.fake";
    assert.deepEqual(((await nextConfig.rewrites?.()) as { beforeFiles: unknown[] }).beforeFiles, [], "plain http is never an origin");
  } finally {
    delete process.env.COERE_CLOUD_ORIGIN;
  }
});

test("a shell's frame and the popup get thin v4's web Console at the same address; a tab keeps the frame until COERE_WEB_CONSOLE", async () => {
  const rewritten = (res: Response) => res.headers.get("x-middleware-rewrite");
  for (const path of ["/dashboard?shell=ext", "/dashboard/library?shell=ext", "/welcome?shell=ext&step=build", "/dashboard/popup?shell=popup", "/dashboard/popup"]) {
    const res = await proxy(request(path));
    assert.equal(rewritten(res), `${BASE}/web-console${path}`, path);
    const csp = res.headers.get("content-security-policy") ?? "";
    assert.match(csp, /script-src 'self' 'nonce-[^']+' 'strict-dynamic'/, path);
    assert.match(csp, /frame-src 'self'/, path);
  }
  for (const path of ["/dashboard", "/dashboard/memory", "/welcome", "/dashboard?shell=evil"]) assert.equal(rewritten(await proxy(request(path))), null, path);
  process.env.COERE_WEB_CONSOLE = "1";
  try {
    assert.equal(rewritten(await proxy(request("/dashboard/memory"))), `${BASE}/web-console/dashboard/memory`);
    assert.equal(rewritten(await proxy(request("/welcome"))), `${BASE}/web-console/welcome`);
    assert.equal(rewritten(await proxy(request("/account"))), null);
  } finally {
    delete process.env.COERE_WEB_CONSOLE;
  }
});

test("the web Console's host route answers only through the rewrite", async () => {
  for (const path of ["/web-console", "/web-console/dashboard", "/web-console/welcome?shell=ext"]) assert.equal((await proxy(request(path))).status, 404, path);
});
