"use client";

import { useMemo, useState } from "react";

import { changeParts, RANGE_LABEL, type ActivityTotals, type RangeKey } from "@/lib/admin/activity";
import type { FlowKey } from "@/lib/admin/totals";
import type { ActivityPayload, StatisticsPayload } from "@/lib/admin/types";
import { bytes, compact, dollars } from "@/lib/dashboard/format";
import { Kpi, Section, Table } from "@/stats/panel/ui";

import { RangeControl, useViewerZone, ZoneControl, type ZoneChoice } from "../activity/activity-controls";
import { AiBreakdown } from "../activity/ai-breakdown";
import { avg, PeakGrid, type PeakMetric } from "../activity/peak-grid";
import { TrendChart, type TrendMetric } from "../activity/trend-chart";
import { YearGraph, type DayMetric } from "../activity/year-graph";
import { AdminPanel } from "../admin-panel";
import { definitionOf as def } from "../metrics/definitions";
import { DayChart } from "../day-chart";
import { KpiButton } from "../kpi-button";
import { useAdminData } from "../use-admin-data";

const plural = (n: number, one: string, many: string) => `${compact(n)} ${Math.round(n) === 1 ? one : many}`;

export const YEAR_METRICS: DayMetric[] = [
  { key: "chats", label: "Chats saved", unit: (n) => plural(n, "chat saved", "chats saved"), value: (d) => d.chatsSaved },
  { key: "tokens", label: "Tokens moved", unit: (n) => plural(n, "token sent into chats", "tokens sent into chats"), value: (d) => d.tokensSent },
  { key: "active", label: "Active accounts", unit: (n) => plural(n, "active account", "active accounts"), value: (d) => d.activeAccounts },
];

const PEAK_METRICS: PeakMetric[] = [
  { key: "moves", label: "Saves and sends", unit: (n) => `${avg(n)} saves and sends`, value: (c) => c.chatsSaved + c.memorySent },
  { key: "active", label: "Active accounts", unit: (n) => `${avg(n)} active accounts`, value: (c) => c.activeAccounts },
  { key: "ai", label: "AI calls", unit: (n) => `${avg(n)} AI calls`, value: (c) => c.aiRequests },
];

const TREND_METRICS: TrendMetric[] = [
  { key: "chats", label: "Chats saved", value: (d) => d.chatsSaved },
  { key: "sent", label: "Memory sent", value: (d) => d.memorySent },
  { key: "tokens", label: "Tokens moved", value: (d) => d.tokensSent },
  { key: "active", label: "Active accounts", value: (d) => d.activeAccounts },
  { key: "signups", label: "Confirmed sign ups", value: (d) => d.signUps },
  { key: "ai", label: "AI calls", value: (d) => d.aiRequests },
  { key: "spend", label: "AI spend", value: (d) => d.aiCostMicros, format: dollars },
];

/** A headline number with its change on the range before, the change tinted by direction. */
function ChangeTile({ label, now, before, range, money, id }: { label: string; now: number; before: number; range: string; money?: boolean; id: string }) {
  const c = changeParts(now, before, range);
  return <Kpi label={label} def={def(id)} value={money ? dollars(now) : compact(now)} change={c.change} against={c.against} tone={money ? "flat" : c.tone} />;
}

const RANGED: Array<{ key: keyof ActivityTotals; label: string; money?: boolean; id: string }> = [
  { key: "signUps", label: "Confirmed sign ups", id: "statistics.sign-ups" },
  { key: "chatsSaved", label: "Chats saved", id: "statistics.chats-saved" },
  { key: "memorySent", label: "Memory sent", id: "statistics.memory-sent" },
  { key: "tokensSent", label: "Tokens moved", id: "statistics.tokens-moved" },
  { key: "aiTokens", label: "AI tokens", id: "statistics.ai-tokens" },
  { key: "aiCostMicros", label: "AI spend", money: true, id: "statistics.ai-spend" },
];

