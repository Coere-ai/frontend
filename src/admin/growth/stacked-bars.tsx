"use client";

import { useEffect, useRef, useState } from "react";

import { fmtCompact, labelIndexes } from "@/stats/charts/chart-axis";
import { niceScale } from "@/stats/charts/nice-scale";

/**
 * Stacked columns over time on one axis: series that stack up from the
 * baseline and, when given, series that stack down from it (joins up,
 * each kind of leave down), with lines drawn over them (the net changes).
 * Thin columns with a 4px rounded free end, a 2px gap between segments,
 * a hover readout of every series in the bucket, and every series named
 * under the chart.
 */

export interface StackSeries {
  id: string;
  label: string;
  color: string;
  values: number[];
}

const AXIS_TEXT = { fontVariantNumeric: "tabular-nums", fontFamily: "var(--font-mono)" } as const;
const GAP = 2;

/** A column segment's path, its free end rounded by up to 4px. */
function segment(x: number, top: number, bottom: number, w: number, round: "top" | "bottom" | "none"): string {
  const h = bottom - top;
  const r = round === "none" ? 0 : Math.min(4, w / 2, h);
  if (r <= 0) return `M${x},${top}h${w}v${h}h${-w}Z`;
  if (round === "top") return `M${x},${bottom}V${top + r}Q${x},${top} ${x + r},${top}H${x + w - r}Q${x + w},${top} ${x + w},${top + r}V${bottom}Z`;
  return `M${x},${top}H${x + w}V${bottom - r}Q${x + w},${bottom} ${x + w - r},${bottom}H${x + r}Q${x},${bottom} ${x},${bottom - r}Z`;
}

