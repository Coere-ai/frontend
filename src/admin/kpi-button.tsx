"use client";

import { MetricLabel } from "@/stats/panel/ui";

/**
 * A headline number that also picks what the chart below it draws. Pressed
 * reads as the panel's "on" state: one surface step up, with a hairline
 * in the brand blue. A tile with no daily line passes no `onPick` and is
 * drawn as a plain tile.
 */
export function KpiButton({ label, value, on, onPick, def }: { label: string; value: string; on?: boolean; onPick?: () => void; def?: string }) {
  const body = (
    <>
      <span className="block text-[13px] text-[color:var(--color-muted)]">{onPick ? label : <MetricLabel label={label} def={def} />}</span>
      <span className="mt-3 block text-[28px] leading-none font-medium tabular-nums text-[color:var(--color-ink)]">{value}</span>
    </>
  );
  const style = {
    borderColor: on ? "var(--color-chart)" : "var(--color-border)",
    background: on ? "var(--color-raised)" : "var(--color-surface)",
  };
  if (!onPick) return <div className="rounded-2xl border p-5" style={style}>{body}</div>;
  return (
    <button type="button" aria-pressed={on} onClick={onPick} className="rounded-2xl border p-5 text-left transition-colors hover:bg-[color:var(--color-canvas-soft)]" style={style}>
      {body}
    </button>
  );
}
