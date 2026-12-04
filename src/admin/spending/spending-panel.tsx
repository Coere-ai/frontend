"use client";

import { useMemo, useState } from "react";

import { batchShare, COST_RANGES, KIND_ALL_DAYS, modelName, percentChange, shareText, type CostRange } from "@/lib/admin/cost";
import type { CostPayload } from "@/lib/admin/types";
import { bytes, dollars, whole } from "@/lib/dashboard/format";
import { Kpi, Section, Segmented } from "@/stats/panel/ui";

import { AdminPanel } from "../admin-panel";
import { DayChart, SERIES_COLORS } from "../day-chart";
import { lastMonthName } from "../period";
import { useAdminData } from "../use-admin-data";

import { AccountTable, ModelTable } from "./cost-tables";
import { RankedBars, type RankedRow } from "./ranked-bars";
import { useRememberedRange } from "../metrics/range-memory";

const OTHER = "var(--color-series-other)";

/** The main chart's two views: the day's whole spend, or each model's. */
const VIEWS = [
  { value: "models", label: "By model" },
  { value: "total", label: "All models" },
];

/** The words for the window the split by kind covers: the range's, or the last days for all time. */
function kindWindow(data: CostPayload, rangeLabel: string): string {
  return data.range === "all" ? `last ${KIND_ALL_DAYS} days` : rangeLabel;
}

/** Why the split by kind is missing, in the page's words. */
function kindMissing(data: CostPayload): string {
  return data.kindState === "failed"
    ? "The split by kind of call could not be read this time. The rest of this page is up to date."
    : "The split by kind of call needs migration 20261203300000_admin_readers. Until it runs, the rest of this page is as before.";
}

/** Each model's colour, from its place in the main chart, so a model reads the same colour in the chart and the list. */
function colorsByModel(data: CostPayload): Map<string, string> {
  return new Map(data.modelDays.map((l, i) => [l.model, l.model === "other" ? OTHER : (SERIES_COLORS[i] ?? OTHER)]));
}

function Cards({ data }: { data: CostPayload }) {
  const last = lastMonthName();
  const month = percentChange(data.monthMicros, data.lastSameDaysMicros);
  const today = percentChange(data.todayMicros, data.yesterdayMicros);
  const batch = data.byKind ? batchShare(data.byKind) : null;
  const range = kindWindow(data, (COST_RANGES.find((r) => r.value === data.range)?.label ?? "").toLowerCase());
  return (
    <section aria-label="Totals" className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2 xl:grid-cols-5">
      <Kpi
        className="xl:col-span-2"
        label="Spent this month"
        value={dollars(data.monthMicros)}
        change={month.change}
        against={month.change ? `vs the same days of ${last}` : `None in the same days of ${last}`}
      />
      <Kpi label="Today" value={dollars(data.todayMicros)} change={today.change} against={today.change ? "vs yesterday" : "None yesterday"} />
      {batch ? (
        <Kpi
          label={`Batch share, ${range}`}
          value={shareText(batch.costShare)}
          line={batch.requests ? `${dollars(batch.costMicros)} over ${whole(batch.requests)} batch results, ${shareText(batch.requestShare)} of calls` : "No batch results in this range"}
        />
      ) : data.kindState === "failed" ? (
        <Kpi label="Batch share" value="Not read" line="Could not be read this time" />
      ) : (
        <Kpi label="Batch share" value="After the migration" line="Needs migration 20261203300000_admin_readers" />
      )}
      <Kpi label="Storage a month" value={dollars(data.storageMonthMicros)} line={`${bytes(data.storageBytes)} held now`} />
    </section>
  );
}

/**
 * Spending (docs/accounts.md 9): what Coere pays. The month so far against
 * the same days of last month, today against yesterday, the batch share and
 * storage; then cost by day as the one main chart, each model's or the
 * day's whole spend across every model (daily_totals); then the
 * range split by model and by kind of call as ranked lists, the full model
 * table and the top spending accounts. The range switch reloads the splits
 * from the database's own sums. Every figure comes from the cost readers.
 */
