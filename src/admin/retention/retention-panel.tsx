"use client";

import { useMemo, useState } from "react";

import { COHORT_WEEKS, DEFAULT_GROWTH_RANGE, GROWTH_RANGE_LABEL, type GrowthRange } from "@/lib/admin/growth-range";
import { daysText, pct, quietWeek, ratioText, signedCount, trimLeading, waitText, weeklyTotals } from "@/lib/admin/growth-view";
import type { DayRetention, InstallKept, RetentionWeek } from "@/lib/admin/retention-rows";
import type { RetentionPayload } from "@/lib/admin/retention";
import { compact, day, whole } from "@/lib/dashboard/format";
import { MultiLineChart } from "@/stats/charts/multi-line-chart";
import { EmptyCard, Kpi, Section, Segmented } from "@/stats/panel/ui";

import { AdminPanel } from "../admin-panel";
import { SERIES_COLORS } from "../day-chart";
import { bucketAxis, ChartCard, CsvLink, GrowthRangeControl, MigrationNote, Note, type TableView } from "../growth/chart-card";
import { StackedBars } from "../growth/stacked-bars";
import { RankedBars } from "../spending/ranked-bars";
import { useAdminData } from "../use-admin-data";
import { CohortGrid } from "./cohort-grid";
import { useRememberedRange } from "../metrics/range-memory";

const TILES = "grid grid-cols-1 gap-3 min-[420px]:grid-cols-2 md:grid-cols-3 xl:grid-cols-4";

function DayTile({ n, r }: { n: number; r: DayRetention }) {
  return (
    <Kpi
      label={`D${n}`}
      value={pct(r.rate, "Not yet")}
      line={r.eligible ? `D${n}+ ${pct(r.rateAfter, "none")}. ${whole(r.kept)} of ${whole(r.eligible)} accounts active on day ${n}` : `No account in the range is ${n} ${n === 1 ? "day" : "days"} old yet`}
    />
  );
}

function InstallTile({ n, k }: { n: number; k: InstallKept }) {
  return (
    <Kpi
      label={`Installs kept ${n} ${n === 1 ? "day" : "days"}`}
      value={pct(k.rate, "Not yet")}
      line={k.eligible ? `${whole(k.kept)} of ${whole(k.eligible)} installs still in place on day ${n}` : `No install in the range is ${n} ${n === 1 ? "day" : "days"} old yet`}
    />
  );
}

