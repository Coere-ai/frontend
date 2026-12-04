"use client";

import { useState } from "react";

import { DotArt } from "@/components/dot-art/react";
import { premiumBloom } from "@/components/dot-art/scenes/premium-bloom";

/**
 * The invite's flower of letters, filling its frame. 30 frames a second
 * and a capped pixel ratio are plenty for a slow flower; it starts when it
 * nears the screen, pauses off screen and in a hidden tab, and shows a
 * still of the open flower under reduced motion. Decoration only: the
 * canvas is hidden from assistive tech, and the page says its words. On a
 * phone sized screen the frame is small, so half the points draw it as well.
 */
export function InviteBloomField({ onReady, onError }: { onReady?: () => void; onError?: () => void }) {
  const [quality] = useState(() => (matchMedia("(max-width: 640px)").matches ? 0.5 : 1));
  return (
    <div className="absolute inset-0">
      <DotArt scene={premiumBloom} fps={30} maxDpr={1.5} quality={quality} onReady={onReady} onError={onError} />
    </div>
  );
}