export function SpendingPanel() {
  const [range, setRange] = useRememberedRange<CostRange>("spending", "month");
  const [view, setView] = useState("models");
  const { data, error, reload } = useAdminData<CostPayload>(`/api/admin/cost?range=${range}`);
  const label = (COST_RANGES.find((r) => r.value === (data?.range ?? range))?.label ?? "").toLowerCase();

  const chart = useMemo(() => {
    if (!data) return null;
    const colors = colorsByModel(data);
    return {
      lines: data.modelDays.map((l) => ({ id: l.model || "reservations", label: l.label, points: l.points, format: dollars })),
      colors: data.modelDays.map((l) => colors.get(l.model) ?? OTHER),
      total: [{ id: "total", label: "All models", points: data.daily, format: dollars }],
      anySpend: data.daily.some((d) => d.count > 0) || data.modelDays.length > 0,
      modelRows: data.byModel.map(
        (m): RankedRow => ({ id: m.model || "reservations", label: modelName(m.model), value: m.costMicros, color: colors.get(m.model) ?? OTHER, note: `${whole(m.requests)} calls` }),
      ),
      kindRows: (data.byKind ?? []).map(
        (k): RankedRow => ({ id: k.kind, label: k.label, value: k.costMicros, color: k.kind === "batch_result" ? "var(--color-chart)" : "var(--color-muted-soft)", note: `${whole(k.requests)} calls` }),
      ),
    };
  }, [data]);

  return (
    <AdminPanel
      title="Spending"
      period
      ready={!!data}
      error={error}
      reload={reload}
      control={<Segmented value={range} onChange={(v) => setRange(v as CostRange)} options={COST_RANGES.map((r) => ({ ...r }))} />}
    >
      {data && chart ? (
        <>
          <Cards data={data} />
          {view === "total" && chart.anySpend ? (
            <DayChart title="Cost per day" lines={chart.total} colors={["var(--color-series-1)"]} height={320} extra={<Segmented value={view} onChange={setView} options={VIEWS} />} />
          ) : view === "models" && chart.lines.length ? (
            <DayChart title="Cost per day" lines={chart.lines} colors={chart.colors} height={320} extra={<Segmented value={view} onChange={setView} options={VIEWS} />} />
          ) : (
            <Section title="Cost per day" control={<Segmented value={view} onChange={setView} options={VIEWS} />}>
              <p className="rounded-2xl border p-5 text-[13px] text-[color:var(--color-muted)]" style={{ borderColor: "var(--color-border)", background: "var(--color-surface)" }}>
                No AI use in the last year.
              </p>
            </Section>
          )}
          <p className="-mt-4 font-mono text-[12px] text-[color:var(--color-muted-soft)]">
            {lastMonthName()} in full {dollars(data.lastMonthMicros)}
          </p>
          <div className="grid grid-cols-1 gap-8 lg:grid-cols-2">
            <Section title={`Cost per model, ${label}`}>
              <RankedBars rows={chart.modelRows} format={dollars} empty="No AI use in this range." />
            </Section>
            <Section title={`Cost per kind of call, ${kindWindow(data, label)}`}>
              {data.byKind ? (
                <RankedBars rows={chart.kindRows} format={dollars} empty="No AI use in this range." />
              ) : (
                <p className="rounded-2xl border p-5 text-[13px] text-[color:var(--color-muted)]" style={{ borderColor: "var(--color-border)", background: "var(--color-surface)" }}>
                  {kindMissing(data)}
                </p>
              )}
            </Section>
          </div>
          <ModelTable title={`By model in full, ${label}`} models={data.byModel} total={data.total} />
          <AccountTable title={`Top spending accounts, ${label}`} accounts={data.accounts} />
          <p className="text-[12px] text-[color:var(--color-muted)]">
            Days are UTC. The month so far is compared with the same days of {lastMonthName()}. All models is the whole spend of each day, kept for deleted accounts too. A batch result is a call answered through the Message Batches API, priced at the batch rate. For all time, the split by kind covers the last {KIND_ALL_DAYS} days. Storage is priced at $0.021 per GB a month, on what the buckets hold now.
          </p>
        </>
      ) : null}
    </AdminPanel>
  );
}
