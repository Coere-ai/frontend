// The panel's building blocks: stat cards, framed cards, titled sections,
// the segmented switch and the plain table. Shared by every admin page so
// they all read as one panel. Colours come only from the panel's tokens.

import { useId } from "react";

/**
 * A figure's label that shows its definition (src/admin/metrics/definitions.ts)
 * on hover or focus, in a small popover on the label itself. The label is
 * focusable and names the popover as its description, so a keyboard or a
 * screen reader gets the same words. With no definition it is plain text.
 */
export function MetricLabel({ label, def }: { label: string; def?: string }) {
  const id = useId();
  if (!def) return <>{label}</>;
  return (
    <span className="group/def relative inline-block max-w-full">
      <span
        tabIndex={0}
        aria-describedby={id}
        className="cursor-help underline decoration-[color:var(--color-muted-soft)] decoration-dotted underline-offset-[5px] outline-none focus-visible:text-[color:var(--color-ink)] focus-visible:decoration-[color:var(--color-ink)]"
      >
        {label}
      </span>
      <span
        role="tooltip"
        id={id}
        className="pointer-events-none invisible absolute top-full left-0 z-30 mt-2 w-[min(18rem,80vw)] rounded-lg border px-3 py-2 text-left text-[12px] leading-[1.45] font-normal text-[color:var(--color-ink)] opacity-0 shadow-lg transition-opacity group-focus-within/def:visible group-focus-within/def:opacity-100 group-hover/def:visible group-hover/def:opacity-100"
        style={{ borderColor: "var(--color-border)", background: "var(--color-raised)" }}
      >
        {def}
      </span>
    </span>
  );
}

/** How a stat card's change line reads: up and down tinted, the rest quiet. */
export type ChangeTone = "up" | "down" | "flat";

/**
 * One stat card: a label, a big figure and, when there is one, what it
 * changed by and against what period. `change` is the figure ("+12%") and
 * `against` names the period ("vs November"). `line` is a plain note in
 * place of a change. `def` is the figure's definition, shown on the label.
 */
export function Kpi({
  label,
  value,
  change,
  against,
  tone = "flat",
  line,
  def,
  className = "",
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
}) {
  const color = tone === "up" ? "var(--color-positive)" : tone === "down" ? "var(--color-negative)" : "var(--color-muted)";
  return (
    <div className={`rounded-2xl border p-5 ${className}`} style={{ borderColor: "var(--color-border)", background: "var(--color-surface)" }}>
      <div className="text-[13px] text-[color:var(--color-muted)]">
        <MetricLabel label={label} def={def} />
      </div>
      <div className="mt-3 text-[28px] leading-none font-medium text-[color:var(--color-ink)] tabular-nums">{value}</div>
      {change || against ? (
        <div className="mt-3 font-mono text-[12px] tabular-nums">
          {change ? <span style={{ color }}>{change}</span> : null}
          {against ? <span className="text-[color:var(--color-muted-soft)]">{change ? " " : ""}{against}</span> : null}
        </div>
      ) : line ? (
        <div className="mt-3 text-[12px] text-[color:var(--color-muted-soft)]">{line}</div>
      ) : null}
    </div>
  );
}

/** The card every chart sits in. */
export function Framed({ children }: { children: React.ReactNode }) {
  return (
    <div className="rounded-2xl border px-4 py-3" style={{ borderColor: "var(--color-border)", background: "var(--color-surface)" }}>
      {children}
    </div>
  );
}

export function Section({ title, children, control, id, def }: { title: string; children: React.ReactNode; control?: React.ReactNode; id?: string; def?: string }) {
  return (
    <section id={id} className={id ? "scroll-mt-20" : undefined}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-[15px] font-medium text-[color:var(--color-ink)]">
          <MetricLabel label={title} def={def} />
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
export const headCellClass = "px-3 py-2.5 text-[12px] font-normal text-[color:var(--color-muted)]";

/** A plain table, first column left, numbers right. `onRowClick` makes each
 *  row a way into something (the page table uses it to pick a page).
 *  `nowrap` keeps each cell on one line, so a wide table scrolls sideways
 *  on a phone rather than break its figures over lines. */
export function Table({
  head,
  rows,
  empty,
  onRowClick,
  nowrap = false,
}: {
  head: string[];
  rows: React.ReactNode[][];
  empty: string;
  onRowClick?: (index: number) => void;
  nowrap?: boolean;
}) {
  if (!rows.length) return <EmptyCard>{empty}</EmptyCard>;
  return (
    // Scrolls sideways rather than cut a wide table's last columns off.
    <div className="overflow-x-auto rounded-2xl border" style={{ borderColor: "var(--color-border)", background: "var(--color-surface)" }}>
      <table className="w-full text-[13px]">
        <thead>
          <tr>
            {head.map((h, i) => (
              <th key={`${h}-${i}`} className={`${headCellClass} ${i === 0 ? "text-left" : "text-right"} ${nowrap ? "whitespace-nowrap" : ""}`}>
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
            >
              {r.map((cell, ci) => (
                <td key={ci} className={`px-3 py-2.5 ${ci === 0 ? "text-left" : "text-right tabular-nums"} ${nowrap ? "whitespace-nowrap" : ""}`} style={{ color: "var(--color-ink)" }}>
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

/** The bordered note shown where a chart or table has nothing to draw yet. */
export function EmptyCard({ children }: { children: React.ReactNode }) {
  return (
    <div className="rounded-2xl border p-5 text-[13px]" style={{ borderColor: "var(--color-border)", background: "var(--color-surface)", color: "var(--color-muted)" }}>
      {children}
    </div>
  );
}