function ActivityTiles({ a }: { a: ActivityPayload }) {
  const range = RANGE_LABEL[a.range.key];
  const t = a.totals;
  return (
    <section id="totals" aria-label="Totals" className="scroll-mt-20">
      <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2 md:grid-cols-3 xl:grid-cols-5">
        <Kpi label="Accounts" def={def("statistics.accounts")} value={compact(t.accounts)} line={`${compact(t.sharing)} sharing`} />
        <Kpi label="Active today" def={def("statistics.active-today")} value={compact(t.activeToday)} />
        <Kpi label="Active in 7 days" def={def("statistics.active-7d")} value={compact(t.active7d)} />
        <Kpi label="Active in 30 days" def={def("statistics.active-30d")} value={compact(t.active30d)} />
        {RANGED.map((r) => (
          <ChangeTile key={r.key} id={r.id} label={r.label} now={t[r.key]} before={a.before[r.key]} range={range} money={r.money} />
        ))}
      </div>
    </section>
  );
}

/** The tiles and daily line from before the activity migration, as the page drew them. */
const FLOWS: Array<{ key: FlowKey; label: string; total: (t: StatisticsPayload["totals"]) => number; money?: boolean }> = [
  { key: "newUsers", label: "Accounts", total: (t) => t.accounts },
  { key: "newOrgs", label: "Organizations", total: (t) => t.organizations },
  { key: "costMicros", label: "AI cost", total: (t) => t.costMicros, money: true },
  { key: "tokensUsed", label: "Tokens used", total: (t) => t.tokensUsed },
  { key: "tokensSaved", label: "Tokens saved", total: (t) => t.tokensSaved },
  { key: "contextImports", label: "Context imports", total: (t) => t.contextImports },
  { key: "transfers", label: "Transfers", total: (t) => t.transfers },
];

function OldTotals({ s }: { s: StatisticsPayload }) {
  const [pick, setPick] = useState<FlowKey>("tokensSaved");
  const flow = FLOWS.find((f) => f.key === pick) ?? FLOWS[0]!;
  const lines = useMemo(
    () => [{ id: flow.key, label: flow.label, points: s.daily.map((d) => ({ date: d.date, count: d[flow.key] })), format: flow.money ? dollars : undefined }],
    [s, flow],
  );
  return (
    <>
      <p className="text-[12.5px] font-medium text-[color:var(--color-ink)]">
        Run migration 20261126100000_activity for the activity figures.
      </p>
      <section className="grid grid-cols-2 gap-3 md:grid-cols-4 lg:grid-cols-5">
        {FLOWS.map((f) => (
          <KpiButton key={f.key} label={f.label} value={f.money ? dollars(f.total(s.totals)) : compact(f.total(s.totals))} on={f.key === pick} onPick={() => setPick(f.key)} />
        ))}
      </section>
      <div className="overflow-x-auto">
        <DayChart title={`${flow.label} by day`} lines={lines} />
      </div>
    </>
  );
}

function Downloads({ range, tz }: { range: RangeKey; tz: string }) {
  const q = `range=${range}&tz=${encodeURIComponent(tz)}`;
  const link = "rounded-lg border px-3 py-1.5 text-[13px] transition-colors hover:bg-[color:var(--color-raised)]";
  const style = { borderColor: "var(--color-border)", background: "var(--color-canvas-soft)", color: "var(--color-ink)" };
  return (
    <Section title="Download CSV" id="downloads" def={def("statistics.downloads")}>
      <div className="flex flex-wrap gap-2">
        <a className={link} style={style} href={`/api/admin/activity/csv?table=days&${q}`} download>
          Days
        </a>
        <a className={link} style={style} href={`/api/admin/activity/csv?table=breakdown&${q}`} download>
          By AI and direction
        </a>
        <a className={link} style={style} href={`/api/admin/activity/csv?table=peak&${q}`} download>
          Peak times
        </a>
      </div>
    </Section>
  );
}

