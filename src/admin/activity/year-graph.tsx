"use client";

import { useMemo, useState } from "react";

import { yearGrid, type ActivityDay } from "@/lib/admin/activity";
import { ChartTypeToggle, type ChartType } from "@/stats/charts/chart-type-toggle";
import { MultiLineChart } from "@/stats/charts/multi-line-chart";
import { compact, day } from "@/lib/dashboard/format";
import { Disclosure } from "@/stats/panel/parts";
import { Framed, Section } from "@/stats/panel/ui";

import { MetricControl } from "./activity-controls";
import { heatColor, heatLegend } from "./heat-scale";

/** The steps of the ramp with what each one holds. */
export function HeatLegend({ thresholds, format = compact }: { thresholds: number[]; format?: (n: number) => string }) {
  const steps = heatLegend(thresholds, format);
  return (
    <ul className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-[color:var(--color-muted)]">
      {steps.map((s) => (
        <li key={s.level} className="flex items-center gap-1.5">
          <svg width="10" height="10" aria-hidden="true">
            <rect width="10" height="10" rx="2" fill={heatColor(s.level)} stroke={s.level === 0 ? "var(--color-heat-edge)" : "none"} />
          </svg>
          {s.words}
        </li>
      ))}
    </ul>
  );
}


export interface DayMetric {
  key: string;
  label: string;
  /** How a value reads in a sentence: "42 chats saved". */
  unit: (n: number) => string;
  value: (d: ActivityDay) => number;
  /** A level, not a count (active accounts): a week shows its daily average, not its sum. */
  level?: boolean;
}

const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const SHORT_MONTHS = MONTH_NAMES.map((m) => m.slice(0, 3));

/**
 * The last year a week at a time: one column, point or step per week, the
 * newest on the right, with the months along the axis. Weeks read more
 * plainly than a grid of 371 shaded days, and the hover names each week and
 * its figure. The metric switch picks what a week counts; the shape icons
 * switch between bars, a line and an area. The table under it says the same
 * by month.
 */
export function YearGraph({ title, days, today, metrics, note }: { title: string; days: ActivityDay[]; today: string; metrics: DayMetric[]; note?: string }) {
  const [key, setKey] = useState(metrics[0]!.key);
  const [shape, setShape] = useState<ChartType>("bar");
  const metric = metrics.find((m) => m.key === key) ?? metrics[0]!;
  const grid = useMemo(() => yearGrid(days.map((d) => ({ date: d.date, value: metric.value(d) })), today), [days, today, metric]);

  const chart = useMemo(() => {
    const labels: string[] = [];
    const ticks: (string | undefined)[] = [];
    const values: number[] = [];
    let lastMonth = -1;
    for (const week of grid.weeks) {
      const cells = week.filter((c): c is NonNullable<typeof c> => c !== null);
      const first = cells[0];
      if (!first) continue;
      const sum = cells.reduce((s, c) => s + c.value, 0);
      values.push(metric.level ? sum / cells.length : sum);
      labels.push(`Week of ${day(first.date)}`);
      const m = Number(first.date.slice(5, 7)) - 1;
      ticks.push(m !== lastMonth ? SHORT_MONTHS[m] : undefined);
      lastMonth = m;
    }
    return { labels, ticks, series: [{ id: metric.key, label: metric.level ? `${metric.label}, daily average` : metric.label, color: "var(--color-chart)", values, format: compact }] };
  }, [grid, metric]);

  const months = useMemo(() => {
    const out = new Map<string, { total: number; best: { date: string; value: number } | null }>();
    for (const d of days) {
      const k = d.date.slice(0, 7);
      const v = metric.value(d);
      const m = out.get(k) ?? { total: 0, best: null };
      m.total += v;
      if (v > 0 && (!m.best || v > m.best.value)) m.best = { date: d.date, value: v };
      out.set(k, m);
    }
    return [...out.entries()].reverse();
  }, [days, metric]);

  return (
    <Section
      title={title}
      control={
        <div className="flex flex-wrap items-center gap-2">
          <ChartTypeToggle value={shape} onChange={setShape} />
          <MetricControl label="What the year graph counts" value={key} onChange={setKey} options={metrics.map((m) => ({ value: m.key, label: m.label }))} />
        </div>
      }
    >
      <Framed>
        <MultiLineChart labels={chart.labels} ticks={chart.ticks} series={chart.series} type={shape} switchable={false} height={240} curve="linear" />
        {note ? <p className="pt-2 text-[11.5px] text-[color:var(--color-muted)]">{note}</p> : null}
        <div className="pt-3 text-[12px] text-[color:var(--color-ink)]">
          <Disclosure summary="The year by month">
            <div className="overflow-x-auto">
              <table className="w-full text-[12px]">
                <thead>
                  <tr className="text-left text-[color:var(--color-muted)]">
                    <th className="py-1 pr-3 font-medium">Month</th>
                    <th className="py-1 pr-3 text-right font-medium">{metric.label}</th>
                    <th className="py-1 text-right font-medium">Busiest day</th>
                  </tr>
                </thead>
                <tbody>
                  {months.map(([k, m]) => (
                    <tr key={k} className="border-t" style={{ borderColor: "var(--color-rule-subtle)" }}>
                      <td className="py-1 pr-3">{`${MONTH_NAMES[Number(k.slice(5, 7)) - 1]} ${k.slice(0, 4)}`}</td>
                      <td className="py-1 pr-3 text-right tabular-nums">{compact(m.total)}</td>
                      <td className="py-1 text-right tabular-nums">{m.best ? `${day(m.best.date)}, ${compact(m.best.value)}` : "None"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Disclosure>
        </div>
      </Framed>
    </Section>
  );
}
