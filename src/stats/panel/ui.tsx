// The panel's building blocks: stat cards, framed cards, titled sections,
// the segmented switch and the plain table. Shared by every admin page so
// they all read as one panel. Colours come only from the panel's tokens.

import { Fragment } from "react";

import { anchorId } from "@/admin/metrics/anchor";
import { PlusMinus } from "@/stats/panel/plus-minus";
import { MetricLabel, useDefinition } from "@/admin/metrics/metric-label";

export { MetricLabel } from "@/admin/metrics/metric-label";

/** The small label over a figure or a block: capitals, spaced, quiet. */
export const LABEL = "truncate text-[11px] font-medium tracking-wider text-[color:var(--color-muted)] uppercase";

/** How a stat card's change line reads: up and down tinted, the rest quiet. */
export type ChangeTone = "up" | "down" | "flat";

/**
 * One stat card: a label, a big figure and, when there is one, what it
 * changed by and against what period. `change` is the figure ("+12%") and
 * `against` names the period ("vs November"). `line` is a plain note in
 * place of a change, a few words. The label shows the figure's definition
 * from the registry on hover or focus; `def` gives one in its place.
 */
export function Kpi({
  label,
  value,
  change,
  against,
  tone = "flat",
  line,
  className = "",
  id,
  def,
  icon,
}: {
  label: string;
  def?: string;
  /** A small mark before the label, such as the Claude mark beside AI cost. */
  icon?: React.ReactNode;
  value: string;
  change?: string;
  against?: string;
  tone?: ChangeTone;
  line?: string;
  /** Grid placement, like a wider span for the card that leads a row. */
  className?: string;
  /** The anchor Spotlight and the assistant jump to; from the label unless set (src/admin/metrics/anchor.ts). */
  id?: string;
}) {
  const color = tone === "up" ? "var(--color-positive)" : tone === "down" ? "var(--color-negative)" : "var(--color-muted)";
  const anchor = id ?? anchorId("tile", label);
  const found = useDefinition(anchor);
  // A tile shows its figure and, when there is one, its change. A plain note
  // waits in the label's popover with the definition, so no tile carries a
  // line of small print under its number.
  const words = [def ?? found, line].filter(Boolean).join("\n\n") || undefined;
  return (
    <div id={anchor} className={`admin-anchor rounded-xl border px-4 py-3.5 ${className}`} style={{ borderColor: "var(--color-border)", background: "var(--color-surface)" }}>
      <div className={`${LABEL} ${icon ? "flex items-center gap-1.5" : ""}`}>
        {icon}
        <MetricLabel label={label} def={words} />
      </div>
      <div className="mt-1.5 text-[22px] leading-tight font-semibold tracking-tight text-[color:var(--color-ink)] tabular-nums">{value}</div>
      {change || against ? (
        <div className="mt-2 truncate text-[12px] tabular-nums">
          {change ? <span style={{ color }}>{change}</span> : null}
          {against ? <span className="text-[color:var(--color-muted-soft)]">{change ? " " : ""}{against}</span> : null}
        </div>
      ) : null}
    </div>
  );
}

/**
 * Figures without a box each: a label over a value, in a quiet grid. For
 * the secondary figures a page keeps one click away or below its tiles.
 */
export function StatList({ items, columns = 5 }: { items: { label: string; value: string; id?: string; line?: string }[]; columns?: 4 | 5 }) {
  return (
    <dl className={`grid grid-cols-2 gap-x-6 gap-y-5 sm:grid-cols-3 ${columns === 4 ? "lg:grid-cols-4" : "lg:grid-cols-5"}`}>
      {items.map((i) => (
        <StatItem key={i.label} {...i} />
      ))}
    </dl>
  );
}

function StatItem({ label, value, id, line }: { label: string; value: string; id?: string; line?: string }) {
  const anchor = id ?? anchorId("tile", label);
  const found = useDefinition(anchor);
  const words = [found, line].filter(Boolean).join("\n\n") || undefined;
  return (
    <div id={anchor} className="admin-anchor min-w-0">
      <dt className={LABEL}>
        <MetricLabel label={label} def={words} />
      </dt>
      <dd className="mt-1 text-[18px] font-semibold tracking-tight text-[color:var(--color-ink)] tabular-nums">{value}</dd>
    </div>
  );
}

/** The card every chart sits in. */
export function Framed({ children }: { children: React.ReactNode }) {
  return (
    <div className="rounded-2xl border px-4 py-4 sm:px-5" style={{ borderColor: "var(--color-border)", background: "var(--color-surface)" }}>
      {children}
    </div>
  );
}

