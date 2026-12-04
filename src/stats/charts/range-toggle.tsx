"use client";

import { MoreMenu, type MenuItem } from "../panel/parts";

import type { Range } from "./chart-series";
import type { ChartType } from "./chart-type-toggle";

// Segmented range toggle for the traffic chart. Defaults to
// day/week/month/year; a chart can pass a narrower set.
// When `chartType`/`onChartType` or `cumulative`/`onCumulative` are supplied,
// the line, area and bar choice and the running total wait in one "..." menu
// beside the range, so a chart shows one switch and one quiet button.

const TYPE_WORD: Record<ChartType, string> = { line: "lines", area: "areas", bar: "bars" };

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
    <div className="inline-flex items-center rounded-lg border border-[color:var(--color-border)] bg-[color:var(--color-surface)] p-0.5">
      {ranges.map((r) => (
        <button
          key={r}
          type="button"
          onClick={() => onChange(r)}
          className={`h-[22px] rounded-[6px] px-2.5 text-[12px] capitalize transition-colors ${
            value === r ? "bg-[color:var(--color-raised)] text-[color:var(--color-ink)] shadow-[inset_0_1px_0_var(--color-highlight),0_0_0_1px_var(--color-border)]" : "text-[color:var(--color-muted)] hover:text-[color:var(--color-ink)]"
          }`}
        >
          {r}
        </button>
      ))}
    </div>
  );

  const hasType = chartType && onChartType;
  const hasCum = typeof cumulative === "boolean" && !!onCumulative;
  if (!hasType && !hasCum) return pills;
  const items: MenuItem[] = [
    ...(hasType ? (["line", "area", "bar"] as const).filter((t) => t !== chartType).map((t) => ({ label: `Show as ${TYPE_WORD[t]}`, onSelect: () => onChartType!(t) })) : []),
    ...(hasCum ? [{ label: cumulative ? "Show each period" : "Show the running total", onSelect: () => onCumulative!(!cumulative) }] : []),
  ];
  return (
    <div className="inline-flex items-center gap-1">
      {pills}
      <MoreMenu label="Chart options" items={items} />
    </div>
  );
}

// A text switch that switches a chart between per-bucket counts and a running
// total. Mirrors ChartTypeToggle's container + inner-button so its height lines
// up exactly with the line/area/bar switcher on the same row.
export function CumulativeToggle({
  value,
  onChange,
}: {
  value: boolean;
  onChange: (c: boolean) => void;
}) {
  return (
    <div className="inline-flex items-center rounded-lg border border-[color:var(--color-border)] bg-[color:var(--color-surface)] p-0.5">
      <button
        type="button"
        onClick={() => onChange(!value)}
        aria-pressed={value}
        title={value ? "Showing a running total" : "Show a running total"}
        className={`inline-flex h-[22px] items-center justify-center rounded-[6px] px-2 text-[12px] transition-colors ${
          value ? "bg-[color:var(--color-raised)] text-[color:var(--color-ink)] shadow-[inset_0_1px_0_var(--color-highlight),0_0_0_1px_var(--color-border)]" : "text-[color:var(--color-muted)] hover:text-[color:var(--color-ink)]"
        }`}
      >
        Total
      </button>
    </div>
  );
}
