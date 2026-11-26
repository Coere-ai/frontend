"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import { yearGrid, type ActivityDay } from "@/lib/admin/activity";
import { compact, day } from "@/lib/dashboard/format";
import { Framed, Section } from "@/stats/panel/ui";

import { MetricControl } from "./activity-controls";
import { heatColor, heatLegend, heatLevel, heatThresholds, type HeatLevel } from "./heat-scale";

/** One cell of a heat grid: its value and the words a screen reader and the readout say for it. */
export interface HeatCell {
  value: number;
  text: string;
}

/**
 * A grid of heat cells in rows and columns, shared by the year graph and the
 * peak times. It is an ARIA grid: one cell takes Tab, the arrow keys move
 * through the rest, Home and End go to the row's ends. The cell under the
 * pointer or the focus is read out in the line under the grid, so nothing
 * is told by colour alone. A null cell is a day outside the data and is left
 * blank.
 */
export function HeatGrid({
  label,
  rows,
  columns,
  cell,
  columnLabels,
  rowLabels,
  cellSize = 11,
  gap = 2,
  start,
  empty,
  format = compact,
}: {
  label: string;
  rows: number;
  columns: number;
  cell: (row: number, col: number) => HeatCell | null;
  /** Labels over some columns, such as month names over the year. */
  columnLabels: { col: number; label: string }[];
  /** A label beside some rows, such as Mon, Wed and Fri. */
  rowLabels: (string | null)[];
  cellSize?: number;
  gap?: number;
  /** The cell that takes Tab first. */
  start: [number, number];
  /** What the readout says before anything is picked. */
  empty: string;
  /** How the legend writes a step's bound. */
  format?: (n: number) => string;
}) {
  const cells = useMemo(() => {
    const out: (HeatCell | null)[][] = [];
    for (let r = 0; r < rows; r++) {
      const row: (HeatCell | null)[] = [];
      for (let c = 0; c < columns; c++) row.push(cell(r, c));
      out.push(row);
    }
    return out;
  }, [rows, columns, cell]);
  const thresholds = useMemo(() => heatThresholds(cells.flat().map((c) => c?.value ?? 0)), [cells]);
  const [active, setActive] = useState<[number, number]>(start);
  const [shown, setShown] = useState<[number, number] | null>(null);
  const refs = useRef(new Map<string, SVGRectElement>());

  const left = 30;
  const top = 16;
  const step = cellSize + gap;
  const width = left + columns * step;
  const height = top + rows * step;

  const move = (r: number, c: number) => {
    const rr = Math.max(0, Math.min(rows - 1, r));
    const cc = Math.max(0, Math.min(columns - 1, c));
    setActive([rr, cc]);
    setShown([rr, cc]);
    refs.current.get(`${rr}:${cc}`)?.focus();
  };

  const onKey = (e: React.KeyboardEvent, r: number, c: number) => {
    const to: Record<string, [number, number]> = {
      ArrowRight: [r, c + 1],
      ArrowLeft: [r, c - 1],
      ArrowDown: [r + 1, c],
      ArrowUp: [r - 1, c],
      Home: [r, 0],
      End: [r, columns - 1],
    };
    const next = to[e.key];
    if (!next) return;
    e.preventDefault();
    move(next[0], next[1]);
  };

  const picked = shown ? cells[shown[0]]?.[shown[1]] : null;

  return (
    <div>
      <svg width={width} height={height} className="block" role="grid" aria-label={label} aria-rowcount={rows} aria-colcount={columns}>
        {columnLabels.map((m) => (
          <text key={`c${m.col}`} x={left + m.col * step} y={10} fontSize="9" fill="var(--color-muted)" aria-hidden="true">
            {m.label}
          </text>
        ))}
        {rowLabels.map((l, r) =>
          l ? (
            <text key={`r${r}`} x={0} y={top + r * step + cellSize - 2} fontSize="9" fill="var(--color-muted)" aria-hidden="true">
              {l}
            </text>
          ) : null,
        )}
        {cells.map((row, r) => (
          <g key={r} role="row" aria-rowindex={r + 1}>
            {row.map((c, col) => {
              const isActive = active[0] === r && active[1] === col;
              const isShown = shown?.[0] === r && shown?.[1] === col;
              const level: HeatLevel = c ? heatLevel(c.value, thresholds) : 0;
              return (
                <rect
                  key={col}
                  ref={(el) => {
                    if (el) refs.current.set(`${r}:${col}`, el);
                    else refs.current.delete(`${r}:${col}`);
                  }}
                  role="gridcell"
                  aria-colindex={col + 1}
                  aria-label={c ? c.text : "No data"}
                  aria-selected={isShown}
                  tabIndex={isActive ? 0 : -1}
                  x={left + col * step}
                  y={top + r * step}
                  width={cellSize}
                  height={cellSize}
                  rx={2}
                  fill={c ? heatColor(level) : "transparent"}
                  stroke={isShown ? "var(--color-ink)" : c && level === 0 ? "var(--color-heat-edge)" : "none"}
                  strokeWidth={isShown ? 1.5 : 1}
                  className="outline-none"
                  onKeyDown={(e) => onKey(e, r, col)}
                  onFocus={() => {
                    setActive([r, col]);
                    setShown([r, col]);
                  }}
                  onMouseEnter={() => setShown([r, col])}
                />
              );
            })}
          </g>
        ))}
      </svg>
      <p aria-live="polite" className="mt-2 min-h-[1.25rem] text-[12px] text-[color:var(--color-ink)]">
        {picked ? picked.text : empty}
      </p>
      <HeatLegend thresholds={thresholds} format={format} />
    </div>
  );
}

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
}

