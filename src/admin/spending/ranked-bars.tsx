import { EmptyCard } from "@/stats/panel/ui";

/**
 * A ranked list with thin bars: each row's name, its figure and its share
 * of the whole, over a hairline track. Smaller and different in kind from
 * the page's main chart, so the chart stays the thing the eye lands on.
 * Text stays in the text colours; the bar alone carries a row's colour.
 */
export interface RankedRow {
  id: string;
  label: string;
  value: number;
  color: string;
  /** A short quiet note after the name, like a request count. */
  note?: string;
  /** A small mark before the name, such as the Claude mark beside a model. */
  icon?: React.ReactNode;
}

export function RankedBars({ rows, format, empty }: { rows: RankedRow[]; format: (n: number) => string; empty: string }) {
  const total = rows.reduce((s, r) => s + r.value, 0);
  const max = Math.max(1, ...rows.map((r) => r.value));
  if (!rows.length || total <= 0)
    return (
      <EmptyCard>{empty}</EmptyCard>
    );
  return (
    <ul className="space-y-4 rounded-2xl border p-5" style={{ borderColor: "var(--color-border)", background: "var(--color-surface)" }}>
      {rows.map((r) => {
        const share = Math.round((r.value / total) * 100);
        return (
          <li key={r.id}>
            <div className="flex items-baseline gap-3">
              <span className="flex min-w-0 flex-1 items-center gap-2 truncate text-[13px] text-[color:var(--color-ink)]">
                {r.icon}
                {r.label}
                {r.note ? <span className="ml-2 text-[12px] text-[color:var(--color-muted-soft)]">{r.note}</span> : null}
              </span>
              <span className="text-[12px] tabular-nums text-[color:var(--color-muted-soft)]">{r.value > 0 && share === 0 ? "<1%" : `${share}%`}</span>
              <span className="w-24 text-right text-[13px] tabular-nums text-[color:var(--color-ink)]">{format(r.value)}</span>
            </div>
            <div className="mt-2 h-2 overflow-hidden rounded-full" style={{ background: "var(--color-chart-track)" }} aria-hidden="true">
              <div className="h-full rounded-full" style={{ width: `${Math.max(1, Math.round((r.value / max) * 100))}%`, background: r.color }} />
            </div>
          </li>
        );
      })}
    </ul>
  );
}
