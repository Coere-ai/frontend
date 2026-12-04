"use client";

import { byAi, byDirection, type BreakdownRow } from "@/lib/admin/activity";
import { compact } from "@/lib/dashboard/format";
import { Framed, Section } from "@/stats/panel/ui";

/** The features with no direction, named as the panel names them. */
const KIND_NAMES: Record<string, string> = {
  memory_search: "Memory searches",
  cori_chat: "Cori chats",
  extract_all: "Extract all runs",
  memory_built: "Memory builds",
  action_run: "Actions",
  voice: "Voice",
  rewrite: "Rewrites",
  file_upload: "File uploads",
  onboarding_done: "Onboardings finished",
};

const kindName = (k: string) => KIND_NAMES[k] ?? k.replace(/_/g, " ");

/**
 * One list of bars: each AI's share of one direction, the longest bar the
 * most used, every bar the same hue with its number written beside it.
 */
function Bars({ title, rows, empty }: { title: string; rows: { name: string; value: number; extra?: string }[]; empty: string }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <div>
      <h4 className="mb-2 text-[12px] font-semibold text-[color:var(--color-ink)]">{title}</h4>
      {rows.length ? (
        <ul className="space-y-2">
          {rows.map((r) => (
            <li key={r.name} className="grid grid-cols-[88px_1fr_auto] items-center gap-2 text-[12px] text-[color:var(--color-ink)]">
              <span className="truncate">{r.name}</span>
              <span className="h-2.5 rounded-sm" style={{ background: "var(--color-chart-track)" }} aria-hidden="true">
                <span className="block h-full rounded-sm" style={{ width: `${Math.max(2, (r.value / max) * 100)}%`, background: "var(--color-chart)" }} />
              </span>
              <span className="text-right whitespace-nowrap tabular-nums">
                {r.extra ? <span className="mr-2 text-[color:var(--color-muted-soft)]">{r.extra}</span> : null}
                {compact(r.value)}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-[12px] text-[color:var(--color-muted)]">{empty}</p>
      )}
    </div>
  );
}

/**
 * What moved where over the range: chats saved into Coere by the AI they
 * came from, memory sent into a chat by the AI it went to, the two
 * directions side by side, and the other features by how often they ran.
 */
export function AiBreakdown({ title, rows, rangeLabel }: { title: string; rows: BreakdownRow[]; rangeLabel: string }) {
  const ais = byAi(rows);
  const dir = byDirection(rows);
  const saved = ais.filter((a) => a.saved > 0).sort((a, b) => b.saved - a.saved).map((a) => ({ name: a.name, value: a.saved }));
  const sent = ais
    .filter((a) => a.sent > 0)
    .sort((a, b) => b.sent - a.sent)
    .map((a) => ({ name: a.name, value: a.sent, extra: `${compact(a.tokensSent)} tokens` }));
  const total = dir.saved + dir.sent;
  const share = (n: number) => (total ? `${Math.round((n / total) * 100)}%` : "0%");

  return (
    <Section title={title}>
      <Framed>
        <div className="space-y-5 py-2">
          <dl className="grid grid-cols-1 gap-3 text-[12px] text-[color:var(--color-ink)] sm:grid-cols-3">
            <div>
              <dt className="text-[color:var(--color-muted)]">Saved into Coere</dt>
              <dd className="text-[18px] font-medium tabular-nums">
                {compact(dir.saved)} chats
                <span className="ml-2 text-[12px] font-normal text-[color:var(--color-muted-soft)]">{share(dir.saved)}</span>
              </dd>
            </div>
            <div>
              <dt className="text-[color:var(--color-muted)]">Sent into a chat</dt>
              <dd className="text-[18px] font-medium tabular-nums">
                {compact(dir.sent)} times
                <span className="ml-2 text-[12px] font-normal text-[color:var(--color-muted-soft)]">{share(dir.sent)}</span>
              </dd>
            </div>
            <div>
              <dt className="text-[color:var(--color-muted)]">Tokens sent into chats</dt>
              <dd className="text-[18px] font-medium tabular-nums" title={`Over the last ${rangeLabel}`}>
                {compact(dir.tokensSent)}
              </dd>
            </div>
          </dl>
          <div className="grid gap-6 md:grid-cols-2">
            <Bars title="Saved from each AI" rows={saved} empty="No chat was saved in this range." />
            <Bars title="Sent into each AI" rows={sent} empty="No memory was sent in this range." />
          </div>
          {dir.other.length ? (
            <div>
              <h4 className="mb-1 text-[12px] font-semibold text-[color:var(--color-ink)]">Other features</h4>
              <p className="text-[12px] text-[color:var(--color-ink)]">{dir.other.map((o) => `${kindName(o.kind)} ${compact(o.uses)}`).join(", ")}</p>
            </div>
          ) : null}
        </div>
      </Framed>
    </Section>
  );
}
