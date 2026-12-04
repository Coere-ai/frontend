"use client";

import { useMemo, useState } from "react";

import { COHORT_WEEKS, DEFAULT_GROWTH_RANGE, type GrowthRange } from "@/lib/admin/growth-range";
import { daysText, pct, quietWeek, ratioText, signedCount, trimLeading, waitText, weeklyTotals } from "@/lib/admin/growth-view";
import type { DayRetention, InstallKept, RetentionWeek } from "@/lib/admin/retention-rows";
import type { RetentionPayload } from "@/lib/admin/retention";
import { compact, day, whole } from "@/lib/dashboard/format";
import { MultiLineChart } from "@/stats/charts/multi-line-chart";
import { EmptyCard, Kpi, Section, Segmented } from "@/stats/panel/ui";

import { AdminPanel } from "../admin-panel";
import { definitionOf as def } from "../metrics/definitions";
import { SERIES_COLORS } from "../day-chart";
import { bucketAxis, ChartCard, CsvLink, GrowthRangeControl, MigrationNote, type TableView } from "../growth/chart-card";
import { StackedBars } from "../growth/stacked-bars";
import { RankedBars } from "../spending/ranked-bars";
import { useAdminData } from "../use-admin-data";
import { CohortGrid } from "./cohort-grid";

const TILES = "grid grid-cols-1 gap-3 min-[420px]:grid-cols-2 md:grid-cols-3 xl:grid-cols-4";

function DayTile({ n, r }: { n: number; r: DayRetention }) {
  return <Kpi label={`D${n}`} def={`${def(`retention.d${n}`)} ${def("retention.active")}`} value={pct(r.rate, "Not yet")} line={r.eligible ? `${whole(r.kept)} of ${whole(r.eligible)} accounts` : undefined} />;
}

function InstallTile({ n, k }: { n: number; k: InstallKept }) {
  return (
    <Kpi
      label={`Installs kept ${n} ${n === 1 ? "day" : "days"}`}
      def={def("retention.installs-kept")}
      value={pct(k.rate, "Not yet")}
      line={k.eligible ? `${whole(k.kept)} of ${whole(k.eligible)} installs` : undefined}
    />
  );
}

/** The figures at the top: D1, D7 and D30, installs kept, removals, time to first memory, backup and lifetime. */
function Headline({ d }: { d: RetentionPayload }) {
  const s = d.summary;
  return (
    <section id="figures" aria-label="Retention figures" className={`${TILES} scroll-mt-20`}>
      <DayTile n={1} r={s.d1} />
      <DayTile n={7} r={s.d7} />
      <DayTile n={30} r={s.d30} />
      <Kpi
        label="Installs that made an account"
        def={def("retention.install-account")}
        value={pct(s.installs.withAccountRate, "Not yet")}
        line={s.installs.made ? `${whole(s.installs.withAccount)} of ${whole(s.installs.made)} installs` : undefined}
      />
      <InstallTile n={1} k={s.installs.kept1} />
      <InstallTile n={7} k={s.installs.kept7} />
      <InstallTile n={30} k={s.installs.kept30} />
      <Kpi
        label="Median time to first memory"
        def={def("retention.first-memory")}
        value={waitText(s.firstMemory.medianHours)}
        line={s.firstMemory.accounts ? `${pct(s.firstMemory.share, "none")} built one` : undefined}
      />
      <Kpi label="Memory backup on" def={def("retention.backup-on")} value={pct(s.backup.syncShare, "Not yet")} line={`${whole(s.backup.syncOn)} of ${whole(s.backup.live)} accounts`} />
      <Kpi label="With a backup file" def={def("retention.backup-file")} value={pct(s.backup.fileShare, "Not yet")} line={`${whole(s.backup.withFile)} accounts`} />
      <Kpi label="Average account lifetime" def={def("retention.lifetime")} value={daysText(s.lifetime.meanDays)} line={s.lifetime.goneInactive ? `${whole(s.lifetime.goneInactive)} gone inactive` : undefined} />
      <Kpi label="Average age of live accounts" def={def("retention.age")} value={daysText(s.lifetime.meanAgeDays)} line={`${whole(s.lifetime.live)} live accounts`} />
    </section>
  );
}

const weekAxis = (weeks: RetentionWeek[]) =>
  bucketAxis(
    weeks.map((w) => w.week),
    "week",
  );