/** The figures at the top: D1, D7 and D30, installs kept, removals, time to first memory, backup and lifetime. */
function Headline({ d }: { d: RetentionPayload }) {
  const s = d.summary;
  return (
    <section aria-label="Retention figures" className={TILES}>
      <DayTile n={1} r={s.d1} />
      <DayTile n={7} r={s.d7} />
      <DayTile n={30} r={s.d30} />
      <Kpi
        label="Installs that made an account"
        value={pct(s.installs.withAccountRate, "No installs yet")}
        line={s.installs.made ? `${whole(s.installs.withAccount)} of ${whole(s.installs.made)} installs reported in the range` : "No installs reported yet."}
      />
      <InstallTile n={1} k={s.installs.kept1} />
      <InstallTile n={7} k={s.installs.kept7} />
      <InstallTile n={30} k={s.installs.kept30} />
      <Kpi
        label="Median time to first memory"
        value={waitText(s.firstMemory.medianHours)}
        line={s.firstMemory.accounts ? `${pct(s.firstMemory.share, "none")} of ${whole(s.firstMemory.accounts)} new accounts built one` : "No new accounts in the range"}
      />
      <Kpi label="Memory backup on" value={pct(s.backup.syncShare, "None yet")} line={`${whole(s.backup.syncOn)} of ${whole(s.backup.live)} live accounts, as of now`} />
      <Kpi label="With a backup file" value={pct(s.backup.fileShare, "None yet")} line={`${whole(s.backup.withFile)} live accounts have a memory file stored`} />
      <Kpi
        label="Average account lifetime"
        value={daysText(s.lifetime.meanDays)}
        line={s.lifetime.goneInactive ? `Sign up to last active day, over ${whole(s.lifetime.goneInactive)} accounts gone inactive` : "No account has gone inactive yet"}
      />
      <Kpi label="Average age of live accounts" value={daysText(s.lifetime.meanAgeDays)} line={`Over ${whole(s.lifetime.live)} live accounts`} />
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
      empty={weeks.length && any ? null : "Not enough history yet."}
      summary={
        <>
          Joins are drawn above zero and leaves below it. {whole(t.joins)} joined. {whole(t.deleted)} deleted their account, {whole(t.uninstalled)} removed Coere and {whole(t.wentInactive)} went inactive. Net accounts {signedCount(t.netAccounts)}, net active{" "}
          {signedCount(t.netActive)}. Deleted is an account deleted that week. Removed Coere is an account whose last linked install was removed that week. Went inactive is an account whose last active day
          was 30 days before a day of that week. An account can leave in more than one way, so the leaves are shown apart and never added up.
        </>
      }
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
  const [allNotes, setAllNotes] = useState(false);
  const u = d.summary.uninstalls;
  const reasons = d.reasons.map((r) => ({ id: r.reason, label: r.label, value: r.uninstalls, color: r.reason === "none" ? "var(--color-series-other)" : "var(--color-chart)", note: r.withNote ? `${whole(r.withNote)} with a note` : undefined }));
  return (
    <Section title="Uninstalls">
      {u.count === 0 && !d.notes.length ? (
        <EmptyCard>No uninstalls in this range.</EmptyCard>
      ) : (
        <div className="space-y-8">
          <div className={TILES}>
            <Kpi
              label="Uninstall rate"
              value={pct(u.rate, "None yet")}
              line={`${whole(u.count)} ${u.count === 1 ? "removal" : "removals"} in the range against ${whole(u.aliveAtStart)} installs in place at its start`}
            />
            <Kpi label="Gave a reason" value={pct(u.count ? u.withReason / u.count : null, "None yet")} line={`${whole(u.withReason)} of ${whole(u.count)} removals`} />
          </div>
          <WeekLines
            title="Uninstall rate by week, percent"
            weeks={d.weekly}
            lines={[{ id: "rate", label: "Uninstall rate", value: (w) => Math.round((w.uninstallRate ?? 0) * 1000) / 10, text: (n) => `${n}%` }]}
            empty="No uninstalls in this range."
            summary={`Removals in a week over the installs in place at its start. ${whole(u.count)} in the range, ${whole(u.withReason)} with a reason given.`}
          />
          <div className="grid grid-cols-1 gap-8 lg:grid-cols-2">
            <Section title="Why people removed Coere">
              <RankedBars rows={reasons} format={whole} empty="No uninstalls in this range." />
            </Section>
            <Section title="Newest notes">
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
              <Note>The 20 newest notes from the goodbye page, kept 12 months. They name no install and no account.</Note>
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
    <AdminPanel title="Retention" ready={!!d} error={error} reload={reload} control={<GrowthRangeControl value={range} onChange={setRange} />}>
      {d && s ? (
        <>
          <p className="-mt-4 text-[14px] text-[color:var(--color-muted)]">Active means at least one feature use that day. It counts people who share usage statistics.</p>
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
                    {d.cohorts.length ? <CsvLink href={csv("cohorts")} /> : null}
                  </div>
                }
              >
                <CohortGrid cohorts={d.cohorts} />
                <Note>
                  Each row is the live accounts that signed up in one week (from Monday, UTC) and share usage statistics. A cell is the share of them with an active day in week N after that Monday. Week 0 is
                  the sign up week itself.
                </Note>
              </Section>
              <JoinsAndLeaves weeks={d.weekly} csv={csv("weekly")} />
              <Section title="Churned and resurrected">
                <div className={TILES}>
                  <Kpi label="Churned" value={whole(s.churned)} line="Went inactive: no active day in the 30 days after their last" />
                  <Kpi label="Resurrected" value={whole(s.resurrected)} line="Active again after more than 30 days away" />
                  <Kpi label="Quick ratio" value={ratioText(s.quickRatio, "No losses yet")} line={`Joins and resurrected over churned and deleted. ${whole(s.joins)} joined, ${whole(s.deleted)} deleted`} />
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
                    empty="Not enough history yet."
                    summary={`${whole(s.churned)} went inactive and ${whole(s.resurrected)} came back over the ${GROWTH_RANGE_LABEL[r].toLowerCase()}.`}
                  />
                </div>
              </Section>
              <WeekLines
                title="Usage per retained user"
                weeks={d.weekly}
                csv={csv("weekly")}
                lines={[{ id: "uses", label: "Feature uses per retained user", value: (w) => w.usesPerRetained ?? 0, text: (n) => compact(n) }]}
                empty="Not enough history yet."
                summary="A retained user is an account at least 28 days old with an active day in the week. The line is their feature uses that week, over how many they are."
              />
              <Uninstalls d={d} />
              <Note>
                Limits. Uninstalls are a floor: Chrome does not always open the goodbye page, and only Coere versions that send the install ping are counted. Retention counts live accounts that share usage
                statistics, so a person who deletes their account leaves the cohorts, and cohorts read high if the people who leave also delete. Days and weeks are UTC.
                {s.from ? ` The range runs from ${day(s.from)} to ${day(s.to)}.` : ""}
              </Note>
            </>
          )}
        </>
      ) : null}
    </AdminPanel>
  );
}
