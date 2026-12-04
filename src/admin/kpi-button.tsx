"use client";

import { anchorId } from "./metrics/anchor";

/**
 * A headline number that also picks what the chart below it draws. Pressed
 * reads as the panel's "on" state: one surface step up, with a hairline
 * in the brand blue. A tile with no daily line passes no `onPick` and is
 * drawn as a plain tile.
 */
export function KpiButton({ label, value, on, onPick }: { label: string; value: string; on?: boolean; onPick?: () => void }) {
  const id = anchorId("tile", label);
  const body = (
    <>
      <span className="block text-[13px] text-[color:var(--color-muted)]">{label}</span>
      <span className="mt-2 block text-[26px] leading-none font-medium tabular-nums text-[color:var(--color-ink)]">{value}</span>
    </>
  );
  const style = {
    borderColor: on ? "var(--color-chart)" : "var(--color-border)",
    background: on ? "var(--color-raised)" : "var(--color-surface)",
  };
  if (!onPick) return <div id={id} className="admin-anchor rounded-xl border px-4 py-4" style={style}>{body}</div>;
  return (
    <button id={id} type="button" aria-pressed={on} onClick={onPick} className="admin-anchor rounded-xl border px-4 py-4 text-left transition-colors hover:bg-[color:var(--color-canvas-soft)]" style={style}>
      {body}
    </button>
  );
}
