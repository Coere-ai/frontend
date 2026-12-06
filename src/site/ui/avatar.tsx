"use client";

import { useState } from "react";

import { cleanAvatarUrl, initialsOf } from "@/lib/account/avatar";

const TONES = {
  site: "bg-neutral-200 text-neutral-700 dark:bg-white/15 dark:text-white",
  admin: "bg-[color:var(--color-rule-subtle)] text-[color:var(--color-muted)]",
};

/**
 * A small round profile picture, with the initials in its place when there
 * is no picture or it does not load. It is a plain img with a set size, so
 * no image domain is added to next.config, and it sends no referrer to
 * Google. `tone` picks the fallback's colors: the site's, or the admin
 * panel's theme colors.
 */

export function Avatar({ src, name, size = 32, tone = "site", className = "" }: { src: string | null | undefined; name: string | null | undefined; size?: number; tone?: keyof typeof TONES; className?: string }) {
  const url = cleanAvatarUrl(src);
  const [broken, setBroken] = useState<string | null>(null);
  const box = { width: size, height: size };
  if (url && broken !== url) {
    return (
      // eslint-disable-next-line @next/next/no-img-element -- a plain img keeps next.config free of new image domains.
      <img src={url} alt="" width={size} height={size} referrerPolicy="no-referrer" loading="lazy" decoding="async" onError={() => setBroken(url)} style={box} className={`shrink-0 rounded-full object-cover ${className}`} />
    );
  }
  return (
    <span aria-hidden="true" style={{ ...box, fontSize: Math.max(10, Math.round(size * 0.4)) }} className={`inline-flex shrink-0 items-center justify-center rounded-full font-medium select-none ${TONES[tone]} ${className}`}>
      {initialsOf(name)}
    </span>
  );
}