const WEEKDAYS = [null, "Mon", null, "Wed", null, "Fri", null];
const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/**
 * The year as GitHub draws it: a column per week, Sunday at the top, the
 * newest week on the right, each day a step of one hue. The metric switch
 * picks what a day counts. At phone width the grid scrolls inside its card
 * and opens on the newest week. The table under it says the same by month.
 */
export function YearGraph({ title, days, today, metrics, note }: { title: string; days: ActivityDay[]; today: string; metrics: DayMetric[]; note?: string }) {
  const [key, setKey] = useState(metrics[0]!.key);
  const metric = metrics.find((m) => m.key === key) ?? metrics[0]!;
  const grid = useMemo(() => yearGrid(days.map((d) => ({ date: d.date, value: metric.value(d) })), today), [days, today, metric]);
  const scroller = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollLeft = el.scrollWidth;
  }, [grid]);

  const cell = useMemo(
    () => (row: number, col: number) => {
      const c = grid.weeks[col]?.[row];
      return c ? { value: c.value, text: `${day(c.date)}: ${metric.unit(c.value)}` } : null;
    },
    [grid, metric],
  );

  const lastWeek = grid.weeks.length - 1;
  const todayRow = Math.max(0, grid.weeks[lastWeek]?.findLastIndex((c) => c !== null) ?? 0);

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
    <Section title={title} control={<MetricControl label="What the year graph counts" value={key} onChange={setKey} options={metrics.map((m) => ({ value: m.key, label: m.label }))} />}>
      <Framed>
        <div ref={scroller} className="overflow-x-auto py-2">
          <HeatGrid
            label={`${metric.label} by day over the last year`}
            rows={7}
            columns={grid.weeks.length}
            cell={cell}
            columnLabels={grid.months.map((m) => ({ col: m.week, label: m.label }))}
            rowLabels={WEEKDAYS}
            start={[todayRow, lastWeek]}
            empty="Point at a day, or tab into the graph and use the arrow keys."
          />
        </div>
        {note ? <p className="pb-1 text-[11.5px] text-[color:var(--color-muted)]">{note}</p> : null}
        <details className="pb-2 text-[12px] text-[color:var(--color-ink)]">
          <summary className="cursor-pointer py-1">The year as a table</summary>
          <div className="mt-2 overflow-x-auto">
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
        </details>
      </Framed>
    </Section>
  );
}
