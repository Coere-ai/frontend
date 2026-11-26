"use client";

import { m } from "motion/react";
import type { ReactNode } from "react";

/**
 * Fades its children up into place the first time they scroll into view.
 * With reduced motion they show in place at once: the site layout's
 * SiteMotion tells Motion to follow that setting, which by default it
 * ignores. The root layout's noscript rule shows everything when scripts
 * are off.
 */
export function Reveal({
  delay = 0,
  className,
  children,
}: {
  delay?: number;
  className?: string;
  children: ReactNode;
}) {
  return (
    <m.div
      className={className}
      initial={{ opacity: 0, y: 16 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "-80px" }}
      transition={{ duration: 0.6, delay, ease: [0.22, 1, 0.36, 1] }}
    >
      {children}
    </m.div>
  );
}
