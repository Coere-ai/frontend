"use client";

import { useMemo, useState } from "react";

import type { PeakCell } from "@/lib/admin/activity";
import { compact } from "@/lib/dashboard/format";
import { Disclosure } from "@/stats/panel/parts";
import { MultiLineChart } from "@/stats/charts/multi-line-chart";
import { Framed, Section } from "@/stats/panel/ui";

import { MetricControl } from "./activity-controls";

export interface PeakMetric {
  key: string;
  label: string;
  /** "12 saves and sends"; the value is an hour's average, or a sum where `sum` is set. */
  unit: (n: number) => string;
  value: (c: PeakCell) => number;
}

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const hourText = (h: number) => `${String(h).padStart(2, "0")}:00`;

/**
 * Peak times in the zone the page is set to, as two charts that read at a
 * glance: bars by hour of the day, and bars by day of the week. With
 * `average` each figure is the mean of the range's hours that fall in it, so
 * a range that holds two Mondays and one Sunday still compares fairly; a
 * person's figures have no hour counts and show sums. The five busiest
 * hours of the week wait in a fold under them.
 */
export function PeakGrid({ title, cells, metrics, zone, average, note }: { title: string; cells: PeakCell[]; metrics: PeakMetric[]; zone: string; average: boolean; note?: string }) {
  const [key, setKey] = useState(metrics[0]!.key);
  const metric = metrics.find((m) => m.key === key) ?? metrics[0]!;
  const valueOf = useMemo(
    () => (c: PeakCell | undefined) => {
      if (!c) return 0;
      const v = metric.value(c);
      return average ? (c.hours > 0 ? v / c.hours : 0) : v;
    },
    [metric, average],
  );

  // By hour: the hour's figure over the week (its mean with `average`, else its sum).
  const byHour = useMemo(() => {
    const sum = new Array<number>(24).fill(0);
    const hours = new Array<number>(24).fill(0);
    for (const c of cells) {
      sum[c.hour]! += metric.value(c);
      hours[c.hour]! += c.hours;
    }
    return sum.map((v, h) => (average ? (hours[h]! > 0 ? v / hours[h]! : 0) : v));
  }, [cells, metric, average]);

  const byDay = useMemo(() => {
    const sum = new Array<number>(7).fill(0);
    const hours = new Array<number>(7).fill(0);
    for (const c of cells) {
      sum[c.dow]! += metric.value(c);
      hours[c.dow]! += c.hours;
    }
    return sum.map((v, d) => (average ? (hours[d]! > 0 ? v / hours[d]! : 0) : v));
  }, [cells, metric, average]);

  const busiest = useMemo(
    () =>
      [...cells]
        .map((c) => ({ c, v: valueOf(c) }))
        .filter((x) => x.v > 0)
        .sort((a, b) => b.v - a.v)
        .slice(0, 5),
    [cells, valueOf],
  );

  const fmt = average ? avg : compact;
  const hourSeries = [{ id: metric.key, label: average ? `${metric.label}, an hour on average` : metric.label, color: "var(--color-chart)", values: byHour, format: fmt }];
  const dayMax = Math.max(1e-9, ...byDay);
  const order = [1, 2, 3, 4, 5, 6, 0];

  return (
    <Section title={title} control={<MetricControl label="What the peak times count" value={key} onChange={setKey} options={metrics.map((m) => ({ value: m.key, label: m.label }))} />}>
      <div className="grid gap-3 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <Framed>
          <p className="mb-2 text-[11px] font-medium tracking-wider text-[color:var(--color-muted)] uppercase">{`By hour, ${zone}`}</p>
          <MultiLineChart
            labels={byHour.map((_, h) => `${hourText(h)} to ${hourText((h + 1) % 24)}`)}
            ticks={byHour.map((_, h) => (h % 3 === 0 ? hourText(h) : undefined))}
            series={hourSeries}
            type="bar"
            switchable={false}
            height={200}
          />
        </Framed>
        <Framed>
          <p className="mb-3 text-[11px] font-medium tracking-wider text-[color:var(--color-muted)] uppercase">By day of the week</p>
          <ul className="space-y-2" aria-label={`${metric.label} by day of the week`}>
            {order.map((d) => (
              <li key={d} className="flex items-center gap-3">
                <span className="w-9 shrink-0 text-[12.5px] text-[color:var(--color-ink)]">{SHORT[d]}</span>
                <div className="h-3 flex-1 overflow-hidden rounded-full" style={{ background: "var(--color-chart-track)" }}>
                  <div className="h-full rounded-full" style={{ width: `${Math.round((byDay[d]! / dayMax) * 100)}%`, background: "var(--color-chart)" }} />
                </div>
                <span className="w-14 shrink-0 text-right text-[12.5px] text-[color:var(--color-ink)] tabular-nums">{fmt(byDay[d]!)}</span>
              </li>
            ))}
          </ul>
        </Framed>
      </div>
      {note ? <p className="pt-2 text-[11.5px] text-[color:var(--color-muted)]">{note}</p> : null}
      <div className="pt-3 text-[12px] text-[color:var(--color-ink)]">
        <Disclosure summary="Busiest hours">
          {busiest.length ? (
            <ol className="list-decimal pl-5">
              {busiest.map(({ c, v }) => (
                <li key={`${c.dow}:${c.hour}`} className="tabular-nums">
                  {`${DAYS[c.dow]} ${hourText(c.hour)}, ${metric.unit(v)}${average ? " an hour" : ""}`}
                </li>
              ))}
            </ol>
          ) : (
            <p className="text-[color:var(--color-muted)]">Nothing in this range yet.</p>
          )}
        </Disclosure>
      </div>
    </Section>
  );
}

/** A count that may be an average: whole when large, one decimal when small. */
export const avg = (n: number): string => (n >= 10 || n === 0 ? compact(n) : (Math.round(n * 10) / 10).toString());
