"use client";

import { useMemo, useState } from "react";

import type { GrowthPayload } from "@/lib/admin/growth";
import { DEFAULT_GROWTH_RANGE, GROWTH_RANGE_LABEL, type GrowthRange } from "@/lib/admin/growth-range";
import { byUtmSource, type GrowthPoint } from "@/lib/admin/growth-rows";
import {
  costPerAccount,
  GRAIN_WORD,
  hoursText,
  monthName,
  pct,
  quietPoint,
  ratioText,
  signedPct,
  stickiness,
  sumOf,
  trimLeading,
} from "@/lib/admin/growth-view";
import { compact, day, dollars, whole } from "@/lib/dashboard/format";
import { Kpi, MetricLabel, Section } from "@/stats/panel/ui";

import { MetricControl } from "../activity/activity-controls";
import { AdminPanel } from "../admin-panel";
import { definitionOf as def } from "../metrics/definitions";
import { SERIES_COLORS } from "../day-chart";
import { RankedBars } from "../spending/ranked-bars";
import { useAdminData } from "../use-admin-data";
import { bucketAxis, ChartCard, GrowthRangeControl, MigrationNote, SeriesChart } from "./chart-card";
import { ByAiSite, Funnel, Timings } from "./growth-parts";
import { ReferralsReview } from "./referrals-review";
import { StackedBars } from "./stacked-bars";

const TILES = "grid grid-cols-1 gap-3 min-[420px]:grid-cols-2 md:grid-cols-3 xl:grid-cols-4";

/** The figures at the top: users, new users and the growth rates, each saying its comparison in words. */
function Headline({ d }: { d: GrowthPayload }) {
  const s = d.summary;
  const thisMonth = monthName(s.thisMonth.month);
  return (
    <section id="users" aria-label="Users and growth" className={`${TILES} scroll-mt-20`}>
      <Kpi label="Users" def={def("growth.users")} value={whole(s.usersTotal)} line={`${whole(s.usersAtStart)} at the start`} />
      <Kpi label="New users" def={def("growth.new-users")} value={whole(s.newUsers)} />
      <Kpi label="New users, week over week" def={def("growth.wow")} value={signedPct(s.week.growth, "No change yet")} line={`${whole(s.week.newUsers)} vs ${whole(s.week.previous)}`} />
      <Kpi
        label="User base, week over week"
        def={def("growth.base-wow")}
        value={signedPct(s.week.baseGrowth, "No change yet")}
        line={s.week.baseGrowth === null ? undefined : `${whole(s.week.usersWeekAgo)} a week ago`}
      />
      <Kpi
        label="Month over month"
        def={def("growth.mom")}
        value={signedPct(s.lastMonth.growth, "No change yet")}
        line={s.thisMonth.growth === null ? undefined : `${thisMonth} so far ${signedPct(s.thisMonth.growth, "")}`}
      />
      <Kpi
        label="Compound monthly growth"
        def={def("growth.compound")}
        value={signedPct(s.compound.rate, "Not yet")}
        line={s.compound.rate === null ? "Needs two full months" : `${whole(s.compound.start ?? 0)} to ${whole(s.compound.end ?? 0)} users`}
      />
      <Kpi
        label="Activation rate"
        def={def("growth.activation")}
        value={pct(s.activation.rate, "None yet")}
        line={s.activation.eligible ? `${whole(s.activation.activated)} of ${whole(s.activation.eligible)} accounts` : undefined}
      />
      <Kpi label="Deleted accounts" def={def("growth.deleted")} value={whole(sumOf(d.series, (p) => p.deleted))} />
    </section>
  );
}

