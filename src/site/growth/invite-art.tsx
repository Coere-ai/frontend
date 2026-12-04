"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";

/**
 * The flower loads in a chunk of its own once the page has loaded and the
 * browser is idle, so the welcome, its fonts and its first paint never wait
 * on it or share the main thread with it.
 */
const InviteBloomField = dynamic(() => import("./invite-bloom-field").then((m) => m.InviteBloomField), { ssr: false });

/** When the flower has opened, in seconds from its first frame at speed 1 (premium-bloom.ts). */
const OPENED_AT = 7.6;

/**
 * The invite's art: "Welcome to Coere Premium" types itself, then opens
 * into a flower of letters. Once it has opened, the same words and
 * "Sponsored by Coere" settle under it as real text, which screen readers
 * read; the canvas itself is hidden from them. The line is a brand line,
 * so it stays English in every language. With reduced motion, or without
 * WebGL, the line shows at once. The frame is sized by the page before the
 * art loads, so nothing moves when it comes in, and its ground is the
 * page's near black, so it has no visible edge.
 *
 * The invite's opening (invite-stage.tsx) plays the flower faster with
 * `speed`, hears its first frame through `onReady`, and says when the words
 * show with `words`; left out, the words follow the flower's own timing.
 */
function useAfterLoad(): boolean {
  const [go, setGo] = useState(false);
  useEffect(() => {
    let idle = 0;
    let wait: ReturnType<typeof setTimeout> | undefined;
    const start = () => {
      if ("requestIdleCallback" in window) idle = requestIdleCallback(() => setGo(true), { timeout: 1200 });
      else wait = setTimeout(() => setGo(true), 300);
    };
    if (document.readyState === "complete") start();
    else addEventListener("load", start, { once: true });
    return () => {
      removeEventListener("load", start);
      if (idle) cancelIdleCallback(idle);
      clearTimeout(wait);
    };
  }, []);
  return go;
}

export function InviteArt({
  className = "",
  frameClassName = "",
  wordsClassName = "",
  speed = 1,
  words,
  onReady,
  onError,
}: {
  className?: string;
  frameClassName?: string;
  wordsClassName?: string;
  speed?: number;
  words?: boolean;
  onReady?: () => void;
  onError?: () => void;
}) {
  const go = useAfterLoad();
  const [opened, setOpened] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const ready = () => {
    onReady?.();
    if (timer.current) return;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    timer.current = setTimeout(() => setOpened(true), still ? 0 : (OPENED_AT * 1000) / speed);
  };
  const failed = () => {
    setOpened(true);
    onError?.();
  };
  const shown = words ?? opened;
  return (
    <div className={className}>
      {/* The mask only softens the frame's edges into the page, so the flower's glow never ends in a line. */}
      <div aria-hidden="true" className={`relative bg-night [mask-image:radial-gradient(ellipse_50%_50%_at_50%_50%,#000_76%,transparent)] ${frameClassName}`}>
        {go ? <InviteBloomField speed={speed} onReady={ready} onError={failed} /> : null}
      </div>
      <p
        lang="en"
        className={`relative text-center font-mono text-[11px] leading-[1.8] tracking-[0.16em] uppercase transition-opacity duration-[1400ms] ease-out motion-reduce:transition-none ${shown ? "opacity-100" : "opacity-0"} ${wordsClassName}`}
      >
        <span className="block text-white/80">Welcome to Coere Premium</span>
        <span className="block text-white/45">Sponsored by Coere</span>
      </p>
    </div>
  );
}
