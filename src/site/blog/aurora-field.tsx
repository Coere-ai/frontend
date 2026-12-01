"use client";

import { DotArt } from "@/components/dot-art/react";
import { aurora } from "@/components/dot-art/scenes/aurora";

/**
 * The blog's aurora: slow curtains of Coere blue and violet drawn in
 * octagon tiles. 30 frames a second and a capped pixel ratio are plenty for
 * a slow sky; it pauses off screen and shows a still frame under reduced
 * motion.
 */
export function AuroraField() {
  return (
    <div className="absolute inset-0">
      <DotArt scene={aurora} fps={30} maxDpr={1.5} />
    </div>
  );
}
