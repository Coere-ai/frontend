import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { inviteLockOn } from "@/lib/growth/invite-lock-store";
import { locales, localizePath, type Locale } from "@/site/i18n/locales";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { robots: { index: false, follow: false } };

/**
 * Where every Start for free leads (src/site/content/navigation.ts). While
 * Coere is invite only (docs/accounts.md 3.1.5) it goes to Request access,
 * since an account cannot be made without an invite; otherwise to the
 * install page, as before. A page rather than a link that changes, so the
 * home page stays static and the switch takes effect within 10 seconds.
 */
export default async function StartPage({ params }: PageProps<"/[lang]/start">) {
  const { lang } = await params;
  redirect((await inviteLockOn()) ? "/request-access" : localizePath("/install", (locales as readonly string[]).includes(lang) ? (lang as Locale) : "en"));
}
