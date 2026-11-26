"use client";

import { useMemo, useState } from "react";

import { sevenDayAverage, type ActivityDay } from "@/lib/admin/activity";
import { day } from "@/lib/dashboard/format";
import { MultiLineChart } from "@/stats/charts/multi-line-chart";
import { Framed, Section } from "@/stats/panel/ui";

import { fieldClass, fieldStyle } from "../controls";

export interface TrendMetric {
  key: string;
  label: string;
  value: (d: ActivityDay) => number;
  format?: (n: number) => string;
}

const short = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

/**
 * One metric over the range by UTC day, with its 7 day average: the day's
 * own line light and thin, the average the darker step of the same hue, so
 * a quiet weekend does not read as a fall. One axis for both, since they
 * are the same measure. The metric is a select, since six choices would
 * not fit a phone's width as a switch.
 */
export function TrendChart({ title, year, from, metrics }: { title: string; year: ActivityDay[]; from: string; metrics: TrendMetric[] }) {
  const [key, setKey] = useState(metrics[0]!.key);
  const metric = metrics.find((m) => m.key === key) ?? metrics[0]!;

  const chart = useMemo(() => {
    // The average reads the six days before the range too, so its first days are whole.
    const all = year.map((d) => metric.value(d));
    const avg = sevenDayAverage(all);
    const start = Math.max(0, year.findIndex((d) => d.date >= from));
    const days = year.slice(start);
    const every = Math.max(1, Math.ceil(days.length / 6));
    return {
      labels: days.map((d) => day(d.date)),
      ticks: days.map((d, i) => (i % every === 0 || i === days.length - 1 ? short(d.date) : undefined)),
      series: [
        { id: "day", label: `${metric.label} each day`, color: "var(--color-chart-soft)", values: all.slice(start), format: metric.format },
        { id: "avg", label: "7 day average", color: "var(--color-chart-deep)", values: avg.slice(start), format: metric.format },
      ],
    };
  }, [year, from, metric]);

  return (
    <Section
      title={title}
      control={
        <select aria-label="What the trend shows" value={key} onChange={(e) => setKey(e.target.value)} className={fieldClass.replace("w-full ", "w-auto ")} style={fieldStyle}>
          {metrics.map((m) => (
            <option key={m.key} value={m.key}>
              {m.label}
            </option>
          ))}
        </select>
      }
    >
      <Framed>
        <MultiLineChart labels={chart.labels} ticks={chart.ticks} series={chart.series} type="line" switchable={false} legend height={240} />
      </Framed>
    </Section>
  );
}
