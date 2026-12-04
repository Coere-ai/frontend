"use client";

import { useMemo, useState } from "react";

import type { PeakCell } from "@/lib/admin/activity";
import { compact } from "@/lib/dashboard/format";
import { Framed, Section } from "@/stats/panel/ui";

import { MetricControl } from "./activity-controls";
import { HeatGrid } from "./year-graph";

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
 * Peak times: a row per day of the week and a column per hour, in the zone
 * the page is set to, each cell a step of one hue. With `average` a cell is
 * the mean of the range's hours that fall in it, so a range that holds two
 * Mondays and one Sunday still compares fairly; a person's grid has no
 * hour counts and shows sums. The five busiest cells are listed under it.
 */
export function PeakGrid({ title, cells, metrics, zone, average, note }: { title: string; cells: PeakCell[]; metrics: PeakMetric[]; zone: string; average: boolean; note?: string }) {
  const [key, setKey] = useState(metrics[0]!.key);
  const metric = metrics.find((m) => m.key === key) ?? metrics[0]!;
  const at = useMemo(() => new Map(cells.map((c) => [c.dow * 24 + c.hour, c])), [cells]);
  const valueOf = useMemo(
    () => (c: PeakCell | undefined) => {
      if (!c) return 0;
      const v = metric.value(c);
      return average ? (c.hours > 0 ? v / c.hours : 0) : v;
    },
    [metric, average],
  );

  const cell = useMemo(
    () => (row: number, col: number) => {
      const v = valueOf(at.get(row * 24 + col));
      return { value: v, text: `${DAYS[row]} ${hourText(col)} to ${hourText((col + 1) % 24)}: ${metric.unit(v)}${average ? " an hour on average" : ""}` };
    },
    [at, valueOf, metric, average],
  );

  const busiest = useMemo(
    () =>
      [...cells]
        .map((c) => ({ c, v: valueOf(c) }))
        .filter((x) => x.v > 0)
        .sort((a, b) => b.v - a.v)
        .slice(0, 5),
    [cells, valueOf],
  );

  const columnLabels = [0, 6, 12, 18].map((h) => ({ col: h, label: hourText(h) }));

  return (
    <Section title={title} control={<MetricControl label="What the peak times count" value={key} onChange={setKey} options={metrics.map((m) => ({ value: m.key, label: m.label }))} />}>
      <Framed>
        <div className="overflow-x-auto py-2">
          <HeatGrid
            label={`${metric.label} by day of week and hour, ${zone}`}
            rows={7}
            columns={24}
            cell={cell}
            columnLabels={columnLabels}
            rowLabels={SHORT}
            cellSize={10}
            gap={2}
            format={average ? avg : compact}
            start={[1, 9]}
            empty={`Hours in ${zone}. Point at a cell, or tab into the grid and use the arrow keys.`}
          />
        </div>
        {note ? <p className="pb-1 text-[11.5px] text-[color:var(--color-muted)]">{note}</p> : null}
        <div className="pb-2 text-[12px] text-[color:var(--color-ink)]">
          <p className="py-1 font-medium">Busiest hours</p>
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
        </div>
      </Framed>
    </Section>
  );
}

/** A count that may be an average: whole when large, one decimal when small. */
export const avg = (n: number): string => (n >= 10 || n === 0 ? compact(n) : (Math.round(n * 10) / 10).toString());
