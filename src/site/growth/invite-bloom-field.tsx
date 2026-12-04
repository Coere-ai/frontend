"use client";

import { useState } from "react";

import { DotArt } from "@/components/dot-art/react";
import { premiumBloom, premiumBloomPhone } from "@/components/dot-art/scenes/premium-bloom";

/**
 * The invite's flower of letters, filling its frame. 30 frames a second
 * and a capped pixel ratio are plenty for a slow flower; it starts when it
 * nears the screen, pauses off screen and in a hidden tab, and shows a
 * still of the open flower under reduced motion. Decoration only: the
 * canvas is hidden from assistive tech, and the page says its words.
 *
 * On a phone sized screen the frame is a small band, so it draws the
 * lighter phone flower (no glow, edges or scramble) with a tenth of the
 * points at 20 frames a second. That keeps a throttled phone's main thread
 * nearly as free as with no art (docs/decisions.md).
 */
const PHONE = { scene: premiumBloomPhone, quality: 0.1, fps: 20, maxDpr: 1.5 };
const WIDE = { scene: premiumBloom, quality: 1, fps: 30, maxDpr: 1.5 };

export function InviteBloomField({ onReady, onError, speed = 1 }: { onReady?: () => void; onError?: () => void; speed?: number }) {
  const [look] = useState(() => (matchMedia("(max-width: 640px)").matches ? PHONE : WIDE));
  return (
    <div className="absolute inset-0">
      <DotArt scene={look.scene} fps={look.fps} maxDpr={look.maxDpr} quality={look.quality} speed={speed} onReady={onReady} onError={onError} />
    </div>
  );
}