/** Joins up, the three kinds of leave down, and the two net changes as lines. */
function JoinsAndLeaves({ weeks, csv }: { weeks: RetentionWeek[]; csv: string }) {
  const { labels, ticks } = weekAxis(weeks);
  const t = weeklyTotals(weeks);
  const any = t.joins + t.deleted + t.uninstalled + t.wentInactive + t.resurrected > 0;
  const table: TableView = {
    head: ["Week", "Joined", "Deleted", "Removed Coere", "Went inactive", "Resurrected", "Net accounts", "Net active"],
    rows: weeks.map((w, i) => [labels[i], whole(w.joins), whole(w.deleted), whole(w.uninstalled), whole(w.wentInactive), whole(w.resurrected), signedCount(w.netAccounts), signedCount(w.netActive)]),
  };
  return (
    <ChartCard
      title="Joins and leaves by week"
      id="joins"
      def={`${def("retention.deleted")} ${def("retention.removed")} ${def("retention.went-inactive")}`}
      table={table}
      csv={csv}
      empty={weeks.length && any ? null : "Not yet."}
      summary={`${whole(t.joins)} joined, ${whole(t.deleted)} deleted, ${whole(t.uninstalled)} removed Coere, ${whole(t.wentInactive)} went inactive. Net accounts ${signedCount(t.netAccounts)}, net active ${signedCount(t.netActive)}.`}
    >
      <StackedBars
        labels={labels}
        ticks={ticks}
        height={300}
        up={[{ id: "joins", label: "Joined", color: SERIES_COLORS[0]!, values: weeks.map((w) => w.joins) }]}
        down={[
          { id: "deleted", label: "Deleted", color: SERIES_COLORS[1]!, values: weeks.map((w) => w.deleted) },
          { id: "uninstalled", label: "Removed Coere", color: SERIES_COLORS[2]!, values: weeks.map((w) => w.uninstalled) },
          { id: "inactive", label: "Went inactive", color: SERIES_COLORS[3]!, values: weeks.map((w) => w.wentInactive) },
        ]}
        lines={[
          { id: "net-accounts", label: "Net accounts", color: "var(--color-ink)", values: weeks.map((w) => w.netAccounts) },
          { id: "net-active", label: "Net active", color: SERIES_COLORS[4]!, values: weeks.map((w) => w.netActive) },
        ]}
      />
    </ChartCard>
  );
}

/** A weekly line chart with its table, for the smaller retention charts. */
function WeekLines({
  title,
  weeks,
  lines,
  summary,
  empty,
  csv,
  id,
  def: definition,
}: {
  title: string;
  id?: string;
  def?: string;
  weeks: RetentionWeek[];
  lines: { id: string; label: string; value: (w: RetentionWeek) => number; text: (n: number) => string }[];
  summary?: React.ReactNode;
  empty: string;
  csv?: string;
}) {
  const { labels, ticks } = weekAxis(weeks);
  const series = lines.map((l, i) => ({ id: l.id, label: l.label, color: SERIES_COLORS[i]!, values: weeks.map(l.value) }));
  const any = series.some((s) => s.values.some((v) => v !== 0));
  return (
    <ChartCard
      title={title}
      id={id}
      def={definition}
      csv={csv}
      empty={weeks.length && any ? null : empty}
      summary={summary}
      table={{ head: ["Week", ...lines.map((l) => l.label)], rows: weeks.map((w, i) => [labels[i], ...lines.map((l) => l.text(l.value(w)))]) }}
    >
      <MultiLineChart labels={labels} ticks={ticks} series={series} switchable={false} height={220} legend curve="linear" />
    </ChartCard>
  );
}

/** Removals: the weekly rate, the reasons people gave, and the newest notes. */
function Uninstalls({ d }: { d: RetentionPayload }) {
  const [allNotes, setAllNotes] = useState(false);
  const u = d.summary.uninstalls;
  const reasons = d.reasons.map((r) => ({ id: r.reason, label: r.label, value: r.uninstalls, color: r.reason === "none" ? "var(--color-series-other)" : "var(--color-chart)", note: r.withNote ? `${whole(r.withNote)} with a note` : undefined }));
  return (
    <Section title="Uninstalls" id="uninstalls">
      {u.count === 0 && !d.notes.length ? (
        <EmptyCard>None in this range.</EmptyCard>
      ) : (
        <div className="space-y-8">
          <div className={TILES}>
            <Kpi label="Uninstall rate" def={def("retention.uninstall-rate")} value={pct(u.rate, "None yet")} line={`${whole(u.count)} of ${whole(u.aliveAtStart)} installs`} />
            <Kpi label="Gave a reason" def={def("retention.reasons")} value={pct(u.count ? u.withReason / u.count : null, "None yet")} line={`${whole(u.withReason)} of ${whole(u.count)} removals`} />
          </div>
          <WeekLines
            title="Uninstall rate by week, percent"
            weeks={d.weekly}
            lines={[{ id: "rate", label: "Uninstall rate", value: (w) => Math.round((w.uninstallRate ?? 0) * 1000) / 10, text: (n) => `${n}%` }]}
            empty="None in this range."
            summary={`${whole(u.count)} removals, ${whole(u.withReason)} with a reason.`}
          />
          <div className="grid grid-cols-1 gap-8 lg:grid-cols-2">
            <Section title="Why people removed Coere">
              <RankedBars rows={reasons} format={whole} empty="None in this range." />
            </Section>
            <Section title="Newest notes" def={def("retention.notes")}>
              {d.notes.length ? (
                <ul className="space-y-3 rounded-2xl border p-5" style={{ borderColor: "var(--color-border)", background: "var(--color-surface)" }}>
                  {d.notes.slice(0, allNotes ? 20 : 6).map((n, i) => (
                    <li key={i} className="text-[13px] text-[color:var(--color-ink)]">
                      <p className="whitespace-pre-line break-words">{n.note}</p>
                      <p className="mt-1 text-[12px] text-[color:var(--color-muted)]">
                        {n.label}
                        {n.at ? `, ${day(n.at)}` : ""}
                      </p>
                    </li>
                  ))}
                  {d.notes.length > 6 ? (
                    <li>
                      <button
                        type="button"
                        onClick={() => setAllNotes((v) => !v)}
                        className="text-[12px] text-[color:var(--color-ink)] underline decoration-[color:var(--color-muted-soft)] underline-offset-[3px] hover:decoration-[color:var(--color-ink)]"
                      >
                        {allNotes ? "Show fewer" : `Show all ${d.notes.length}`}
                      </button>
                    </li>
                  ) : null}
                </ul>
              ) : (
                <EmptyCard>No notes yet.</EmptyCard>
              )}
            </Section>
          </div>
        </div>
      )}
    </Section>
  );
}

