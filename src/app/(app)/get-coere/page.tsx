import type { Metadata } from "next";

import { storeRule } from "@/lib/growth/store";
import { darkViewport } from "@/lib/seo";
import { DownloadCoere } from "@/site/console-host/install-note";

/**
 * Where the web Console sends a signed in account that never connected
 * Coere (src/app/web-console): one line, Download Coere and Reload, which
 * opens /dashboard again. Once Coere connects, /dashboard opens as usual.
 */
export const dynamic = "force-dynamic";

export const viewport = darkViewport;

export const metadata: Metadata = {
  title: "Download Coere",
  robots: { index: false, follow: false },
};

export default function GetCoerePage() {
  return <DownloadCoere storeHref={storeRule()} reload="/dashboard" />;
}
