"use client";

import dynamic from "next/dynamic";

/**
 * Which moving field the home hero draws. "converge" is the dot art of
 * streams pouring into one memory; "slats" is the earlier React Bits
 * MicroSlats field. Change this one word to go back.
 */
export const HERO_BACKDROP: "converge" | "slats" = "converge";

/**
 * Both fields load after the page is drawn, each in a chunk of its own, so
 * the heading never waits on them; the near black ground below shows until
 * they come in.
 */
const MicroSlats = dynamic(() => import("@/site/bits/MicroSlats"), { ssr: false });
const ConvergeField = dynamic(() => import("./converge-field").then((m) => m.ConvergeField), { ssr: false });

/** The hero's near black, which the page's overscroll colour matches too. */
export const HERO_INK = "#0b0a12";

/**
 * The hero's moving field, with a soft dark shade behind the words so the
 * heading and paragraph read over it, and a fade into the page's near
 * black at the foot so the next section follows with no hard edge.
 *
 * converge: streams of Coere blue light with white heads, drawn as LED
 * squares, pulled from the left into a narrow waist behind the dashboard,
 * the way chats from every AI come together in one memory.
 *
 * slats: React Bits MicroSlats exactly as its demo sets it up (the swell
 * preset, 10 by 25 px slats, a 3 px gap, the cursor stirring the water and
 * the slats rolling in from the horizon on load), in Coere blue with white
 * glints.
 */
export function HeroBackdrop() {
  return (
    <div aria-hidden="true" className="absolute inset-0 -z-10" style={{ background: HERO_INK }}>
      {HERO_BACKDROP === "converge" ? <ConvergeField /> : <MicroSlats color="#5267f7" glintColor="#ffffff" backgroundColor={HERO_INK} />}
      <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(180deg,rgba(11,10,18,0.3),rgba(11,10,18,0.66)_22%,rgba(11,10,18,0.58)_62%,rgba(11,10,18,0.2))] lg:bg-[radial-gradient(ellipse_52%_72%_at_22%_56%,rgba(11,10,18,0.74),rgba(11,10,18,0.36)_55%,rgba(11,10,18,0)_85%)]" />
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-56 bg-[linear-gradient(to_bottom,rgba(11,10,18,0),#0b0a12)] md:h-72" />
    </div>
  );
}
