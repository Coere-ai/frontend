"use client";

import Link from "@/site/i18n/link";
import { useMessages } from "@/site/i18n/client";
import { ArrowRightIcon } from "@/site/ui/icons/interface-icons";

/** The post the banner opens. */
export const ANNOUNCEMENT_HREF = "/blog/backed-by-not-yet-ventures";

/**
 * The news banner above the hero heading: Not Yet Ventures' own mark, the
 * line about the first check, and a way to the post. A quiet bordered row
 * on the dark hero, so the heading stays the loudest thing on the page.
 * Phones get the short line and the arrow alone.
 */
export function Announcement() {
  const t = useMessages("home").announcement;
  return (
    <Link
      href={ANNOUNCEMENT_HREF}
      aria-label={`${t.text}. ${t.link}`}
      className="group inline-flex max-w-full items-center gap-3 rounded-xl border border-white/12 bg-white/[0.04] py-1.5 pr-3.5 pl-2 text-[13.5px] leading-snug text-white/75 transition-colors hover:border-white/25 hover:bg-white/[0.07] hover:text-white focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand-400"
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- a small static mark */}
      <img src="/partners/not-yet-ventures.png" alt="Not Yet Ventures" width={28} height={28} className="h-7 w-7 shrink-0" />
      <span className="hidden min-w-0 sm:inline">{t.text}</span>
      <span className="min-w-0 sm:hidden">{t.short}</span>
      <span className="inline-flex shrink-0 items-center gap-1 font-medium text-white">
        <span className="hidden sm:inline">{t.link}</span>
        <ArrowRightIcon aria-hidden size={14} strokeWidth={2} className="transition-transform group-hover:translate-x-0.5" />
      </span>
    </Link>
  );
}
