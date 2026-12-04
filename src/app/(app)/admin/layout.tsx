import type { Metadata } from "next";
import { Geist_Mono } from "next/font/google";

import { AdminFrame } from "@/admin/admin-shell";
import { isSignedIn } from "@/lib/auth/session";

import "@/stats/stats.css";

/** The panel's partner face, for figures, counts and chart labels. Loaded here only, so no public page fetches it. */
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"], display: "swap" });

/**
 * The operator's panel. It sits outside the (site) group, so it has no navbar
 * or footer and the tracking beacon never mounts here. The `.stats` wrapper
 * scopes the panel's colour tokens, so nothing in stats.css reaches a public
 * page. The panel is always dark.
 */
export const metadata: Metadata = {
  title: "Admin",
  // Never index it, never follow anything on it, never keep a cached copy.
  robots: { index: false, follow: false, nocache: true, noarchive: true, googleBot: { index: false, follow: false } },
};

/**
 * Signed in, the frame (sidebar, top bar, tools) is drawn here, once, so it
 * stays mounted across admin pages: the sidebar keeps its scroll and the
 * assistant its place. Signing in or out sets a cookie in a server action,
 * which renders this layout again. Signed out, the page alone: the sign in
 * form, or the redirect each page makes.
 */
export default async function AdminLayout({ children }: LayoutProps<"/admin">) {
  const signedIn = await isSignedIn();
  return <div className={`stats ${geistMono.variable} min-h-dvh`}>{signedIn ? <AdminFrame>{children}</AdminFrame> : children}</div>;
}
