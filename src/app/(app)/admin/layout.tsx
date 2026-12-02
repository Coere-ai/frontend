import type { Metadata } from "next";
import { Geist_Mono } from "next/font/google";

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

export default function AdminLayout({ children }: LayoutProps<"/admin">) {
  return <div className={`stats ${geistMono.variable} min-h-dvh`}>{children}</div>;
}
