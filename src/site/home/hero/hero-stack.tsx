import Image from "next/image";
import type { CSSProperties, ReactNode } from "react";
import { CONSOLE_COMPACT_SIZE, CONSOLE_SIZE, ConsoleDashboard } from "./console-dashboard";
import { useMessages } from "@/site/i18n/client";
import { ScaleBox } from "./scale-box";

/** The look every tile shares: white, a fine light edge, and deep shade. */
const TILE = "overflow-hidden rounded-[20px] bg-white ring-1 ring-white/20 shadow-[0_0_0_1px_rgba(8,14,36,0.35),0_50px_120px_-30px_rgba(0,0,0,0.85)]";

/**
 * One tile of the stack. It rises into place from a little below, out of a
 * soft blur, a beat after the one above it, then floats gently. Plain CSS,
 * so it plays from the first paint, and the site's reduced motion rule
 * shows it in place at once.
 */
function Tile({ delay, drift, className = "", style, children }: { delay: number; drift: number; className?: string; style?: CSSProperties; children: ReactNode }) {
  return (
    <div data-hero-tile className={`shrink-0 animate-[coere-tile-in_1.1s_cubic-bezier(0.22,1,0.36,1)_both] ${className}`} style={{ animationDelay: `${delay}ms`, ...style }}>
      <div className="h-full animate-[coere-drift_10s_ease-in-out_infinite]" style={{ animationDelay: `${drift}s` }}>
        <div className={`h-full ${TILE}`}>{children}</div>
      </div>
    </div>
  );
}

/**
 * The home hero's right side, laid out as Gamma's was: three tall tiles in
 * a column that runs from the hero's top edge to its bottom. The top tile
 * is a real picture of Coere saving a person's chats, cut off by the top of
 * the hero so only its lower part shows; the middle one, the largest and
 * whole, is the dashboard; the bottom one is a real picture of the memory
 * graph, cut off by the hero's foot. The pictures show the made up account
 * Maya Collins and her made up chats. Below lg only the dashboard shows, under the words.
 */
export function HeroStack() {
  const t = useMessages("home").hero;
  return (
    <>
      {/* data-nosnippet: the pictures hold a made up account's numbers, so search engines and AI answers must not quote them as Coere's. */}
      <div data-nosnippet className="relative hidden lg:block">
        {/* Taller than the hero on purpose: the column is centred below the navbar, the hero clips the ends, and the top is cut straight at the navbar's lower edge, so the tile meets the bar with no gap and the glass never sits on it; the news banner keeps to the words' column beside it. No fades: the tiles end on a hard edge. */}
        <div className="absolute inset-0 flex flex-col justify-center gap-5 pt-[72px] [mask-image:linear-gradient(to_bottom,transparent_72px,black_72px)]">
          <Tile delay={150} drift={0} className="aspect-[1300/813] w-[92%] self-end">
            <Image src="/preview/hero/extraction.webp" alt={t.extractionAlt} width={1300} height={813} unoptimized className="h-full w-full object-cover object-bottom" />
          </Tile>
          <Tile delay={380} drift={2.5}>
            <ScaleBox width={CONSOLE_SIZE.width} height={CONSOLE_SIZE.height}>
              <ConsoleDashboard />
            </ScaleBox>
          </Tile>
          <Tile delay={610} drift={5} className="aspect-[1300/696] w-[92%] self-end">
            <Image src="/preview/hero/memory-graph.webp" alt={t.graphAlt} width={1300} height={696} unoptimized className="h-full w-full object-cover object-top" />
          </Tile>

        </div>
      </div>

      <div data-nosnippet className="mx-auto w-full max-w-[520px] lg:hidden">
        <Tile delay={250} drift={0}>
          <ScaleBox width={CONSOLE_COMPACT_SIZE.width} height={CONSOLE_COMPACT_SIZE.height}>
            <ConsoleDashboard compact />
          </ScaleBox>
        </Tile>
      </div>
    </>
  );
}