/**
 * Statistics (docs/accounts.md 9 and 15): one range and one time zone for
 * the whole page, the tiles with their change on the range before, the year
 * graph, peak times, what moved where, the trends, the downloads, then what
 * the product holds now and the top lists. Every number is added up in the
 * database.
 */
export function StatisticsPanel() {
  const viewer = useViewerZone();
  const [range, setRange] = useState<RangeKey>("30d");
  const [zoneChoice, setZoneChoice] = useState<ZoneChoice>("local");
  const tz = zoneChoice === "local" ? viewer : "UTC";
  const stats = useAdminData<StatisticsPayload>("/api/admin/statistics");
  const act = useAdminData<ActivityPayload>(`/api/admin/activity?range=${range}&tz=${encodeURIComponent(tz)}`);
  const a = act.data;
  const s = stats.data;
  const reload = () => {
    stats.reload();
    act.reload();
  };

  return (
    <AdminPanel
      title="Statistics"
      period
      ready={!!a && !!s}
      error={act.error ?? stats.error}
      reload={reload}
      control={
        <>
          <RangeControl value={range} onChange={setRange} />
          <ZoneControl value={zoneChoice} onChange={setZoneChoice} />
        </>
      }
    >
      {a && s ? (
        <>
          {a.ready ? (
            <>
              <ActivityTiles a={a} />
              <div id="year" className="scroll-mt-20">
                <YearGraph title="The last year" days={a.year} today={a.range.to} metrics={YEAR_METRICS} />
              </div>
              <div id="peak" className="scroll-mt-20">
                <PeakGrid title="Peak times" cells={a.peak} metrics={PEAK_METRICS} zone={a.tz} average />
              </div>
              <AiBreakdown title="What moved where" rows={a.breakdown} rangeLabel={RANGE_LABEL[a.range.key]} />
              <TrendChart title="Trends by day" year={a.year} from={a.range.from} metrics={TREND_METRICS} />
              <Downloads range={a.range.key} tz={a.tz} />
            </>
          ) : (
            <OldTotals s={s} />
          )}
          <Holdings s={s} />
        </>
      ) : null}
    </AdminPanel>
  );
}

/** What the product holds now and its lifetime flows, then the top lists. */
function Holdings({ s }: { s: StatisticsPayload }) {
  const t = s.totals;
  const level = (n: number | null) => (n === null ? "After the migration" : compact(n));
  return (
    <>
      <Section title="What the product holds" id="holdings">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4 lg:grid-cols-5">
          <Kpi label="Organizations" value={compact(t.organizations)} />
          <Kpi label="Memories" def={def("statistics.memories")} value={level(t.memories)} />
          <Kpi label="Chats in memory" def={def("statistics.chats-in-memory")} value={level(t.chats)} />
          <Kpi label="Storage" def={def("statistics.storage")} value={bytes(t.storageBytes)} />
          <Kpi label="Tokens saved" def={def("statistics.tokens-saved")} value={compact(t.tokensSaved)} />
          <Kpi label="Context imports" def={def("statistics.context-imports")} value={compact(t.contextImports)} />
          <Kpi label="Transfers" def={def("statistics.transfers")} value={compact(t.transfers)} />
          <Kpi label="Extractions" def={def("statistics.extractions")} value={compact(t.extractions)} />
          <Kpi label="Cori chats" value={compact(t.coriChats)} />
          <Kpi label="Actions" value={compact(t.actionRuns)} />
        </div>
      </Section>
      <div className="grid gap-8 lg:grid-cols-2">
        <Section title="Top accounts by tokens saved">
          <Table head={["Account", "Tokens saved"]} rows={s.topAccounts.map((r) => [r.name, compact(r.tokensSaved)])} empty="No account has saved tokens yet." />
        </Section>
        <Section title="Top organizations by tokens saved">
          <Table head={["Organization", "Tokens saved"]} rows={s.topOrgs.map((r) => [r.name, compact(r.tokensSaved)])} empty="No organization has saved tokens yet." />
        </Section>
      </div>
    </>
  );
}

