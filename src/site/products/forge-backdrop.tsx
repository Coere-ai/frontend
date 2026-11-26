"use client";

import GradientASCII from "@/site/bits/GradientAscii";

/**
 * Coere Forge's backdrop: React Bits GradientASCII as the demo draws it,
 * full bleed behind the whole hero: its horizon of light over a dark curve,
 * at the demo's own cell size, density, glow, flicker, flow and grain,
 * with the colours moved from cyan to Coere blue and white. A soft dark
 * shade from the left keeps the words readable; a phone, which stacks the
 * words, gets it from the top. A module of its own, so Connect's page never
 * ships this art.
 */
export function ForgeBackdrop() {
  return (
    <div className="absolute inset-0 bg-[#0b0a12]">
      <GradientASCII colors={["#2b3be0", "#f6f8ff", "#bcc5ff", "#6b7dfa"]} shape="horizon" />
      <div className="absolute inset-0 bg-[linear-gradient(180deg,rgba(11,10,18,0.6),rgba(11,10,18,0.82)_25%,rgba(11,10,18,0.78)_65%,rgba(11,10,18,0.35))] lg:bg-[radial-gradient(ellipse_58%_95%_at_16%_52%,rgba(11,10,18,0.88),rgba(11,10,18,0.6)_55%,transparent_88%)]" />
    </div>
  );
}
