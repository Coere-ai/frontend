"use client";

import { DotArt } from "@/components/dot-art/react";
import { converge } from "@/components/dot-art/scenes/converge";

/**
 * The converge dot art, filling the hero. 30 frames a second and a capped
 * pixel ratio are plenty for a slow background and keep it light on a
 * laptop; it pauses off screen and shows a still frame under reduced motion.
 */
export function ConvergeField() {
  return (
    <div className="absolute inset-0">
      <DotArt scene={converge} fps={30} maxDpr={1.5} />
    </div>
  );
}
