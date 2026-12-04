"use client";

import { useMemo, useState } from "react";

import type { CostRange } from "@/lib/admin/cost";
import { defaultGrain, GRAIN_LABEL, grainOptions, seriesNames, spendSeries, type CostGrain } from "@/lib/admin/cost-range";
import type { CostChart } from "@/lib/admin/types";
import { dollars } from "@/lib/dashboard/format";
import type { ChartType } from "@/stats/charts/chart-type-toggle";
import { toCumulativeValues } from "@/stats/charts/chart-series";
import { MultiLineChart } from "@/stats/charts/multi-line-chart";
import { MoreMenu } from "@/stats/panel/parts";
import { EmptyCard, Framed, Section, Segmented } from "@/stats/panel/ui";

/** The chart's two views: the bucket's whole spend, or each model's. */
const VIEWS = [
  { value: "models", label: "By model" },
  { value: "total", label: "All models" },
];

/**
 * Spending's main chart, over the page's range and nothing else. Its own
 * switch is the bucket size (hour, day, week, month) inside that range,
 * with a default per range, beside the view; the chart type and the
 * running total wait in its "..." menu. `colors` keeps each model's colour the page's.
 */
export function SpendChart({ range, chart, colors }: { range: CostRange; chart: CostChart; colors: (model: string) => string }) {
  const [view, setView] = useState("models");
  const [type, setType] = useState<ChartType>("line");
  const [cumulative, setCumulative] = useState(false);
  const [picked, setPicked] = useState<{ range: CostRange; grain: CostGrain } | null>(null);

  const options = grainOptions(range, chart.days.length, !!chart.hours);
  const grain = picked && picked.range === range && options.includes(picked.grain) ? picked.grain : defaultGrain(range, chart.days.length, !!chart.hours);

  const drawn = useMemo(() => {
    const s = spendSeries(chart, grain);
    const names = seriesNames(s.keys, grain);
    const run = (v: number[]) => (cumulative ? toCumulativeValues(v) : v);
    const lines =
      view === "total"
        ? [{ id: "total", label: "All models", color: "var(--color-series-1)", values: run(s.total), format: dollars }]
        : s.models.map((m) => ({ id: m.model || "reservations", label: m.label, color: colors(m.model), values: run(m.values), format: dollars }));
    return { ...names, lines, any: s.total.some((v) => v > 0) };
  }, [chart, grain, view, cumulative, colors]);

  const title = `Cost per ${GRAIN_LABEL[grain].toLowerCase()}`;
  // One bucket reads as a bar; a line needs two points.
  const shown: ChartType = drawn.labels.length < 2 ? "bar" : type;

  return (
    <Section
      title={title}
      id="section-cost-per-day"
      control={
        <div className="flex flex-wrap items-center gap-2">
          <div role="group" aria-label="View">
            <Segmented value={view} onChange={setView} options={VIEWS} />
          </div>
          {drawn.any ? (
            <>
              {options.length > 1 ? (
                <div role="group" aria-label="Bucket size">
                  <Segmented value={grain} onChange={(g) => setPicked({ range, grain: g as CostGrain })} options={options.map((g) => ({ value: g, label: GRAIN_LABEL[g] }))} />
                </div>
              ) : null}
              <MoreMenu
                label="Chart options"
                items={[
                  ...(["line", "area", "bar"] as const).filter((t) => t !== type).map((t) => ({ label: `Show as ${t === "line" ? "lines" : t === "area" ? "areas" : "bars"}`, onSelect: () => setType(t) })),
                  { label: cumulative ? "Show each period" : "Show the running total", onSelect: () => setCumulative(!cumulative) },
                ]}
              />
            </>
          ) : null}
        </div>
      }
    >
      {drawn.any ? (
        <Framed>
          {/* Days keep the smooth line; hours, weeks and months join their points straight, as few points read as a curve that is not there. */}
          <MultiLineChart labels={drawn.labels} ticks={drawn.ticks} series={drawn.lines} type={shown} switchable={false} height={320} legend curve={grain === "day" ? "smooth" : "linear"} />
        </Framed>
      ) : (
        <EmptyCard>No AI use in this range.</EmptyCard>
      )}
    </Section>
  );
}
