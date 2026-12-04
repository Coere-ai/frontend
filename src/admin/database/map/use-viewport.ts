"use client";

import { useCallback, useEffect, useRef } from "react";

import type { Box } from "./layout";
import { fitBox, zoomAt, type View } from "./view-math";

/**
 * Pan and zoom without React: the camera lives in a ref and each change
 * writes one CSS transform on the world layer (and the dot grid's offset on
 * the viewport), so moving the map never re-renders seventy cards. The
 * wheel and a trackpad pinch zoom about the cursor, a drag on empty canvas
 * pans, and two fingers pinch on a touch screen. `onView` hears every
 * change, for the minimap and the zoom figure, which also write the DOM
 * themselves.
 */

const GRID = 22;
const TOP = 72;

export function useViewport(onView?: (v: View) => void) {
  const viewport = useRef<HTMLDivElement>(null);
  const world = useRef<HTMLDivElement>(null);
  const view = useRef<View>({ x: 0, y: 0, k: 1 });
  /** How far the last canvas drag moved, so a click after a pan does not count as a click. */
  const dragged = useRef(0);
  const listener = useRef(onView);
  useEffect(() => {
    listener.current = onView;
  }, [onView]);

  const apply = useCallback((v: View) => {
    view.current = v;
    const w = world.current;
    const vp = viewport.current;
    if (w) {
      w.style.transform = `translate(${v.x}px, ${v.y}px) scale(${v.k})`;
      // Group labels read the zoom to keep their size on screen.
      w.style.setProperty("--k", String(v.k));
    }
    if (vp) {
      const g = GRID * v.k;
      vp.style.backgroundSize = `${g}px ${g}px`;
      vp.style.backgroundPosition = `${v.x}px ${v.y}px`;
    }
    listener.current?.(v);
  }, []);

  const size = useCallback(() => {
    const r = viewport.current?.getBoundingClientRect();
    return { w: r?.width ?? 0, h: r?.height ?? 0 };
  }, []);

  const zoomBy = useCallback(
    (factor: number) => {
      const { w, h } = size();
      apply(zoomAt(view.current, w / 2, h / 2, factor));
    },
    [apply, size],
  );

  /** Fits a box below the map's toolbar, which takes TOP pixels; group labels sit in that band. */
  const fit = useCallback(
    (box: Box, maxK = 1) => {
      const { w, h } = size();
      const v = fitBox(box, w, h - TOP, 36, maxK);
      apply({ ...v, y: v.y + TOP });
    },
    [apply, size],
  );

  /** Moves the camera so the world point (wx, wy) sits in the middle. */
  const centreOn = useCallback(
    (wx: number, wy: number) => {
      const { w, h } = size();
      const v = view.current;
      apply({ k: v.k, x: w / 2 - wx * v.k, y: h / 2 - wy * v.k });
    },
    [apply, size],
  );

  useEffect(() => {
    const vp = viewport.current;
    if (!vp) return;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = vp.getBoundingClientRect();
      const lines = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? r.height : 1;
      // A pinch arrives as a wheel with ctrlKey; it moves in small steps, so it counts more.
      const factor = Math.exp(-e.deltaY * lines * (e.ctrlKey ? 0.012 : 0.0016));
      apply(zoomAt(view.current, e.clientX - r.left, e.clientY - r.top, factor));
    };
    // Drags that start on the canvas itself; cards and controls stop their own events.
    const pointers = new Map<number, { x: number; y: number }>();
    let pinch: { d: number } | null = null;
    const down = (e: PointerEvent) => {
      if (e.button !== 0 && e.pointerType === "mouse") return;
      if ((e.target as HTMLElement).closest("[data-map-stop]")) return;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 1) dragged.current = 0;
      vp.setPointerCapture(e.pointerId);
      vp.dataset.panning = "true";
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        pinch = { d: Math.hypot(a!.x - b!.x, a!.y - b!.y) };
      }
    };
    const move = (e: PointerEvent) => {
      const prev = pointers.get(e.pointerId);
      if (!prev) return;
      const next = { x: e.clientX, y: e.clientY };
      pointers.set(e.pointerId, next);
      dragged.current += Math.abs(next.x - prev.x) + Math.abs(next.y - prev.y);
      const v = view.current;
      if (pointers.size === 2 && pinch) {
        const [a, b] = [...pointers.values()];
        const d = Math.hypot(a!.x - b!.x, a!.y - b!.y);
        const r = vp.getBoundingClientRect();
        apply(zoomAt(v, (a!.x + b!.x) / 2 - r.left, (a!.y + b!.y) / 2 - r.top, d / Math.max(1, pinch.d)));
        pinch = { d };
        return;
      }
      apply({ k: v.k, x: v.x + next.x - prev.x, y: v.y + next.y - prev.y });
    };
    const up = (e: PointerEvent) => {
      pointers.delete(e.pointerId);
      if (pointers.size < 2) pinch = null;
      if (pointers.size === 0) delete vp.dataset.panning;
    };
    vp.addEventListener("wheel", wheel, { passive: false });
    vp.addEventListener("pointerdown", down);
    vp.addEventListener("pointermove", move);
    vp.addEventListener("pointerup", up);
    vp.addEventListener("pointercancel", up);
    return () => {
      vp.removeEventListener("wheel", wheel);
      vp.removeEventListener("pointerdown", down);
      vp.removeEventListener("pointermove", move);
      vp.removeEventListener("pointerup", up);
      vp.removeEventListener("pointercancel", up);
    };
  }, [apply]);

  /** The camera now. A function, so callers never read the ref while rendering. */
  const getView = useCallback(() => view.current, []);
  /** True when the canvas moved under the last press, so its click is the end of a pan. */
  const wasDrag = useCallback(() => dragged.current >= 4, []);

  return { viewport, world, getView, wasDrag, apply, zoomBy, fit, centreOn, size };
}
