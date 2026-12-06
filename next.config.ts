import type { NextConfig } from "next";
import { cloudOrigin } from "./src/lib/v1/cloud/origin";
import { localeRedirects, localeRewrites } from "./src/site/i18n/routing";

/** Browser features no page of the site uses, off for every page and every frame in it. */
const PERMISSIONS_POLICY = [
  "camera=()",
  "microphone=()",
  "geolocation=()",
  "usb=()",
  "serial=()",
  "hid=()",
  "bluetooth=()",
  "midi=()",
  "magnetometer=()",
  "gyroscope=()",
  "accelerometer=()",
  "display-capture=()",
  "browsing-topics=()",
].join(", ");

const nextConfig: NextConfig = {
  reactCompiler: true,
  turbopack: {
    // Pin the workspace root so a stray lockfile above the repo is ignored.
    root: import.meta.dirname,
    // motion/react is framer-motion re-exported, but it also reads
    // `motion` off the whole module when it loads, which keeps the full
    // motion component, with drag and layout projection, in every page that
    // imports anything from it. framer-motion's own entry only re-exports,
    // so the site ships just the m components and the animation features it
    // uses (src/site/ui/site-motion.tsx). Same package, same version.
    resolveAlias: { "motion/react": "framer-motion" },
  },
  poweredByHeader: false,
  experimental: {
    // A careers application carries a resume of at most 4 MB through a
    // server action (src/lib/requests/resume.ts), with room for the form's
    // other fields. Vercel takes 4.5 MB a request at most.
    serverActions: { bodySizeLimit: "4.4mb" },
  },
  // The admin exports' two libraries read their own files at run time (pdfkit its font metrics),
  // so they load with Node's require on the server rather than bundled; only the export route uses them.
  serverExternalPackages: ["pdfkit", "exceljs"],
  // The screenshot tool (scripts/screenshots) runs next dev; its pictures never show the dev badge.
  ...(process.env.COERE_SCREENSHOTS ? { devIndicators: false as const } : {}),
  // The docs read their Markdown from disk when a page is drawn, so the
  // files must ship with the server build.
  outputFileTracingIncludes: {
    "/api/admin/export": ["./node_modules/pdfkit/js/data/**"],
    "/preview/resources": ["./src/site/content/docs/*.md"],
    "/preview/resources/[page]": ["./src/site/content/docs/*.md"],
    // Thin v4's apps/cloud runs in the front door's function, loaded by its file address (src/lib/v1/cloud/inproc.ts),
    // with the engine's model and wasm files; the host route reads the web build's manifest beside it.
    "/api/v1/cloud/[...path]": ["./vendor/coere-cloud/cloud.mjs", "./vendor/coere-cloud/assets/**", "./vendor/coere-cloud/app-manifest.json"],
    "/web-console/[[...path]]": ["./vendor/coere-cloud/app-manifest.json"],
  },
  /**
   * One address per page: https://www.coere.ai, no trailing slash. Vercel's
   * domain settings already send coere.ai to www with a 308, and Next sends
   * /about/ to /about (trailingSlash stays false). This rule is the same
   * redirect in code, so the apex can never serve a second copy of the site
   * if the domain settings change.
   */
  /**
   * Frames on the public pages: they may frame only this site (the live
   * demos under /preview/live) and Cal.com's booking page, which the Book a
   * demo pop up embeds (src/site/contact/cal-embed.ts; the embed always
   * frames app.cal.com), and only this site may frame them. So a
   * script slipped into a public page cannot open a frame of Coere's own
   * Console, which the extension lets coere.ai load for /dashboard alone
   * (docs/accounts.md 6.8). The private paths are left out here, since
   * src/proxy.ts gives each of them its own nonce policy, and two policies
   * on one answer would both apply. /welcome is one of them: it frames the
   * extension's onboarding as /dashboard frames its Console.
   *
   * Every answer also says not to guess content types, sends only the
   * origin to other sites, keeps HTTPS for two years on this host and its
   * subdomains (HSTS; not on the preload list, which is the owner's choice,
   * docs/launch.md), turns off the browser features the site never uses
   * (camera, microphone, location, USB and the like; clipboard stays, the
   * copy buttons use it), and keeps a page opened from another site from
   * reaching back into this one (COOP). The private paths get a frame
   * policy of their own from src/proxy.ts, which also sends
   * X-Frame-Options DENY.
   */
  async headers() {
    return [
      // Thin v4's Console web build (npm run sync:cloud): each build's folder is named by its hash.
      { source: "/app-assets/:hash([0-9a-f]{16})/:path*", headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }] },
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
          { key: "Permissions-Policy", value: PERMISSIONS_POLICY },
          { key: "Cross-Origin-Opener-Policy", value: "same-origin-allow-popups" },
          { key: "X-Permitted-Cross-Domain-Policies", value: "none" },
        ],
      },
      {
        source: "/:path((?!admin(?:/|$)|sign-in$|sign-up$|reset-password$|sign-out$|auth(?:/|$)|connect$|account$|welcome$|dashboard(?:/|$)).*)",
        headers: [
          { key: "Content-Security-Policy", value: "frame-src 'self' https://app.cal.com; frame-ancestors 'self'" },
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
        ],
      },
    ];
  },
  // English at its own addresses, the other languages under their code (src/site/i18n/routing.ts).
  // Thin v4's Console web build is served from public/app-assets/<hash>/
  // (npm run sync:cloud). Only with COERE_CLOUD_ORIGIN set (a local
  // apps/cloud on next dev) is it rewritten there. The cloud's API routes
  // are never rewritten; they meet the front door at
  // src/app/api/v1/cloud/[...path]/route.ts.
  async rewrites() {
    const cloud = cloudOrigin();
    const assets = cloud ? [{ source: "/app-assets/:path*", destination: `${cloud}/app-assets/:path*` }] : [];
    return { beforeFiles: assets, afterFiles: localeRewrites, fallback: [] };
  },
  async redirects() {
    return [
      ...localeRedirects,
      {
        source: "/:path*",
        has: [{ type: "host", value: "coere.ai" }],
        destination: "https://www.coere.ai/:path*",
        permanent: true,
      },
      // The developer waitlist has one address; the short and singular forms
      // people type lead to it. /developers has no page of its own yet.
      { source: "/developers", destination: "/developers/waitlist", permanent: false },
      { source: "/developer", destination: "/developers/waitlist", permanent: false },
      { source: "/developer/waitlist", destination: "/developers/waitlist", permanent: true },
      // The operator's panel moved from /statistics to /admin. Not permanent,
      // so no browser keeps the old address as gone for good. These run
      // before the proxy, which then guards /admin as usual.
      { source: "/statistics", destination: "/admin", permanent: false },
      { source: "/statistics/:path*", destination: "/admin/:path*", permanent: false },
    ];
  },
};

export default nextConfig;
