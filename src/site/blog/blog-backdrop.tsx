"use client";

import dynamic from "next/dynamic";
import { PixelMatrixLogos, type MatrixLogoId } from "@/site/art/pixel-matrix-logos";

/**
 * Which backdrop the blog's opening draws. "aurora" is the dot art sky in
 * Coere blue and violet; "logos" is the earlier Coere Solutions LED wall of
 * AI logos. Change this one word to go back.
 */
export const BLOG_BACKDROP: "aurora" | "logos" = "aurora";

/** The aurora loads after the page is drawn, in a chunk of its own, so the heading never waits on it. */
const AuroraField = dynamic(() => import("./aurora-field").then((m) => m.AuroraField), { ssr: false });

/** A few AIs only, so the wall stays quiet round the post. */
const WALL_LOGOS: readonly MatrixLogoId[] = ["chatgpt", "claude", "gemini", "perplexity", "deepseek"];

/**
 * The wall behind the blog's opening, on flat near black. The aurora keeps
 * its left third dark for the heading. The logo wall is lightened onto the
 * black, fewer and dimmer, so only its lit cells add to it.
 */
export function BlogBackdrop() {
  return (
    <div className="absolute inset-0 bg-[#0b0a12]">
      {BLOG_BACKDROP === "aurora" ? (
        <AuroraField />
      ) : (
        <div className="absolute inset-0 opacity-60 mix-blend-lighten">
          <PixelMatrixLogos logos={WALL_LOGOS} layout="frame" className="[background:none]!" />
        </div>
      )}
    </div>
  );
}