/** Sign ups by source as stacked columns, beside the utm sources as a ranked list. */
function Sources({ d, csv }: { d: GrowthPayload; csv: (t: string) => string }) {
  const { labels, ticks } = bucketAxis(
    d.series.map((p) => p.bucket),
    d.grain,
  );
  const sum = (pick: (p: GrowthPoint) => number) => sumOf(d.series, pick);
  const invite = sum((p) => p.signupsInvite);
  const referral = sum((p) => p.signupsReferral);
  const organic = sum((p) => p.signupsOrganic);
  const total = invite + referral + organic;
  const utm = byUtmSource(d.sources).map((r) => ({ id: r.utmSource ?? "none", label: r.utmSource ?? "None", value: r.signups, color: r.utmSource ? "var(--color-chart)" : "var(--color-series-other)" }));
  const up = [
    { id: "invite", label: "Invite", color: SERIES_COLORS[0]!, values: d.series.map((p) => p.signupsInvite) },
    { id: "referral", label: "Referral", color: SERIES_COLORS[1]!, values: d.series.map((p) => p.signupsReferral) },
    { id: "organic", label: "Organic", color: SERIES_COLORS[2]!, values: d.series.map((p) => p.signupsOrganic) },
  ];
  return (
    <div id="sources" className="grid scroll-mt-20 grid-cols-1 gap-8 lg:grid-cols-[3fr_2fr]">
      <ChartCard
        title="Sign ups by source"
        def={def("growth.sources")}
        csv={csv("series")}
        empty={total ? null : "No sign ups in this range."}
        table={{ head: ["Bucket", "Invite", "Referral", "Organic"], rows: d.series.map((p, i) => [labels[i], whole(p.signupsInvite), whole(p.signupsReferral), whole(p.signupsOrganic)]) }}
        summary={total ? `${whole(total)} sign ups: ${whole(invite)} by invite, ${whole(referral)} by referral and ${whole(organic)} organic.` : undefined}
      >
        <StackedBars labels={labels} ticks={ticks} up={up} />
      </ChartCard>
      <Section title="Sign ups by utm source" def={def("growth.utm")}>
        <RankedBars rows={utm} format={whole} empty="No sign ups in this range." />
      </Section>
    </div>
  );
}

/** Invites and referrals as tiles. The referral review sits at the end of the page. */
function InvitesAndReferrals({ d }: { d: GrowthPayload }) {
  const i = d.summary.invites;
  const r = d.summary.referrals;
  return (
    <Section title="Invites and referrals" id="invites">
      <div className={TILES}>
        <Kpi label="Invites created" def={def("growth.invites-created")} value={whole(i.created)} />
        <Kpi label="Invites opened" def={def("growth.invites-opened")} value={whole(i.opened)} line={i.openRate === null ? undefined : `${pct(i.openRate)} of created`} />
        <Kpi label="Invites redeemed" def={def("growth.invites-redeemed")} value={whole(i.redeemed)} line={i.redeemRate === null ? undefined : `${pct(i.redeemRate)} of opened`} />
        <Kpi label="Referral links shared" def={def("growth.links-shared")} value={whole(r.linksShared)} />
        <Kpi label="Referral link opens" def={def("growth.link-opens")} value={whole(r.linkOpens)} />
        <Kpi label="Referral sign ups" def={def("growth.referral-sign-ups")} value={whole(r.signups)} line={r.blocked ? `${whole(r.blocked)} held back` : undefined} />
        <Kpi label="Qualified" def={def("growth.qualified")} value={whole(r.qualified)} line={`${whole(r.rewards)} ${r.rewards === 1 ? "reward" : "rewards"} paid`} />
        <Kpi label="Credit paid" def={def("growth.credit-paid")} value={dollars(r.creditPaidMicros)} line={`Viral ${ratioText(r.viral, "not yet")}`} />
      </div>
    </Section>
  );
}

/** DAU, WAU, MAU and DAU/MAU, the Seen line, and the three over time. */
function ActivePeople({ d, csv }: { d: GrowthPayload; csv: (t: string) => string }) {
  const a = d.summary.active;
  const seen = d.summary.seen;
  const sticky = stickiness(d.series);
  return (
    <Section title="Active people" id="active">
      <div className="space-y-3">
        <div className={TILES}>
          <Kpi label="DAU" def={def("growth.dau")} value={whole(a.dau)} line={a.day ? day(a.day) : undefined} />
          <Kpi label="WAU" def={def("growth.wau")} value={whole(a.wau)} />
          <Kpi label="MAU" def={def("growth.mau")} value={whole(a.mau)} />
          <Kpi label="DAU/MAU" def={def("growth.dau-mau")} value={pct(a.dauMau, "None yet")} />
        </div>
        <p className="text-[12px] text-[color:var(--color-muted)]">
          <MetricLabel label="Seen" def={def("growth.seen")} />: {whole(seen.day)} today, {whole(seen.week)} this week, {whole(seen.month)} this month.
        </p>
      </div>
      <div className="mt-6">
        <SeriesChart
          title="Active over time"
          grain={d.grain}
          series={d.series}
          csv={csv("series")}
          lines={[
            { id: "dau", label: "DAU", value: (p) => p.dau },
            { id: "wau", label: "WAU", value: (p) => p.wau },
            { id: "mau", label: "MAU", value: (p) => p.mau },
          ]}
          empty="No active days in this range."
          summary={sticky.length ? `DAU/MAU ${pct(sticky[sticky.length - 1], "0%")} at the end, ${pct(Math.max(...sticky), "0%")} at its highest.` : undefined}
        />
      </div>
    </Section>
  );
}