/** A titled block. Its anchor comes from the title unless `id` is set (src/admin/metrics/anchor.ts); its title shows the registry's definition. */
export function Section({ title, children, control, id, def }: { title: string; children: React.ReactNode; control?: React.ReactNode; id?: string; def?: string }) {
  const anchor = id ?? anchorId("section", title);
  const found = useDefinition(anchor);
  return (
    <section id={anchor} className="admin-anchor">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-[11px] font-semibold tracking-widest text-[color:var(--color-ink)] uppercase">
          <MetricLabel label={title} def={def ?? found} />
        </h3>
        {/* Kept to the width of the screen, so a long switch scrolls inside itself on a phone. */}
        {control ? <div className="max-w-full min-w-0 [&_[role=group]]:max-w-full [&>*]:max-w-full">{control}</div> : null}
      </div>
      {children}
    </section>
  );
}

/** The capsule row's look, shared with the range pills and the tab capsules. */
export const CAPSULES = "inline-flex max-w-full items-center gap-0.5 overflow-x-auto rounded-full border p-0.5";
export const CAPSULES_STYLE = { borderColor: "var(--color-border)", background: "var(--color-surface)" } as const;

/** One capsule: the picked one filled off white with dark words, the rest quiet. */
export function capsule(on: boolean): { className: string; style: React.CSSProperties } {
  return {
    className: `shrink-0 rounded-full px-3 py-1 text-[12px] font-medium whitespace-nowrap transition-colors ${on ? "" : "hover:bg-[color:var(--color-raised)] hover:text-[color:var(--color-ink)]"}`,
    style: on ? { background: "var(--color-accent)", color: "var(--color-on-ink)" } : { color: "var(--color-muted)" },
  };
}

/**
 * A two or more way switch as a row of capsules. The picked capsule is
 * filled off white. Used for a page's ranges and for the kinds of a list.
 */
