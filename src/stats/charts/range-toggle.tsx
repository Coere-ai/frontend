"use client";

import { capsule, CAPSULES, CAPSULES_STYLE } from "../panel/ui";

import type { Range } from "./chart-series";
import { ChartTypeToggle, type ChartType } from "./chart-type-toggle";

// The controls over a chart, on one row: the line, area and bar shapes as
// three small icons, a Total switch for a running total, and the range as
// capsules. Each part shows only when the chart passes what it needs.

export function RangeToggle({
  value,
  onChange,
  ranges = ["day", "week", "month", "year"],
  chartType,
  onChartType,
  cumulative,
  onCumulative,
}: {
  value: Range;
  onChange: (r: Range) => void;
  /** Which ranges to offer. */
  ranges?: Range[];
  /** When both are set, the line/area/bar switcher renders alongside the range. */
  chartType?: ChartType;
  onChartType?: (t: ChartType) => void;
  /** When both are set, a running-total (cumulative) toggle renders too. Only
   *  pass these for ADDITIVE-count charts (a running total of a level series is
   *  meaningless), so snapshot charts simply omit them. */
  cumulative?: boolean;
  onCumulative?: (c: boolean) => void;
}) {
  const pills = (
    <div className={CAPSULES} style={CAPSULES_STYLE}>
      {ranges.map((r) => {
        const c = capsule(value === r);
        return (
          <button key={r} type="button" aria-pressed={value === r} onClick={() => onChange(r)} className={`${c.className} capitalize`} style={c.style}>
            {r}
          </button>
        );
      })}
    </div>
  );

  const hasType = chartType && onChartType;
  const hasCum = typeof cumulative === "boolean" && !!onCumulative;
  if (!hasType && !hasCum) return pills;
  return (
    <div className="inline-flex max-w-full flex-wrap items-center gap-2">
      {hasType ? <ChartTypeToggle value={chartType} onChange={onChartType} /> : null}
      {hasCum ? <CumulativeToggle value={cumulative} onChange={onCumulative} /> : null}
      {pills}
    </div>
  );
}

// A text switch between per-bucket counts and a running total, the same
// height as the shape icons beside it.
export function CumulativeToggle({ value, onChange }: { value: boolean; onChange: (c: boolean) => void }) {
  return (
    <div className="inline-flex items-center rounded-lg border p-0.5" style={CAPSULES_STYLE}>
      <button
        type="button"
        onClick={() => onChange(!value)}
        aria-pressed={value}
        title={value ? "Showing a running total" : "Show a running total"}
        className={`inline-flex h-[22px] items-center justify-center rounded-[6px] px-2 text-[11px] font-semibold transition-colors ${value ? "" : "text-[color:var(--color-muted)] hover:text-[color:var(--color-ink)]"}`}
        style={value ? { background: "var(--color-accent)", color: "var(--color-on-ink)" } : undefined}
      >
        Total
      </button>
    </div>
  );
}
