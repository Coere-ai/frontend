"use client";

import { useLayoutEffect, useRef } from "react";

import { clamp, FRAME_ID, savedWidth, type SidebarSize } from "./sidebar-size";

/**
 * The thin edge a sidebar is dragged by. Arrow keys widen or narrow it,
 * Home and End go to the bounds, and a double click puts it back. The
 * width is a CSS variable on the admin frame, remembered in this browser.
 */
export function ResizeHandle({ size, edge, label, className = "" }: { size: SidebarSize; edge: "left" | "right"; label: string; className?: string }) {
  // Kept out of React state, so the saved width is set before paint with no re-render.
  const width = useRef(size.def);
  const handle = useRef<HTMLDivElement>(null);
  const drag = useRef(false);

  const apply = (n: number, save = true) => {
    const w = clamp(n, size);
    width.current = w;
    handle.current?.setAttribute("aria-valuenow", String(w));
    document.getElementById(FRAME_ID)?.style.setProperty(size.cssVar, `${w}px`);
    if (!save) return;
    try {
      if (w === size.def) window.localStorage.removeItem(size.key);
      else window.localStorage.setItem(size.key, String(w));
    } catch {}
  };

  // A frame reached by a client navigation missed the inline script.
  useLayoutEffect(() => {
    apply(savedWidth(size) ?? size.def, false);
    // Once per mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const fromPointer = (x: number) => (edge === "right" ? x : window.innerWidth - x);

  return (
    <div
      ref={handle}
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuemin={size.min}
      aria-valuemax={size.max}
      tabIndex={0}
      title="Drag to resize. Double click to reset."
      className={`group absolute inset-y-0 z-10 w-2 cursor-col-resize touch-none select-none ${edge === "right" ? "-right-1" : "-left-1"} ${className}`}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        drag.current = true;
        e.currentTarget.setPointerCapture(e.pointerId);
        document.body.style.cursor = "col-resize";
      }}
      onPointerMove={(e) => {
        if (drag.current) apply(fromPointer(e.clientX), false);
      }}
      onPointerUp={(e) => {
        if (!drag.current) return;
        drag.current = false;
        document.body.style.cursor = "";
        apply(fromPointer(e.clientX));
      }}
      onPointerCancel={() => {
        drag.current = false;
        document.body.style.cursor = "";
      }}
      onDoubleClick={() => apply(size.def)}
      onKeyDown={(e) => {
        const step = e.shiftKey ? 48 : 16;
        const grow = edge === "right" ? 1 : -1;
        const next =
          e.key === "ArrowRight" ? width.current + step * grow : e.key === "ArrowLeft" ? width.current - step * grow : e.key === "Home" ? size.min : e.key === "End" ? size.max : e.key === "Enter" ? size.def : null;
        if (next === null) return;
        e.preventDefault();
        apply(next);
      }}
    >
      <span
        aria-hidden
        className={`absolute inset-y-0 w-px bg-transparent transition-colors group-hover:bg-[color:var(--color-border-strong,var(--color-border))] group-focus-visible:bg-[color:var(--color-chart)] ${edge === "right" ? "right-1" : "left-1"}`}
      />
    </div>
  );
}
