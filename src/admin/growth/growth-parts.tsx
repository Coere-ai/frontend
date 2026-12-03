"use client";

import { useMemo, useState } from "react";

import type { AiBreakdownRow, FunnelStep, TimingRow } from "@/lib/admin/growth-rows";
import { MEASURE_LABEL } from "@/lib/admin/growth-rows";
import { msText, pct, timingsForAll } from "@/lib/admin/growth-view";
import { compact, whole } from "@/lib/dashboard/format";
import { TIMING_EDGES_MS } from "@/lib/growth/savings";
import { EmptyCard, Framed, Section, Segmented, Table } from "@/stats/panel/ui";

import { MetricControl } from "../activity/activity-controls";
import { Note } from "./chart-card";

/** One funnel bar: its name, count, share of the step before, and a thin bar against the group's largest. */
function FunnelRow({ step, max, share }: { step: FunnelStep; max: number; share: boolean }) {
  const width = max > 0 ? Math.max(step.value > 0 ? 1 : 0, Math.round((step.value / max) * 100)) : 0;
  return (
    <li>
      <div className="flex items-baseline gap-3">
        <span className="w-5 shrink-0 font-mono text-[12px] text-[color:var(--color-muted-soft)]">{step.step}</span>
        <span className="min-w-0 flex-1 truncate text-[13px] text-[color:var(--color-ink)]">{step.label}</span>
        <span className="font-mono text-[12px] tabular-nums text-[color:var(--color-muted-soft)]">
          {!share || step.shareOfPrevious === null ? "" : `${pct(step.shareOfPrevious)} of step ${step.step - 1}`}
        </span>
        <span className="w-16 text-right text-[13px] tabular-nums text-[color:var(--color-ink)]">{whole(step.value)}</span>
      </div>
      <div className="mt-2 ml-8 h-1.5 overflow-hidden rounded-full" style={{ background: "var(--color-chart-track)" }} aria-hidden="true">
        <div className="h-full rounded-full" style={{ width: `${width}%`, background: "var(--color-chart)" }} />
      </div>
    </li>
  );
}

/**
 * The funnel in two groups. Site visitors and installs reported are
 * counts of their own, since they are not the same people as the sign
 * ups; from Sign ups started on, each step is a share of the one before.
 */
export function Funnel({ steps, rangeWords }: { steps: FunnelStep[]; rangeWords: string }) {
  const own = steps.filter((s) => s.ownCount);
  const people = steps.filter((s) => !s.ownCount);
  const ownMax = Math.max(0, ...own.map((s) => s.value));
  const peopleMax = Math.max(0, ...people.map((s) => s.value));
  if (!steps.length || steps.every((s) => s.value === 0)) {
    return (
      <Section title="Funnel">
        <EmptyCard>No sign ups in this range. No installs reported yet.</EmptyCard>
      </Section>
    );
  }
  const installs = own.find((s) => s.name === "installs");
  return (
    <Section title="Funnel">
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-[2fr_3fr]">
        <div className="rounded-2xl border p-5" style={{ borderColor: "var(--color-border)", background: "var(--color-surface)" }}>
          <h4 className="mb-4 text-[12px] text-[color:var(--color-muted)]">Counted on their own</h4>
          <ul className="space-y-4">
            {own.map((s) => (
              <FunnelRow key={s.step} step={s} max={ownMax} share={false} />
            ))}
          </ul>
          {installs && installs.value === 0 ? <p className="mt-4 text-[12px] text-[color:var(--color-muted)]">No installs reported yet.</p> : null}
        </div>
        <div className="rounded-2xl border p-5" style={{ borderColor: "var(--color-border)", background: "var(--color-surface)" }}>
          <h4 className="mb-4 text-[12px] text-[color:var(--color-muted)]">People who started a sign up</h4>
          <ul className="space-y-4">
            {people.map((s, i) => (
              <FunnelRow key={s.step} step={s} max={peopleMax} share={i > 0} />
            ))}
          </ul>
        </div>
      </div>
      <Note>
        Over the {rangeWords}. Each step from 4 on is a share of the step before it. Site visitors are browsers that accepted cookies. Installs reported come from Coere versions that send the install ping. Steps 5 to 7 follow the accounts made in the range: a
        connected Coere and a first memory within 30 days, and an active day 7 to 13 days after sign up.
      </Note>
    </Section>
  );
}

/** What a timing row's sizes say, in a few words. */
function sizes(t: TimingRow): string {
  switch (t.kind) {
    case "chat_save":
      return t.charsPerRun === null ? "" : `${compact(t.charsPerRun)} characters a chat`;
    case "extract_all":
      return `${compact(t.chats)} chats, ${pct(t.failureShare, "no")} failed`;
    case "memory_build":
      return `${t.memoriesPerRun === null ? "" : `${compact(t.memoriesPerRun)} memories a build, `}${whole(t.firstBuilds)} first ${t.firstBuilds === 1 ? "build" : "builds"}`;
    case "context_import":
      return `${t.memoriesPerRun === null ? "" : `${compact(t.memoriesPerRun)} memories, `}sends ${pct(t.compression, "none")} of the source`;
    case "transfer":
      return `${compact(t.tokensMoved)} tokens moved`;
    default:
      return "";
  }
}

