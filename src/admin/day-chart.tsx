"use client";

import { useMemo, useState, type ReactNode } from "react";

import type { DayPoint } from "@/lib/admin/by-day";
import type { ChartType } from "@/stats/charts/chart-type-toggle";
import { buildSeries, seriesAxis, toCumulativeValues, type Range } from "@/stats/charts/chart-series";
import { MultiLineChart } from "@/stats/charts/multi-line-chart";
import { RangeToggle } from "@/stats/charts/range-toggle";
import { Framed, Section } from "@/stats/panel/ui";

export interface DayLine {
  id: string;
  label: string;
  points: DayPoint[];
  format?: (n: number) => string;
}

/** One hue per line in a fixed order, the brand blue first (stats.css names them and how they were checked). */
export const SERIES_COLORS = ["var(--color-series-1)", "var(--color-series-2)", "var(--color-series-3)", "var(--color-series-4)", "var(--color-series-5)"];

/**
 * One or more daily series over the week, month or year, with the panel's
 * range, chart type and running total switches. The admin totals are kept
 * per UTC day, so there is no hourly view; every line shares the first
 * line's axis. Lines are named under the chart when there is more than one.
 */
export function DayChart({
  title,
  lines,
  ranges = ["week", "month", "year"],
  height = 280,
  colors,
  extra,
}: {
  title: string;
  lines: DayLine[];
  ranges?: Range[];
  height?: number;
  /** A colour per line, in order, for a chart whose lines keep their colour across pages; else the series order. */
  colors?: string[];
  /** A control shown before the range switches, such as a choice of what the lines are. */
  extra?: ReactNode;
}) {
  const [range, setRange] = useState<Range>("month");
  const [chartType, setChartType] = useState<ChartType>("line");
  const [cumulative, setCumulative] = useState(false);

  const chart = useMemo(() => {
    const built = lines.map((l) => buildSeries(l.points, range));
    const { labels, ticks } = seriesAxis(built[0] ?? []);
    const series = lines.map((l, i) => {
      const values = (built[i] ?? []).map((p) => p.value);
      return { id: l.id, label: l.label, color: colors?.[i] ?? SERIES_COLORS[i % SERIES_COLORS.length]!, format: l.format, values: cumulative ? toCumulativeValues(values) : values };
    });
    return { labels, ticks, series };
  }, [lines, range, cumulative, colors]);

  return (
    <Section
      title={title}
      control={
        <div className="flex flex-wrap items-center gap-2">
          {extra}
          <RangeToggle
            value={range}
            onChange={setRange}
            ranges={ranges}
            chartType={chartType}
            onChartType={setChartType}
            cumulative={cumulative}
            onCumulative={setCumulative}
          />
        </div>
      }
    >
      <Framed>
        <MultiLineChart labels={chart.labels} ticks={chart.ticks} series={chart.series} type={chartType} switchable={false} height={height} legend />
      </Framed>
    </Section>
  );
}