/**
 * /admin/retention (docs/accounts.md 17): one range for the page, then
 * the retention figures, the weekly cohorts, joins against leaves, churn
 * and resurrection, usage per retained user and the uninstalls. Every
 * figure is added up in the database.
 */
export function RetentionPanel() {
  const [range, setRange] = useState<GrowthRange>(DEFAULT_GROWTH_RANGE);
  const [weeks, setWeeks] = useState(12);
  const { data, error, reload } = useAdminData<RetentionPayload>(`/api/admin/retention?range=${range}&weeks=${weeks}`);
  // The weekly charts open on the first week with anything in it, and the grid on the first cohort with anyone in it.
  const d = useMemo(
    () => (data ? { ...data, weekly: trimLeading(data.weekly, quietWeek), cohorts: trimLeading(data.cohorts, (c) => c.size === 0) } : null),
    [data],
  );
  const r = d?.range ?? range;
  const csv = (table: string) => `/api/admin/growth/csv?range=${r}&table=${table}&weeks=${d?.weeks ?? weeks}`;
  const s = d?.summary;

  return (
    <AdminPanel title="Retention" ready={!!d} error={error} reload={reload} control={<GrowthRangeControl value={range} onChange={setRange} />}>
      {d && s ? (
        <>
          {s.from ? <p className="-mt-4 text-[14px] text-[color:var(--color-muted)]">{`${day(s.from)} to ${day(s.to)}, UTC`}</p> : null}
          {d.needsMigration ? (
            <MigrationNote what="the retention figures" />
          ) : (
            <>
              <Headline d={d} />
              <Section
                title="Weekly cohorts"
                id="cohorts"
                def={`${def("retention.cohorts")} ${def("retention.limits")}`}
                control={
                  <div className="flex flex-wrap items-center gap-2">
                    <div role="group" aria-label="Weeks of cohorts">
                      <Segmented value={String(weeks)} onChange={(v) => setWeeks(Number(v))} options={COHORT_WEEKS.map((n) => ({ value: String(n), label: `${n} weeks` }))} />
                    </div>
                    {d.cohorts.length ? <CsvLink href={csv("cohorts")} /> : null}
                  </div>
                }
              >
                <CohortGrid cohorts={d.cohorts} />
              </Section>
              <JoinsAndLeaves weeks={d.weekly} csv={csv("weekly")} />
              <Section title="Churned and resurrected" id="churn">
                <div className={TILES}>
                  <Kpi label="Churned" def={def("retention.churned")} value={whole(s.churned)} />
                  <Kpi label="Resurrected" def={def("retention.resurrected")} value={whole(s.resurrected)} />
                  <Kpi label="Quick ratio" def={def("retention.quick-ratio")} value={ratioText(s.quickRatio, "No losses yet")} line={`${whole(s.joins)} joined, ${whole(s.deleted)} deleted`} />
                </div>
                <div className="mt-6">
                  <WeekLines
                    title="Went inactive and resurrected by week"
                    weeks={d.weekly}
                    csv={csv("weekly")}
                    lines={[
                      { id: "inactive", label: "Went inactive", value: (w) => w.wentInactive, text: whole },
                      { id: "resurrected", label: "Resurrected", value: (w) => w.resurrected, text: whole },
                    ]}
                    empty="Not yet."
                    summary={`${whole(s.churned)} went inactive, ${whole(s.resurrected)} came back.`}
                  />
                </div>
              </Section>
              <WeekLines
                title="Usage per retained user"
                id="usage"
                def={def("retention.usage-retained")}
                weeks={d.weekly}
                csv={csv("weekly")}
                lines={[{ id: "uses", label: "Feature uses per retained user", value: (w) => w.usesPerRetained ?? 0, text: (n) => compact(n) }]}
                empty="Not yet."
              />
              <Uninstalls d={d} />
            </>
          )}
        </>
      ) : null}
    </AdminPanel>
  );
}