/** The 12 bucket edges as short names: "under 100 ms", "100 ms", ..., "2 min or more". */
const BUCKET_NAMES = TIMING_EDGES_MS.map((e, i) => (i === 0 ? `under ${msText(TIMING_EDGES_MS[1])}` : i === TIMING_EDGES_MS.length - 1 ? `${msText(e)} or more` : `from ${msText(e)}`));

/** One row's histogram: 12 thin columns, each named, with its count. */
function Buckets({ row }: { row: TimingRow }) {
  const max = Math.max(1, ...row.hist);
  const total = row.hist.reduce((a, b) => a + b, 0);
  return (
    <div>
      <ul className="grid grid-cols-6 gap-x-2 gap-y-4 sm:grid-cols-12" aria-label={`${MEASURE_LABEL[row.kind]} by how long it took`}>
        {row.hist.map((n, i) => (
          <li key={i} className="flex flex-col items-center gap-1">
            <span className="font-mono text-[11px] tabular-nums text-[color:var(--color-ink)]">{compact(n)}</span>
            <span className="flex h-20 w-full max-w-[24px] items-end">
              <span className="block w-full rounded-t-[4px]" style={{ height: `${n > 0 ? Math.max(4, Math.round((n / max) * 100)) : 0}%`, background: "var(--color-chart)" }} />
            </span>
            <span className="text-center text-[10.5px] leading-tight text-[color:var(--color-muted)]">{BUCKET_NAMES[i]}</span>
          </li>
        ))}
      </ul>
      <Note>
        {whole(total)} timed {total === 1 ? "run" : "runs"}. p50 and p90 are read from these buckets, in a straight line inside the bucket they fall in.
      </Note>
    </div>
  );
}

/**
 * Timings for every AI together: runs, the average, p50 and p90, and what
 * each kind's sizes say. Extract all and a build are timed per chat. The
 * buckets behind a row show on request.
 */
export function Timings({ rows: all }: { rows: TimingRow[] }) {
  const rows = timingsForAll(all);
  const [shown, setShown] = useState<string>("");
  const picked = rows.find((r) => r.kind === shown) ?? null;
  if (!rows.length || rows.every((r) => r.runs === 0)) {
    return (
      <Section title="Timings">
        <EmptyCard>No timings yet. They arrive from Coere versions that send them.</EmptyCard>
      </Section>
    );
  }
  return (
    <Section
      title="Timings"
      control={
        <MetricControl
          label="Show the buckets of one timing"
          value={shown}
          onChange={setShown}
          options={[{ value: "", label: "No buckets" }, ...rows.map((r) => ({ value: r.kind, label: MEASURE_LABEL[r.kind].split(",")[0]! }))]}
        />
      }
    >
      <Table
        head={["Timing", "Runs", "Average", "p50", "p90", "Sizes"]}
        rows={rows.map((r) => [MEASURE_LABEL[r.kind], whole(r.runs), msText(r.avgMs), msText(r.p50Ms), msText(r.p90Ms), <span key="s" className="text-[color:var(--color-muted)]">{sizes(r)}</span>])}
        empty="No timings yet. They arrive from Coere versions that send them."
        nowrap
      />
      {picked ? (
        <div className="mt-3">
          <Framed>
            <div className="py-2">
              <p className="mb-3 text-[12px] text-[color:var(--color-muted)]">{MEASURE_LABEL[picked.kind]}, by how long it took</p>
              <Buckets row={picked} />
            </div>
          </Framed>
        </div>
      ) : null}
      <Note>
        Times are wall clock in the browser. Extract all and a memory build are timed per chat. A first build is counted with the others, since its own time cannot be told apart from the rest of its hour. A
        context import sends a share of its source tokens; the rest is what it saved.
      </Note>
    </Section>
  );
}

const AI_SORTS = [
  { value: "chats", label: "Chats saved" },
  { value: "sent", label: "Memory sent" },
  { value: "saved", label: "Tokens saved" },
];

/** Chats saved, memory sent, tokens saved and the p50 timings for each AI site, sorted by the switch. */
export function ByAiSite({ rows, rangeWords }: { rows: AiBreakdownRow[]; rangeWords: string }) {
  const [sort, setSort] = useState("chats");
  const sorted = useMemo(() => {
    const key = (r: AiBreakdownRow) => (sort === "sent" ? r.memorySent : sort === "saved" ? r.tokensSaved : r.chatsSaved);
    return [...rows].sort((a, b) => key(b) - key(a) || a.name.localeCompare(b.name));
  }, [rows, sort]);
  return (
    <Section
      title="By AI site"
      control={
        rows.length ? (
          <div role="group" aria-label="Sort the AI sites by">
            <Segmented value={sort} onChange={setSort} options={AI_SORTS} />
          </div>
        ) : undefined
      }
    >
      <Table
        head={["AI site", "Chats saved", "Memory sent", "Tokens saved", "Chat save p50", "Extract all p50"]}
        rows={sorted.map((r) => [r.name, whole(r.chatsSaved), whole(r.memorySent), compact(r.tokensSaved), msText(r.chatSaveP50Ms), msText(r.extractPerChatP50Ms)])}
        empty="No chats saved or memory sent in this range."
        nowrap
      />
      {rows.length ? <Note>Over the {rangeWords}. Memory sent counts context imports and transfers into a chat on that site. Extract all p50 is per chat.</Note> : null}
    </Section>
  );
}
