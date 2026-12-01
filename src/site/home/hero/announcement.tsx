"use client";

import GlassSurface from "@/site/bits/GlassSurface";
import Link from "@/site/i18n/link";
import { useMessages } from "@/site/i18n/client";
import { ArrowRightIcon } from "@/site/ui/icons/interface-icons";

/** The post the banner opens. */
export const ANNOUNCEMENT_HREF = "/blog/backed-by-not-yet-ventures";

/** How tall the banner is, so the hero can leave room for it. */
export const ANNOUNCEMENT_HEIGHT = 44;

/**
 * The news banner just under the navbar on the home page, in the navbar's
 * own dark glass: Not Yet Ventures' mark, the line about the first check,
 * and a way to the post. The whole bar is the link. Phones get the short
 * line and the arrow alone, and so does the narrow column beside the tiles.
 */
export function Announcement() {
  const t = useMessages("home").announcement;
  return (
    <Link
      href={ANNOUNCEMENT_HREF}
      aria-label={`${t.text}. ${t.link}`}
      className="group block w-fit max-w-full rounded-[14px] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand-400"
    >
      <GlassSurface
        width="fit-content"
        height={ANNOUNCEMENT_HEIGHT}
        borderRadius={14}
        backgroundOpacity={0.62}
        saturation={1.5}
        brightness={52}
        opacity={0.9}
        blur={10}
        displace={0.5}
        distortionScale={-80}
        redOffset={0}
        greenOffset={2}
        blueOffset={4}
        className="max-w-full bg-[rgba(14,14,28,0.5)]! shadow-[inset_0_0_0_1px_rgba(255,255,255,0.14),inset_0_1px_0_rgba(255,255,255,0.18),0_12px_32px_-14px_rgba(0,0,0,0.6)]! transition-[background-color,box-shadow] duration-300 group-hover:bg-[rgba(24,24,44,0.55)]!"
      >
        <span className="flex min-w-0 items-center gap-2 pr-3 pl-2 text-[12px] leading-snug sm:gap-3 sm:pr-4 sm:pl-2.5 sm:text-[13.5px] text-white/80 transition-colors group-hover:text-white">
          {/* eslint-disable-next-line @next/next/no-img-element -- a small static mark */}
          <img src="/partners/not-yet-ventures.png" alt="" width={28} height={28} className="h-7 w-7 shrink-0" />
          {/* The full line where the banner has the page's width; the short one on phones and beside the tiles on wide screens. */}
          <span className="hidden truncate sm:inline lg:hidden">{t.text}</span>
          <span className="truncate sm:hidden lg:inline">{t.short}</span>
          <span className="inline-flex shrink-0 items-center gap-1 font-medium text-white">
            <span className="hidden sm:inline">{t.link}</span>
            <ArrowRightIcon aria-hidden size={14} strokeWidth={2} className="transition-transform group-hover:translate-x-0.5" />
          </span>
        </span>
      </GlassSurface>
    </Link>
  );
}
