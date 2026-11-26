"use client";

import { LazyMotion, MotionConfig, domAnimation } from "motion/react";
import type { ReactNode } from "react";

/**
 * Motion for every page of the site, given once in the site layout. Each
 * animated part is an `m` component, which carries no features of its own,
 * and this loads only the animation features (no layout projection, no
 * drag), so the code every page ships stays small; strict mode refuses a
 * full `motion` component, which would bring all of Motion back. The
 * bundler reads motion/react as framer-motion's own entry (next.config.ts),
 * since motion/react itself keeps the full component. The home page's
 * Solves scenes load the layout features they need on their own.
 * Every animation follows the visitor's reduced motion setting: Motion's
 * own default ignores it.
 */
export function SiteMotion({ children }: { children: ReactNode }) {
  return (
    <MotionConfig reducedMotion="user">
      <LazyMotion features={domAnimation} strict>
        {children}
      </LazyMotion>
    </MotionConfig>
  );
}