const TOKEN_METRICS = [
  { value: "ai", label: "AI tokens" },
  { value: "saved", label: "Tokens saved" },
  { value: "time", label: "Time saved" },
] as const;
type TokenMetric = (typeof TOKEN_METRICS)[number]["value"];

/** AI tokens, tokens saved and time saved: three totals, one chart with a switch, and the formula. */
function Tokens({ d, csv }: { d: GrowthPayload; csv: (t: string) => string }) {
  const [metric, setMetric] = useState<TokenMetric>("saved");
  const t = d.summary.tokens;
  const line =
    metric === "ai"
      ? { id: "ai", label: "AI tokens", value: (p: GrowthPoint) => p.aiTokens, color: SERIES_COLORS[0] }
      : metric === "saved"
        ? { id: "saved", label: "Tokens saved", value: (p: GrowthPoint) => p.tokensSaved, color: SERIES_COLORS[2] }
        : { id: "time", label: "Time saved, hours", value: (p: GrowthPoint) => Math.round((p.timeSavedSeconds / 3600) * 10) / 10, color: SERIES_COLORS[3] };
  return (
    <Section title="AI tokens, tokens saved and time saved" id="tokens">
      <div className={TILES}>
        <Kpi label="AI tokens" def={def("growth.ai-tokens")} value={compact(t.ai)} line={dollars(t.aiCostMicros)} />
        <Kpi label="Tokens saved" def={def("growth.tokens-saved")} value={compact(t.saved)} line={`Of ${compact(t.original)} original`} />
        <Kpi label="Time saved" def={def("growth.time-saved")} value={hoursText(t.timeSavedSeconds)} />
      </div>
      <div className="mt-6">
        <SeriesChart
          title={`${TOKEN_METRICS.find((m) => m.value === metric)!.label} by ${GRAIN_WORD[d.grain]}`}
          grain={d.grain}
          series={d.series}
          csv={csv("series")}
          type="bar"
          extra={<MetricControl label="What the chart shows" value={metric} onChange={setMetric} options={TOKEN_METRICS.map((m) => ({ ...m }))} />}
          lines={[line]}
          empty={metric === "ai" ? "No AI use in this range." : "No context imports in this range."}
          summary={metric === "ai" ? `${compact(t.ai)} AI tokens in all.` : metric === "saved" ? `${compact(t.saved)} tokens saved in all.` : `${hoursText(t.timeSavedSeconds)} saved in all.`}
        />
      </div>
    </Section>
  );
}

/** AI cost per seen and per active account, by bucket, with the last full month and the first build cost as tiles. */
function Cost({ d }: { d: GrowthPayload }) {
  const c = d.summary.costPerSeen;
  const fb = d.summary.firstBuildCost;
  const per = costPerAccount(d.series, d.grain);
  const byBucket = new Map(per.map((p) => [p.bucket, p]));
  return (
    <Section title="Cost per account" id="cost">
      <div className={TILES}>
        <Kpi
          label="Cost per seen account"
          def={def("growth.cost-per-seen")}
          value={c.perSeenMicros === null ? "None yet" : dollars(c.perSeenMicros)}
          line={c.month ? `${monthName(c.month)}, ${whole(c.seen)} seen` : "No full month yet"}
        />
        <Kpi label="Average first build cost" def={def("growth.first-build-cost")} value={fb.avgMicros === null ? "None yet" : dollars(fb.avgMicros)} line={`${whole(fb.accounts)} first builds`} />
      </div>
      <div className="mt-6">
        <SeriesChart
          title={`AI cost per account, by ${GRAIN_WORD[d.grain]}`}
          def={def("growth.cost-per-active")}
          grain={d.grain}
          series={d.series}
          type="bar"
          money
          lines={[
            { id: "seen", label: "Per seen account", value: (p) => byBucket.get(p.bucket)?.perSeen ?? 0, format: dollars },
            { id: "active", label: "Per active account", value: (p) => byBucket.get(p.bucket)?.perActive ?? 0, format: dollars },
          ]}
          empty="No AI use in this range."
        />
      </div>
    </Section>
  );
}

