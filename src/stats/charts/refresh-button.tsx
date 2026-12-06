"use client";

import { useEffect, useState } from "react";

/**
 * Manual refresh: the arrows and the word Refresh, with a live countdown to the next automatic one on hover.
 *
 * Each click adds 360 degrees to the icon's rotation and a slow eased CSS
 * transition (stats.css, `.refresh-icon`) turns it once, smoothly, and can be
 * triggered again mid turn. With reduced motion it does not turn. `intervalSec` should match
 * the panel's polling interval, so the countdown tells the truth.
 */
export function RefreshButton({
  onRefresh,
  intervalSec = 60,
}: {
  onRefresh: () => void;
  intervalSec?: number;
}) {
  const [rotation, setRotation] = useState(0);
  const [hover, setHover] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(intervalSec);

  // A 1s countdown that loops, paused while the tab is hidden, the same as
  // the automatic refresh.
  useEffect(() => {
    const id = setInterval(() => {
      if (document.hidden) return;
      setSecondsLeft((s) => (s <= 1 ? intervalSec : s - 1));
    }, 1000);
    return () => clearInterval(id);
  }, [intervalSec]);

  const trigger = () => {
    setRotation((r) => r + 360);
    setSecondsLeft(intervalSec);
    onRefresh();
  };

  return (
    <div className="relative shrink-0" onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}>
      <button
        type="button"
        onClick={trigger}
        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[color:var(--color-border)] bg-[color:var(--color-canvas-soft)] px-3 text-[13px] font-medium text-[color:var(--color-muted)] transition-colors hover:bg-[color:var(--color-raised)] hover:text-[color:var(--color-ink)]"
      >
        <svg
          className="refresh-icon"
          width="13"
          height="13"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden
          style={{ transform: `rotate(${rotation}deg)` }}
        >
          <path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8" />
          <path d="M21 3v5h-5" />
          <path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16" />
          <path d="M8 16H3v5" />
        </svg>
        Refresh
      </button>

      {hover && (
        <div
          role="tooltip"
          className="pointer-events-none absolute top-[calc(100%+6px)] right-0 z-50 w-max max-w-[220px] rounded-lg border border-[color:var(--color-border)] bg-[color:var(--color-raised)] px-2.5 py-1.5 text-[12px] leading-snug text-[color:var(--color-ink)]"
        >
          Next refresh in {secondsLeft} second{secondsLeft === 1 ? "" : "s"}
        </div>
      )}
    </div>
  );
}
