"use client";

import { useState, type ReactNode } from "react";

import type { GrowthGrain, GrowthRange } from "@/lib/admin/growth-range";
import { GROWTH_RANGE_LABEL, GROWTH_RANGES } from "@/lib/admin/growth-range";
import type { GrowthPoint } from "@/lib/admin/growth-rows";
import { bucketLabel, bucketTick } from "@/lib/admin/growth-view";
import { compact } from "@/lib/dashboard/format";
import type { ChartType } from "@/stats/charts/chart-type-toggle";
import { MultiLineChart } from "@/stats/charts/multi-line-chart";
import { MoreMenu, type MenuItem } from "@/stats/panel/parts";
import { EmptyCard, Framed, Section, Segmented, Table } from "@/stats/panel/ui";

import { SERIES_COLORS } from "../day-chart";

/**
 * The parts the Growth and Retention pages share: the range picker, the
 * line for a database without migration 14, a chart card with its table
 * view, summary line and CSV link, and a chart over the readers' buckets.
 */

export function GrowthRangeControl({ value, onChange }: { value: GrowthRange; onChange: (v: GrowthRange) => void }) {
  return (
    <div role="group" aria-label="Range">
      <Segmented value={value} onChange={(v) => onChange(v as GrowthRange)} options={GROWTH_RANGES.map((r) => ({ value: r, label: GROWTH_RANGE_LABEL[r] }))} />
    </div>
  );
}

/** The one line a page shows before migration 14 has run. */
export function MigrationNote({ what }: { what: string }) {
  return (
    <p role="note" className="text-[13px] text-[color:var(--color-ink)]">
      Run migration 14 to see {what}.
    </p>
  );
}

/** A quiet link to one of the readers' CSV files. */
export function CsvLink({ href }: { href: string }) {
  return (
    <a
      href={href}
      download
      className="rounded-lg border px-2.5 py-1 text-[12px] transition-colors hover:bg-[color:var(--color-raised)]"
      style={{ borderColor: "var(--color-border)", background: "var(--color-canvas-soft)", color: "var(--color-ink)" }}
    >
      CSV
    </a>
  );
}

/** A note under a chart or a table: what it sums up, or how it is counted. */
export function Note({ children }: { children: ReactNode }) {
  return <p className="mt-2 text-[12px] text-[color:var(--color-muted)]">{children}</p>;
}

export interface TableView {
  head: string[];
  rows: ReactNode[][];
}

/**
 * A titled chart with a summary line under it, so no figure is told by the
 * chart alone. Its table view and its CSV wait in one "..." menu beside the
 * title, so a chart carries one quiet control, not three. With `empty` set
 * the card says that in place of the chart.
 */
export function ChartCard({
  title,
  table,
  summary,
  csv,
  extra,
  empty,
  children,
  id,
  def,
}: {
  title: string;
  /** The anchor, when the title's first words change with the range (src/admin/metrics/anchor.ts). */
  id?: string;
  /** A definition in place of the registry's. */
  def?: string;
  table?: TableView;
  summary?: ReactNode;
  csv?: string;
  extra?: ReactNode;
  empty?: string | null;
  children: ReactNode;
}) {
  const [view, setView] = useState("chart");
  const showTable = !empty && table && view === "table";
  const items: MenuItem[] = [
    ...(table ? [{ label: view === "table" ? "Show the chart" : "Show as a table", onSelect: () => setView(view === "table" ? "chart" : "table") }] : []),
    ...(csv ? [{ label: "Download CSV", href: csv, download: true }] : []),
  ];
  return (
    <Section
      title={title}
      id={id}
      def={def}
      control={
        empty ? undefined : (
          <div className="flex flex-wrap items-center gap-2">
            {extra}
            {items.length ? <MoreMenu label={`${title}: more`} items={items} /> : null}
          </div>
        )
      }
    >
      {empty ? (
        <EmptyCard>{empty}</EmptyCard>
      ) : showTable ? (
        <div className="max-h-[440px] overflow-y-auto rounded-xl">
          <Table head={table.head} rows={table.rows} empty="Nothing in this range." nowrap />
        </div>
      ) : (
        <Framed>{children}</Framed>
      )}
      {summary ? <Note>{summary}</Note> : null}
    </Section>
  );
}

export interface SeriesLine {
  id: string;
  label: string;
  value: (p: GrowthPoint) => number;
  /** How the table and the tooltip write a value; counts by default. */
  format?: (n: number) => string;
  color?: string;
}

/** Axis labels and ticks for the readers' buckets. */
export function bucketAxis(buckets: readonly string[], grain: GrowthGrain) {
  return { labels: buckets.map((b) => bucketLabel(b, grain)), ticks: buckets.map((b) => bucketTick(b, grain)) };
}

/**
 * Lines (or bars) over the Growth series, one axis for every line, with a
 * table of the same numbers a bucket a row. Empty when no line has
 * anything in the range.
 */
export function SeriesChart({
  title,
  grain,
  series,
  lines,
  summary,
  csv,
  extra,
  empty,
  type = "line",
  height = 260,
  money = false,
  id,
  def,
}: {
  title: string;
  id?: string;
  def?: string;
  grain: GrowthGrain;
  series: GrowthPoint[];
  lines: SeriesLine[];
  summary?: ReactNode;
  csv?: string;
  extra?: ReactNode;
  empty: string;
  type?: ChartType;
  height?: number;
  /** Every line is money: the axis writes it with the lines' format. */
  money?: boolean;
}) {
  const { labels, ticks } = bucketAxis(
    series.map((p) => p.bucket),
    grain,
  );
  const drawn = lines.map((l, i) => ({
    id: l.id,
    label: l.label,
    color: l.color ?? SERIES_COLORS[i % SERIES_COLORS.length]!,
    values: series.map(l.value),
    format: money ? l.format : undefined,
  }));
  const any = drawn.some((d) => d.values.some((v) => v !== 0));
  const table: TableView = {
    head: ["Bucket", ...lines.map((l) => l.label)],
    rows: series.map((p, i) => [labels[i], ...lines.map((l) => (l.format ?? compactOrWhole)(l.value(p)))]),
  };
  return (
    <ChartCard title={title} id={id} def={def} table={table} summary={summary} csv={csv} extra={extra} empty={any ? null : empty}>
      <MultiLineChart labels={labels} ticks={ticks} series={drawn} type={type} switchable={false} height={height} legend curve="linear" />
    </ChartCard>
  );
}

/** A count as the tables write it: whole below 10,000, short above. Fractions keep two places. */
export function compactOrWhole(n: number): string {
  if (!Number.isInteger(n)) return (Math.round(n * 100) / 100).toLocaleString("en-US");
  return Math.abs(n) < 10_000 ? n.toLocaleString("en-US") : compact(n);
}