/**
 * /admin/growth (docs/accounts.md 17): one range for the page, then users
 * and growth, sources, the funnel, invites and referrals, active people,
 * usage, tokens and time saved, cost per account, timings, the split by
 * AI site, and last the referral review, a long list that would push every
 * chart below it down. Every figure is added up in the database.
 */
export function GrowthPanel() {
  const [range, setRange] = useState<GrowthRange>(DEFAULT_GROWTH_RANGE);
  const [tick, setTick] = useState(0);
  const { data, error, reload } = useAdminData<GrowthPayload>(`/api/admin/growth?range=${range}`);
  // The charts open on the first bucket with anything in it.
  const d = useMemo(() => (data ? { ...data, series: trimLeading(data.series, quietPoint) } : null), [data]);
  const csv = useMemo(() => (table: string) => `/api/admin/growth/csv?range=${d?.range ?? range}&table=${table}`, [d?.range, range]);
  const rangeWords = GROWTH_RANGE_LABEL[d?.range ?? range].toLowerCase();

  return (
    <AdminPanel
      title="Growth"
      ready={!!d}
      error={error}
      reload={() => {
        reload();
        setTick((t) => t + 1);
      }}
      control={<GrowthRangeControl value={range} onChange={setRange} />}
    >
      {d ? (
        <>
          {d.summary.from && d.summary.to ? <p className="-mt-4 text-[14px] text-[color:var(--color-muted)]">{`${day(d.summary.from)} to ${day(d.summary.to)}, UTC`}</p> : null}
          {d.needsMigration ? (
            <>
              <MigrationNote what="the growth figures" />
              <ReferralsReview refresh={tick} />
            </>
          ) : (
            <>
              <Headline d={d} />
              <div className="grid grid-cols-1 gap-8 lg:grid-cols-2">
                <SeriesChart
                  title="Users over time"
                  grain={d.grain}
                  series={d.series}
                  csv={csv("series")}
                  lines={[{ id: "total", label: "Users", value: (p) => p.usersTotal }]}
                  empty="No users yet."
                  summary={`${whole(d.summary.usersAtStart)} at the start, ${whole(d.summary.usersTotal)} at the end.`}
                />
                <SeriesChart
                  title={`New users by ${GRAIN_WORD[d.grain]}`}
                  grain={d.grain}
                  series={d.series}
                  csv={csv("series")}
                  type="bar"
                  lines={[
                    { id: "new", label: "New users", value: (p) => p.newUsers },
                    { id: "deleted", label: "Deleted", value: (p) => p.deleted, color: SERIES_COLORS[1] },
                  ]}
                  empty="No sign ups in this range."
                  summary={`${whole(d.summary.newUsers)} new users and ${whole(sumOf(d.series, (p) => p.deleted))} deleted accounts over the ${rangeWords}.`}
                />
              </div>
              <Sources d={d} csv={csv} />
              <Funnel steps={d.funnel} />
              <InvitesAndReferrals d={d} />
              <ActivePeople d={d} csv={csv} />
              <SeriesChart
                title="Usage over time"
                id="usage"
                def={def("growth.usage")}
                grain={d.grain}
                series={d.series}
                csv={csv("series")}
                lines={[
                  { id: "chats", label: "Chats saved", value: (p) => p.chatsSaved },
                  { id: "memories", label: "Memories built", value: (p) => p.memoriesBuilt },
                  { id: "imports", label: "Context imports", value: (p) => p.contextImports },
                  { id: "transfers", label: "Transfers", value: (p) => p.transfers },
                ]}
                empty="No feature use in this range."
                summary={`${whole(d.summary.usage.chatsSaved)} chats saved, ${whole(d.summary.usage.memoriesBuilt)} memories built, ${whole(d.summary.usage.contextImports)} context imports and ${whole(
                  d.summary.usage.transfers,
                )} transfers.`}
              />
              <Tokens d={d} csv={csv} />
              <Cost d={d} />
              <Timings rows={d.timings} />
              <ByAiSite rows={d.aiBreakdown} />
              <ReferralsReview refresh={tick} />
            </>
          )}
        </>
      ) : null}
    </AdminPanel>
  );
}
