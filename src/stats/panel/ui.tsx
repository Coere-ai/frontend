// The panel's building blocks: stat cards, framed cards, titled sections,
// the segmented switch and the plain table. Shared by every admin page so
// they all read as one panel. Colours come only from the panel's tokens.

import { anchorId } from "@/admin/metrics/anchor";
import { MetricLabel, useDefinition } from "@/admin/metrics/metric-label";

export { MetricLabel } from "@/admin/metrics/metric-label";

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
}: {
  label: string;
  def?: string;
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
    <div id={anchor} className={`admin-anchor rounded-xl border px-4 py-4 ${className}`} style={{ borderColor: "var(--color-border)", background: "var(--color-surface)" }}>
      <div className="truncate text-[13px] text-[color:var(--color-muted)]">
        <MetricLabel label={label} def={words} />
      </div>
      <div className="mt-2 text-[26px] leading-none font-medium text-[color:var(--color-ink)] tabular-nums">{value}</div>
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
      <dt className="truncate text-[13px] text-[color:var(--color-muted)]">
        <MetricLabel label={label} def={words} />
      </dt>
      <dd className="mt-1 text-[18px] font-medium text-[color:var(--color-ink)] tabular-nums">{value}</dd>
    </div>
  );
}

/** The card every chart sits in. */
export function Framed({ children }: { children: React.ReactNode }) {
  return (
    <div className="rounded-xl border px-4 py-3" style={{ borderColor: "var(--color-border)", background: "var(--color-surface)" }}>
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
        <h3 className="text-[14px] font-medium text-[color:var(--color-ink)]">
          <MetricLabel label={title} def={def ?? found} />
        </h3>
        {/* Kept to the width of the screen, so a long switch scrolls inside itself on a phone. */}
        {control ? <div className="max-w-full min-w-0 [&_[role=group]]:max-w-full [&>*]:max-w-full">{control}</div> : null}
      </div>
      {children}
    </section>
  );
}

/**
 * A two or three way switch. The picked option is one surface step up with
 * a hairline, the panel's "on" state. Used where a toggle would have to be
 * labelled to say what its off state means.
 */
export function Segmented({ value, onChange, options }: { value: string; onChange: (v: string) => void; options: { value: string; label: string }[] }) {
  return (
    // Scrolls sideways inside itself on a narrow screen rather than widen the page.
    <div className="inline-flex max-w-full overflow-x-auto rounded-lg border p-0.5" style={{ borderColor: "var(--color-border)", background: "var(--color-surface)" }}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            onClick={() => onChange(o.value)}
            aria-pressed={on}
            className={`shrink-0 rounded-md px-2.5 py-1 text-[12px] whitespace-nowrap transition-colors ${on ? "" : "hover:text-[color:var(--color-ink)]"}`}
            style={
              on
                ? { background: "var(--color-raised)", color: "var(--color-ink)", boxShadow: "inset 0 1px 0 var(--color-highlight), 0 0 0 1px var(--color-border)" }
                : { color: "var(--color-muted)" }
            }
          >
            {o.label}
          </button>
        );
      })}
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
}: {
  head: string[];
  rows: React.ReactNode[][];
  empty: string;
  onRowClick?: (index: number) => void;
  nowrap?: boolean;
  /** How many columns from the start hold words and sit left; the rest are figures, right. */
  left?: number;
}) {
  if (!rows.length) return <EmptyCard>{empty}</EmptyCard>;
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
          </tr>
        </thead>
        <tbody>
          {rows.map((r, ri) => (
            <tr
              key={ri}
              className={`border-t ${onRowClick ? "cursor-pointer transition-colors hover:bg-[color:var(--color-canvas-soft)]" : ""}`}
              style={{ borderColor: "var(--color-rule-subtle)" }}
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
            </tr>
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
