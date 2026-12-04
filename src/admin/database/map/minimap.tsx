"use client";

import { useCallback, useEffect, useImperativeHandle, useRef } from "react";

import type { Box } from "./layout";
import type { View } from "./view-math";

/**
 * The whole map in small, with the part on screen outlined. Its outline is
 * moved by `show` straight on the DOM as the camera moves, never by a
 * render. A click or drag on it centres the map there.
 */

export interface MinimapHandle {
  show: (v: View) => void;
}

const W = 184;
const H = 116;

export function Minimap({
  ref,
  cards,
  bounds,
  picked,
  onCentre,
  read,
}: {
  ref: React.Ref<MinimapHandle>;
  cards: Record<string, Box>;
  bounds: Box;
  picked: string | null;
  onCentre: (x: number, y: number) => void;
  read: () => Box;
}) {
  const svg = useRef<SVGSVGElement>(null);
  const frame = useRef<SVGRectElement>(null);
  const pad = Math.max(bounds.w, bounds.h) * 0.04;
  const box = { x: bounds.x - pad, y: bounds.y - pad, w: bounds.w + pad * 2, h: bounds.h + pad * 2 };

  const boxRef = useRef(box);
  useEffect(() => {
    boxRef.current = box;
  });
  const draw = useCallback((seen: Box) => {
    const f = frame.current;
    const box = boxRef.current;
    if (!f) return;
    // Kept inside the minimap, so a view wider than the map still draws as a whole frame.
    const x = Math.max(seen.x, box.x);
    const y = Math.max(seen.y, box.y);
    const b = { x, y, w: Math.min(seen.x + seen.w, box.x + box.w) - x, h: Math.min(seen.y + seen.h, box.y + box.h) - y };
    f.setAttribute("x", String(b.x));
    f.setAttribute("y", String(b.y));
    f.setAttribute("width", String(Math.max(1, b.w)));
    f.setAttribute("height", String(Math.max(1, b.h)));
  }, []);
  const readRef = useRef(read);
  useEffect(() => {
    readRef.current = read;
  }, [read]);
  useImperativeHandle(ref, () => ({ show: () => draw(readRef.current()) }), [draw]);
  // Draw the outline when the map changes too, since the camera may have settled before.
  useEffect(() => draw(readRef.current()));

  const toWorld = (e: React.PointerEvent): { x: number; y: number } | null => {
    const s = svg.current;
    const m = s?.getScreenCTM();
    if (!s || !m) return null;
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
    return { x: p.x, y: p.y };
  };

  return (
    <svg
      ref={svg}
      data-map-stop
      width={W}
      height={H}
      viewBox={`${box.x} ${box.y} ${box.w} ${box.h}`}
      preserveAspectRatio="xMidYMid meet"
      className="block cursor-pointer rounded-lg border"
      style={{ borderColor: "var(--color-border)", background: "var(--color-surface)", touchAction: "none" }}
      role="img"
      aria-label="Minimap"
      onPointerDown={(e) => {
        (e.currentTarget as Element).setPointerCapture(e.pointerId);
        const p = toWorld(e);
        if (p) onCentre(p.x, p.y);
      }}
      onPointerMove={(e) => {
        if (!(e.currentTarget as Element).hasPointerCapture(e.pointerId)) return;
        const p = toWorld(e);
        if (p) onCentre(p.x, p.y);
      }}
    >
      {Object.entries(cards).map(([name, c]) => (
        <rect key={name} x={c.x} y={c.y} width={c.w} height={c.h} rx={12} fill={name === picked ? "var(--color-chart)" : "rgba(237,237,237,0.16)"} />
      ))}
      <rect ref={frame} fill="rgba(127,139,250,0.06)" stroke="var(--color-chart)" strokeOpacity={0.7} strokeWidth={box.w / W} rx={(box.w / W) * 3} />
    </svg>
  );
}
