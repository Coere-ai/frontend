"use client";

import { useMemo, useState } from "react";

import { COHORT_WEEKS, DEFAULT_GROWTH_RANGE, type GrowthRange } from "@/lib/admin/growth-range";
import { daysText, pct, quietWeek, ratioText, signedCount, trimLeading, waitText, weeklyTotals } from "@/lib/admin/growth-view";
import type { DayRetention, InstallKept, RetentionWeek } from "@/lib/admin/retention-rows";
import type { RetentionPayload } from "@/lib/admin/retention";
import { compact, day, whole } from "@/lib/dashboard/format";
import { MultiLineChart } from "@/stats/charts/multi-line-chart";
import { Disclosure, MoreMenu, useShowMore } from "@/stats/panel/parts";
import { EmptyCard, Kpi, Section, Segmented, StatList } from "@/stats/panel/ui";

import { AdminPanel } from "../admin-panel";
import { ExportLinks } from "../export-links";
import { SERIES_COLORS } from "../day-chart";
import { bucketAxis, ChartCard, GrowthRangeControl, MigrationNote, type TableView } from "../growth/chart-card";
import { StackedBars } from "../growth/stacked-bars";
import { RankedBars } from "../spending/ranked-bars";
import { useAdminData } from "../use-admin-data";
import { CohortGrid } from "./cohort-grid";
import { useRememberedRange } from "../metrics/range-memory";

const TILES = "grid grid-cols-1 gap-3 min-[420px]:grid-cols-2 md:grid-cols-3 xl:grid-cols-4";

const of = (a: number, b: number, what: string) => `${whole(a)} of ${whole(b)} ${what}`;

/**
 * The figures at the top: D1, D7, D30 and installs that made an account in
 * view, the rest (installs kept, time to first memory, backup and
 * lifetime) one click away under More figures.
 */
function Headline({ d }: { d: RetentionPayload }) {
  const s = d.summary;
  const kept = (n: number, k: InstallKept) => ({
    label: `Installs kept ${n} ${n === 1 ? "day" : "days"}`,
    value: pct(k.rate, "Not yet"),
    line: k.eligible ? of(k.kept, k.eligible, "installs") : undefined,
  });
  const dayTile = (n: number, r: DayRetention) => <Kpi label={`D${n}`} value={pct(r.rate, "Not yet")} line={r.eligible ? of(r.kept, r.eligible, "accounts") : undefined} />;
  return (
    <section aria-label="Retention figures" className="space-y-4">
      <div className={TILES}>
        {dayTile(1, s.d1)}
        {dayTile(7, s.d7)}
        {dayTile(30, s.d30)}
        <Kpi label="Installs that made an account" value={pct(s.installs.withAccountRate, "Not yet")} line={s.installs.made ? of(s.installs.withAccount, s.installs.made, "installs") : undefined} />
      </div>
      <Disclosure summary="More figures">
        <StatList
          items={[
            kept(1, s.installs.kept1),
            kept(7, s.installs.kept7),
            kept(30, s.installs.kept30),
            { label: "Median time to first memory", value: waitText(s.firstMemory.medianHours), line: s.firstMemory.accounts ? `${pct(s.firstMemory.share, "none")} built one` : undefined },
            { label: "Memory backup on", value: pct(s.backup.syncShare, "Not yet"), line: of(s.backup.syncOn, s.backup.live, "accounts") },
            { label: "With a backup file", value: pct(s.backup.fileShare, "Not yet"), line: `${whole(s.backup.withFile)} accounts` },
            { label: "Average account lifetime", value: daysText(s.lifetime.meanDays), line: s.lifetime.goneInactive ? `${whole(s.lifetime.goneInactive)} gone inactive` : undefined },
            { label: "Average age of live accounts", value: daysText(s.lifetime.meanAgeDays), line: `${whole(s.lifetime.live)} live accounts` },
          ]}
        />
      </Disclosure>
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
}: {
  title: string;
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
  const u = d.summary.uninstalls;
  const notes = useShowMore(d.notes.slice(0, 20), 6);
  const reasons = d.reasons.map((r) => ({ id: r.reason, label: r.label, value: r.uninstalls, color: r.reason === "none" ? "var(--color-series-other)" : "var(--color-chart)", note: r.withNote ? `${whole(r.withNote)} with a note` : undefined }));
  return (
    <Section title="Uninstalls">
      {u.count === 0 && !d.notes.length ? (
        <EmptyCard>None in this range.</EmptyCard>
      ) : (
        <div className="space-y-8">
          <div className={TILES}>
            <Kpi label="Uninstall rate" value={pct(u.rate, "None yet")} line={`${whole(u.count)} of ${whole(u.aliveAtStart)} installs`} />
            <Kpi label="Gave a reason" value={pct(u.count ? u.withReason / u.count : null, "None yet")} line={`${whole(u.withReason)} of ${whole(u.count)} removals`} />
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
            <Section title="Newest notes">
              {d.notes.length ? (
                <div>
                  <ul className="divide-y rounded-xl border" style={{ borderColor: "var(--color-border)", background: "var(--color-surface)" }}>
                    {notes.shown.map((n, i) => (
                      <li key={i} className="px-4 py-3 text-[13px] text-[color:var(--color-ink)]" style={{ borderColor: "var(--color-rule-subtle)" }}>
                        <p className="whitespace-pre-line break-words">{n.note}</p>
                        <p className="mt-1 text-[12px] text-[color:var(--color-muted-soft)]">
                          {n.label}
                          {n.at ? `, ${day(n.at)}` : ""}
                        </p>
                      </li>
                    ))}
                  </ul>
                  {notes.more}
                </div>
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
  const [range, setRange] = useRememberedRange<GrowthRange>("retention", DEFAULT_GROWTH_RANGE);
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
    <AdminPanel title="Retention" line={s?.from ? `${day(s.from)} to ${day(s.to)}, UTC` : undefined} ready={!!d} error={error} reload={reload} control={
        <>
          <GrowthRangeControl value={range} onChange={setRange} />
          <ExportLinks page="retention" range={range} />
        </>
      }
    >
      {d && s ? (
        <>
          {d.needsMigration ? (
            <MigrationNote what="the retention figures" />
          ) : (
            <>
              <Headline d={d} />
              <Section
                title="Weekly cohorts"
                control={
                  <div className="flex flex-wrap items-center gap-2">
                    <div role="group" aria-label="Weeks of cohorts">
                      <Segmented value={String(weeks)} onChange={(v) => setWeeks(Number(v))} options={COHORT_WEEKS.map((n) => ({ value: String(n), label: `${n} weeks` }))} />
                    </div>
                    {d.cohorts.length ? <MoreMenu label="Weekly cohorts: more" items={[{ label: "Download CSV", href: csv("cohorts"), download: true }]} /> : null}
                  </div>
                }
              >
                <CohortGrid cohorts={d.cohorts} />
              </Section>
              <JoinsAndLeaves weeks={d.weekly} csv={csv("weekly")} />
              <Section title="Churned and resurrected">
                <div className={TILES}>
                  <Kpi label="Churned" value={whole(s.churned)} />
                  <Kpi label="Resurrected" value={whole(s.resurrected)} />
                  <Kpi label="Quick ratio" value={ratioText(s.quickRatio, "No losses yet")} line={`${whole(s.joins)} joined, ${whole(s.deleted)} deleted`} />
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