export function StackedBars({
  labels,
  ticks,
  up,
  down = [],
  lines = [],
  height = 260,
}: {
  labels: string[];
  ticks?: (string | undefined)[];
  up: StackSeries[];
  down?: StackSeries[];
  lines?: StackSeries[];
  height?: number;
}) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(0);
  const [hover, setHover] = useState<number | null>(null);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    setWidth(el.clientWidth);
    const ro = new ResizeObserver((entries) => {
      const cw = entries[0]?.contentRect.width;
      if (cw) setWidth(cw);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const n = labels.length;
  const w = width || 680;
  const padLeft = 46;
  const padRight = 14;
  const padTop = 14;
  const padBottom = 26;
  const innerW = Math.max(1, w - padLeft - padRight);
  const innerH = Math.max(1, height - padTop - padBottom);

  const sumAt = (list: StackSeries[], i: number) => list.reduce((s, x) => s + Math.max(0, x.values[i] ?? 0), 0);
  const maxUp = Math.max(0, ...labels.map((_, i) => sumAt(up, i)), ...lines.flatMap((l) => l.values));
  const maxDown = Math.max(0, ...labels.map((_, i) => sumAt(down, i)), ...lines.flatMap((l) => l.values.map((v) => -v)));
  // One step for both sides, so a tick above the line and one below it are the same distance apart.
  const step = niceScale(maxUp + maxDown).step;
  const top = Math.max(step, Math.ceil(maxUp / step) * step);
  const bottom = maxDown > 0 ? Math.ceil(maxDown / step) * step : 0;
  const yAt = (v: number) => padTop + ((top - v) / (top + bottom)) * innerH;
  const slot = innerW / Math.max(1, n);
  const barW = Math.max(1, Math.min(24, slot * 0.7 - 1));
  const xc = (i: number) => padLeft + (i + 0.5) * slot;
  const yTicks: number[] = [];
  for (let t = -bottom; t <= top + 1e-9; t += step) yTicks.push(Math.round(t * 1e6) / 1e6);
  const labelIdxs = labelIndexes(labels, ticks, innerW);

  /** One stack of segments from the baseline, up or down. */
  const stack = (list: StackSeries[], i: number, dir: 1 | -1) => {
    const parts = list.map((s) => ({ s, v: Math.max(0, s.values[i] ?? 0) })).filter((p) => p.v > 0);
    let cum = 0;
    return parts.map((p, k) => {
      const from = yAt(dir * cum);
      cum += p.v;
      const to = yAt(dir * cum);
      const last = k === parts.length - 1;
      // The gap sits on the side away from the baseline of every segment after the first.
      const a = dir === 1 ? to : from + (k > 0 ? GAP : 0);
      const b = dir === 1 ? from - (k > 0 ? GAP : 0) : to;
      if (b - a <= 0.2) return null;
      return <path key={p.s.id} d={segment(xc(i) - barW / 2, a, b, barW, last ? (dir === 1 ? "top" : "bottom") : "none")} fill={p.s.color} opacity={hover === null || hover === i ? 1 : 0.75} />;
    });
  };

  const onMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (n <= 0) return;
    const x = e.clientX - e.currentTarget.getBoundingClientRect().left;
    setHover(Math.max(0, Math.min(n - 1, Math.floor((x - padLeft) / slot))));
  };

  const tipLeft = hover != null ? Math.min(Math.max(xc(hover), 80), w - 80) : 0;
  const all = [...up, ...down, ...lines];

  return (
    <div ref={wrapRef} style={{ width: "100%", position: "relative" }} onMouseMove={onMove} onMouseLeave={() => setHover(null)}>
      <svg width={w} height={height} style={{ display: "block" }} aria-hidden="true">
        {yTicks.map((t) => (
          <g key={t}>
            <line x1={padLeft} y1={yAt(t)} x2={padLeft + innerW} y2={yAt(t)} stroke={t === 0 && bottom > 0 ? "var(--color-muted-soft)" : "var(--color-line)"} strokeWidth={1} />
            <text x={padLeft - 8} y={yAt(t) + 3} textAnchor="end" fontSize="10" fill="var(--color-muted-soft)" style={AXIS_TEXT}>
              {fmtCompact(t)}
            </text>
          </g>
        ))}
        {labels.map((_, i) => (
          <g key={i}>
            {stack(up, i, 1)}
            {stack(down, i, -1)}
          </g>
        ))}
        {lines.map((l) => (
          <g key={l.id}>
            <path d={l.values.map((v, i) => `${i === 0 ? "M" : "L"}${xc(i).toFixed(1)},${yAt(v).toFixed(1)}`).join(" ")} fill="none" stroke={l.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
            {n <= 60 ? l.values.map((v, i) => <circle key={i} cx={xc(i)} cy={yAt(v)} r={hover === i ? 4 : 2.5} fill={l.color} stroke="var(--color-surface)" strokeWidth={hover === i ? 2 : 0} />) : null}
          </g>
        ))}
        {hover != null ? <rect x={padLeft + hover * slot} y={padTop} width={slot} height={innerH} fill="var(--color-ink)" opacity={0.04} /> : null}
        {labelIdxs.map((i) => (
          <text key={i} x={xc(i)} y={height - 6} textAnchor="middle" fontSize="10" fill="var(--color-muted-soft)" style={AXIS_TEXT}>
            {ticks?.[i] ?? labels[i]}
          </text>
        ))}
      </svg>

      {all.length > 1 ? (
        <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-[color:var(--color-muted)]">
          {all.map((s) => (
            <li key={s.id} className="flex items-center gap-1.5">
              {lines.includes(s) ? (
                <span aria-hidden="true" className="h-0.5 w-3 shrink-0 rounded-full" style={{ background: s.color }} />
              ) : (
                <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-[2px]" style={{ background: s.color }} />
              )}
              {s.label}
            </li>
          ))}
        </ul>
      ) : null}

      {hover != null && n > 0 ? (
        <div
          className="pointer-events-none absolute z-10 -translate-x-1/2 whitespace-nowrap rounded-lg border border-[color:var(--color-border)] bg-[color:var(--color-raised)] px-2.5 py-1.5"
          style={{ left: tipLeft, top: 6 }}
        >
          <div className="mb-1 font-mono text-[11px] text-[color:var(--color-muted-soft)]">{labels[hover]}</div>
          <div className="space-y-0.5">
            {all.map((s) => (
              <div key={s.id} className="flex items-center gap-1.5 text-[12px]">
                <span className="h-2 w-2 shrink-0 rounded-[2px]" style={{ background: s.color }} />
                <span className="text-[color:var(--color-muted)]">{s.label}</span>
                <span className="ml-auto pl-3 font-medium tabular-nums text-[color:var(--color-ink)]">{(s.values[hover] ?? 0).toLocaleString("en-US")}</span>
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}
