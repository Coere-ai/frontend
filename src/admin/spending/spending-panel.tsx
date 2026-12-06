"use client";

import { useCallback, useMemo } from "react";

import { batchShare, COST_RANGES, KIND_ALL_DAYS, modelName, shareText, type CostRange } from "@/lib/admin/cost";
import { rangeTitle, spentWords, yesterdayLine } from "@/lib/admin/cost-range";
import type { CostPayload } from "@/lib/admin/types";
import { bytes, dollars, whole } from "@/lib/dashboard/format";
import { EmptyCard, Kpi, Section, Segmented } from "@/stats/panel/ui";

import { AdminPanel } from "../admin-panel";
import { CostIcon } from "../cost-icons";
import { SERIES_COLORS } from "../day-chart";
import { lastMonthName } from "../period";
import { useAdminData } from "../use-admin-data";

import { AccountTable, ModelTable } from "./cost-tables";
import { RankedBars, type RankedRow } from "./ranked-bars";
import { SpendChart } from "./spend-chart";
import { useRememberedRange } from "../metrics/range-memory";

const OTHER = "var(--color-series-other)";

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
  const order = data.chart.models.length ? data.chart.models : (data.chart.hours?.models ?? []);
  return new Map(order.map((l, i) => [l.model, l.model === "other" ? OTHER : (SERIES_COLORS[i] ?? OTHER)]));
}

function Cards({ data }: { data: CostPayload }) {
  const spent = spentWords(data.range, data.spent);
  const batch = data.byKind ? batchShare(data.byKind) : null;
  // The split by kind holds all time to its last days; the tile says so in two words.
  const batchLabel = data.range === "all" ? `Batch share, ${KIND_ALL_DAYS} days` : "Batch share";
  // Today is its own tile only beside another range; for Today, Spent is today.
  const showToday = data.range !== "today";
  return (
    <section aria-label="Totals" className={`grid grid-cols-1 gap-3 min-[420px]:grid-cols-2 ${showToday ? "xl:grid-cols-5" : "xl:grid-cols-4"}`}>
      <Kpi className="xl:col-span-2" label="Spent" icon={<CostIcon vendor="claude" size={13} />} value={dollars(data.spent.micros)} change={spent.change} against={spent.against} line={spent.line} />
      {showToday ? <Kpi label="Today" icon={<CostIcon vendor="claude" size={13} />} value={dollars(data.todayMicros)} line={yesterdayLine(data.yesterdayMicros)} /> : null}
      {batch ? (
        <Kpi label={batchLabel} value={shareText(batch.costShare)} line={batch.requests ? `${dollars(batch.costMicros)}, ${whole(batch.requests)} results` : undefined} />
      ) : data.kindState === "failed" ? (
        <Kpi label="Batch share" value="Not read" />
      ) : (
        <Kpi label="Batch share" value="After the migration" line="Migration 20261203300000" />
      )}
      <Kpi label="Storage a month" icon={<CostIcon vendor="storage" size={13} />} value={dollars(data.storageMonthMicros)} line={`${bytes(data.storageBytes)} held`} />
    </section>
  );
}

/**
 * Spending (docs/accounts.md 9): what Coere pays, over the one range the
 * picker sets. The title names the range; Spent covers it, against the
 * period before where that means something (cost-range.ts); today stands
 * beside it for any other range; the batch share and storage follow. The
 * chart covers the same days, by hour, day, week or month, each model's or
 * the whole spend; then the range split by model and by kind of call as
 * ranked lists, the full model table and the top spending accounts. Every
 * figure comes from the cost readers.
 */
export function SpendingPanel() {
  const [range, setRange] = useRememberedRange<CostRange>("spending", "month");
  const { data, error, reload } = useAdminData<CostPayload>(`/api/admin/cost?range=${range}`);
  const shown = data?.range ?? range;
  const label = (COST_RANGES.find((r) => r.value === shown)?.label ?? "").toLowerCase();

  const lists = useMemo(() => {
    if (!data) return null;
    const colors = colorsByModel(data);
    return {
      colors,
      modelRows: data.byModel.map(
        (m): RankedRow => ({
          id: m.model || "reservations",
          label: modelName(m.model),
          value: m.costMicros,
          color: colors.get(m.model) ?? OTHER,
          note: `${whole(m.requests)} calls`,
          icon: m.model && m.model !== "other" ? <CostIcon vendor="claude" size={14} /> : undefined,
        }),
      ),
      kindRows: (data.byKind ?? []).map(
        (k): RankedRow => ({ id: k.kind, label: k.label, value: k.costMicros, color: k.kind === "batch_result" ? "var(--color-chart)" : "var(--color-muted-soft)", note: `${whole(k.requests)} calls` }),
      ),
    };
  }, [data]);
  const colorOf = useCallback((model: string) => lists?.colors.get(model) ?? OTHER, [lists]);

  return (
    <AdminPanel
      title="Spending"
      heading={rangeTitle(shown)}
      ready={!!data}
      error={error}
      reload={reload}
      control={<Segmented value={range} onChange={(v) => setRange(v as CostRange)} options={COST_RANGES.map((r) => ({ ...r }))} />}
    >
      {data && lists ? (
        <>
          <Cards data={data} />
          <SpendChart range={data.range} chart={data.chart} colors={colorOf} />
          {data.range === "month" ? (
            <p className="-mt-4 text-[13px] text-[color:var(--color-muted)] tabular-nums">
              {lastMonthName()} in full {dollars(data.lastMonthMicros)}
            </p>
          ) : null}
          <div className="grid grid-cols-1 gap-8 lg:grid-cols-2">
            <Section title={`Cost per model, ${label}`}>
              <RankedBars rows={lists.modelRows} format={dollars} empty="No AI use in this range." />
            </Section>
            <Section title={`Cost per kind of call, ${kindWindow(data, label)}`}>
              {data.byKind ? (
                <RankedBars rows={lists.kindRows} format={dollars} empty="No AI use in this range." />
              ) : (
                <EmptyCard>{kindMissing(data)}</EmptyCard>
              )}
            </Section>
          </div>
          <ModelTable title={`By model in full, ${label}`} models={data.byModel} total={data.total} />
          <AccountTable title={`Top spending accounts, ${label}`} accounts={data.accounts} />
        </>
      ) : null}
    </AdminPanel>
  );
}