export function Segmented({ value, onChange, options }: { value: string; onChange: (v: string) => void; options: { value: string; label: string }[] }) {
  return (
    // Scrolls sideways inside itself on a narrow screen rather than widen the page.
    <div className={CAPSULES} style={CAPSULES_STYLE}>
      {options.map((o) => {
        const on = o.value === value;
        const c = capsule(on);
        return (
          <button key={o.value} type="button" onClick={() => onChange(o.value)} aria-pressed={on} className={c.className} style={c.style}>
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

/**
 * A page's tabs as capsules: each tab a capsule, the open one filled. An
 * ARIA tab list: `id` names each tab `${id}-tab-${tab}` and the panel it
 * controls `${id}-panel-${tab}`.
 */
export function TabCapsules<T extends string>({ id, label, tabs, value, onPick }: { id: string; label: string; tabs: readonly { id: T; label: string; count?: number | null }[]; value: T; onPick: (t: T) => void }) {
  return (
    <div role="tablist" aria-label={label} className={CAPSULES} style={CAPSULES_STYLE}>
      {tabs.map((t) => {
        const on = t.id === value;
        const c = capsule(on);
        return (
          <button key={t.id} id={`${id}-tab-${t.id}`} role="tab" type="button" aria-selected={on} aria-controls={`${id}-panel-${t.id}`} onClick={() => onPick(t.id)} className={`${c.className} inline-flex items-center gap-1.5 px-3.5 py-1.5 text-[13px]`} style={c.style}>
            {t.label}
            {t.count !== undefined && t.count !== null ? <span className="tabular-nums opacity-60">{t.count.toLocaleString("en-US")}</span> : null}
          </button>
        );
      })}
    </div>
  );
}

/**
 * How much of a limit is used, as a thin bar with the share beside it. The
 * bar turns amber past 80% and red at the limit. With no limit it reads
 * "No limit" and the bar stays empty.
 */
export function Meter({ used, limit, label, wide = false }: { used: number; limit: number | null; label?: string; wide?: boolean }) {
  const share = limit && limit > 0 ? used / limit : null;
  const pct = share === null ? 0 : Math.min(100, Math.round(share * 100));
  const tone = share === null ? "var(--color-muted-soft)" : share >= 1 ? "var(--color-negative)" : share >= 0.8 ? "var(--color-series-4)" : "var(--color-chart)";
  const text = share === null ? "No limit" : `${share > 0 && pct === 0 ? "<1" : pct}%`;
  return (
    <div className={`flex min-w-0 items-center gap-2.5 ${wide ? "w-full" : "w-[9.5rem]"}`} role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label={label ?? "Usage"} aria-valuetext={text}>
      <div className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full" style={{ background: "var(--color-chart-track)" }}>
        <div className="h-full rounded-full transition-[width] duration-500" style={{ width: `${share === null ? 0 : Math.max(pct, share > 0 ? 2 : 0)}%`, background: tone }} />
      </div>
      <span className="w-12 shrink-0 text-right text-[12px] text-[color:var(--color-ink)] tabular-nums">{text}</span>
    </div>
  );
}

/** The head cell look every admin table shares. */
export const headCellClass = "px-4 py-2.5 text-[12px] font-normal text-[color:var(--color-muted)]";

/** The body cell every admin table shares: one line, a generous height. */
export const bodyCellClass = "px-4 py-3";

/** A plain table, first column left, numbers right. `onRowClick` makes each
 *  row a way into something (the page table uses it to pick a page).
 *  Each cell stays on one line (`nowrap`, on unless turned off), so a wide
 *  table scrolls sideways inside its box on a phone rather than break its
 *  figures and dates over lines. */
export function Table({
  head,
  rows,
  empty,
  onRowClick,
  nowrap = true,
  left = 1,
  open,
  detail,
}: {
  head: string[];
  rows: React.ReactNode[][];
  empty: string;
  onRowClick?: (index: number) => void;
  nowrap?: boolean;
  /** How many columns from the start hold words and sit left; the rest are figures, right. */
  left?: number;
  /** The row opened in place, with `detail`: a click on a row then opens it under itself, with a plus or minus at its end. */
  open?: number | null;
  detail?: (index: number) => React.ReactNode;
}) {
  if (!rows.length) return <EmptyCard>{empty}</EmptyCard>;
  const cols = head.length + (detail ? 1 : 0);
  return (
    // Scrolls sideways rather than cut a wide table's last columns off.
    <div className="overflow-x-auto rounded-xl border" style={{ borderColor: "var(--color-border)", background: "var(--color-surface)" }}>
      <table className="w-full text-[13px]">
        <thead>
          <tr>
            {head.map((h, i) => (
              <th key={`${h}-${i}`} className={`${headCellClass} ${i < left ? "text-left" : "text-right"} ${nowrap ? "whitespace-nowrap" : ""}`}>
                {h}
              </th>
            ))}
            {detail ? <th aria-label="Open" className={headCellClass} /> : null}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, ri) => (
            <Fragment key={ri}>
            <tr
              aria-expanded={detail ? open === ri : undefined}
              className={`border-t ${onRowClick ? "cursor-pointer transition-colors hover:bg-[color:var(--color-canvas-soft)]" : ""}`}
              style={{ borderColor: "var(--color-rule-subtle)", background: detail && open === ri ? "var(--color-canvas-soft)" : undefined }}
              onClick={onRowClick ? () => onRowClick(ri) : undefined}
              // A row that opens something is reachable from the keyboard too.
              tabIndex={onRowClick ? 0 : undefined}
              onKeyDown={
                onRowClick
                  ? (e) => {
                      if (e.target !== e.currentTarget || (e.key !== "Enter" && e.key !== " ")) return;
                      e.preventDefault();
                      onRowClick(ri);
                    }
                  : undefined
              }
            >
              {r.map((cell, ci) => (
                <td key={ci} className={`${bodyCellClass} ${ci < left ? "text-left" : "text-right tabular-nums"} ${nowrap ? "whitespace-nowrap" : ""}`} style={{ color: "var(--color-ink)" }}>
                  {cell}
                </td>
              ))}
              {detail ? (
                <td className="w-10 py-3 pr-4 text-right text-[color:var(--color-ink)]">
                  <PlusMinus open={open === ri} />
                </td>
              ) : null}
            </tr>
            {detail && open === ri ? (
              <tr style={{ background: "var(--color-canvas-soft)" }}>
                <td colSpan={cols} className="border-t px-4 py-4 whitespace-normal" style={{ borderColor: "var(--color-rule-subtle)" }}>
                  {detail(ri)}
                </td>
              </tr>
            ) : null}
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** The one empty state every page shares: a quiet centred line in a hairline box. */
export function EmptyCard({ children }: { children: React.ReactNode }) {
  return (
    <div className="rounded-xl border px-4 py-8 text-center text-[13px]" style={{ borderColor: "var(--color-border)", color: "var(--color-muted)" }}>
      {children}
    </div>
  );
}
