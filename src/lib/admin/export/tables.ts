/**
 * Every admin page's figures as report tables, from the readers' answers
 * (report.ts has the model). Each chart's data is a full table, every row.
 * Pure, so the tests feed fixed reader output. What is left out on
 * purpose: emails, invite codes, links and names, the addresses of the
 * security log, and anything a person typed (uninstall notes, invite
 * notes). Accounts are named by username, as the pages name them.
 */

import type { EmailPayload } from "@/lib/admin/email";
import type { GrowthPayload } from "@/lib/admin/growth";
import { byUtmSource, MEASURE_LABEL } from "@/lib/admin/growth-rows";
import { INVITE_STATUS_LABEL, INVITE_STATUSES } from "@/lib/admin/invite-rows";
import type { InvitesPayload } from "@/lib/admin/invites";
import type { RetentionPayload } from "@/lib/admin/retention";
import type { ActivityPayload, CostPayload, LimitsPayload, OrgsPayload, SecurityPayload, StatisticsPayload, UsersPayload } from "@/lib/admin/types";
import { TIMING_EDGES_MS } from "@/lib/growth/savings";
import type { SiteAnalytics } from "@/lib/analytics/types";

import { fig, headline, hours, isoDay, money, table, type Cell, type Column, type ReportTable } from "./report";

const c = (label: string, format: Column["format"] = "count"): Column => ({ label, format });
const sum = <T,>(rows: readonly T[], pick: (r: T) => number) => rows.reduce((a, r) => a + (Number.isFinite(pick(r)) ? pick(r) : 0), 0);
const DOW = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

// Statistics -------------------------------------------------------------------------------------

export function statisticsTables(stats: StatisticsPayload, act: ActivityPayload | null): ReportTable[] {
  const t = stats.totals;
  const rows: Cell[][] = [];
  if (act?.ready) {
    const a = act.totals;
    const b = act.before;
    const vs = (n: number) => `${n} the range before`;
    rows.push(
      fig("Accounts", a.accounts, "count", `${a.sharing} share usage statistics`),
      fig("Accounts sharing usage statistics", a.sharing, "count"),
      fig("Active today", a.activeToday, "count"),
      fig("Active in 7 days", a.active7d, "count"),
      fig("Active in 30 days", a.active30d, "count"),
      fig("Confirmed sign ups", a.signUps, "count", vs(b.signUps)),
      fig("Chats saved", a.chatsSaved, "count", vs(b.chatsSaved)),
      fig("Memory sent", a.memorySent, "count", vs(b.memorySent)),
      fig("Tokens moved", a.tokensSent, "count", vs(b.tokensSent)),
      fig("Tokens saved in the range", a.tokensSaved, "count", vs(b.tokensSaved)),
      fig("AI calls", a.aiRequests, "count", vs(b.aiRequests)),
      fig("AI tokens", a.aiTokens, "count", vs(b.aiTokens)),
      fig("AI spend", money(a.aiCostMicros), "money", `${(money(b.aiCostMicros) ?? 0).toFixed(2)} USD the range before`),
    );
  } else rows.push(fig("Accounts", t.accounts, "count"));
  rows.push(
    fig("Organizations", t.organizations, "count"),
    fig("Memories", t.memories, "count", "Held now"),
    fig("Chats in memory", t.chats, "count", "Held now"),
    fig("Storage", t.storageBytes, "bytes", "Held now"),
    fig("Tokens saved, all time", t.tokensSaved, "count"),
    fig("Tokens used, all time", t.tokensUsed, "count"),
    fig("AI calls, all time", t.requests, "count"),
    fig("Context imports", t.contextImports, "count", "All time"),
    fig("Transfers", t.transfers, "count", "All time"),
    fig("Extractions", t.extractions, "count", "All time"),
    fig("Cori chats", t.coriChats, "count", "All time"),
    fig("Actions", t.actionRuns, "count", "All time"),
    fig("AI spend, all time", money(t.costMicros), "money"),
  );
  const out: ReportTable[] = [headline("statistics", "Headline figures", rows)];
  if (act?.ready) {
    const dayCols = [c("Day", "date"), c("Chats saved"), c("Memory sent"), c("Tokens moved"), c("Tokens saved"), c("Feature uses"), c("Active accounts"), c("Confirmed sign ups"), c("AI calls"), c("AI tokens"), c("AI spend", "money")];
    const dayRow = (d: ActivityPayload["year"][number]): Cell[] => [d.date, d.chatsSaved, d.memorySent, d.tokensSent, d.tokensSaved, d.uses, d.activeAccounts, d.signUps, d.aiRequests, d.aiTokens, money(d.aiCostMicros)];
    out.push(table("statistics", "Trends by day", dayCols, act.year.filter((d) => d.date >= act.range.from && d.date <= act.range.to).map(dayRow), "Statistics by day"));
    out.push({ ...table("statistics", "The last year", dayCols, act.year.map(dayRow), "Statistics last year"), period: `${act.year[0]?.date ?? ""} to ${act.year.at(-1)?.date ?? ""}` });
    out.push(
      table(
        "statistics",
        "Peak times",
        [c("Day of week", "text"), c("Hour (UTC)"), c("Hours in range"), c("Chats saved"), c("Memory sent"), c("Tokens moved"), c("Feature uses"), c("Active accounts"), c("AI calls"), c("AI tokens")],
        act.peak.map((p) => [DOW[p.dow] ?? String(p.dow), p.hour, p.hours, p.chatsSaved, p.memorySent, p.tokensSent, p.uses, p.activeAccounts, p.aiRequests, p.aiTokens]),
      ),
    );
    out.push(
      table(
        "statistics",
        "What moved where",
        [c("Direction", "text"), c("Feature", "text"), c("AI", "text"), c("Uses"), c("Tokens sent"), c("Tokens saved")],
        act.breakdown.map((r) => [r.direction === "in" ? "Saved into Coere" : r.direction === "out" ? "Sent into a chat" : "Other", r.kind, r.ai || "None", r.uses, r.tokensSent, r.tokensSaved]),
      ),
    );
  }
  out.push({ ...table("statistics", "Top accounts by tokens saved", [c("Account (username)", "text"), c("Tokens saved")], stats.topAccounts.map((r) => [r.name, r.tokensSaved])), period: "all time" });
  out.push({ ...table("statistics", "Top organizations by tokens saved", [c("Organization", "text"), c("Tokens saved")], stats.topOrgs.map((r) => [r.name, r.tokensSaved])), period: "all time" });
  return out;
}

// Analytics --------------------------------------------------------------------------------------

export function analyticsTables(a: SiteAnalytics): ReportTable[] {
  const t = a.totals;
  const split = (section: string, rows: SiteAnalytics["devices"]) =>
    table("analytics", section, [c("Value", "text"), c("Views"), c("Unique visitors"), c("Share of views", "percent")], rows.map((r) => [r.label, r.views, r.uniques, r.share]));
  return [
    headline("analytics", "Headline figures", [
      fig("Total views", a.lifetimeViews, "count", "All time"),
      fig("Views", t.views, "count"),
      fig("Unique visitors", t.uniqueVisitors, "count"),
      fig("Sessions", t.sessions, "count"),
      fig("Conversions", t.conversions, "count"),
      fig("Conversion rate", t.conversionRate, "percent"),
      fig("Average time", t.avgSeconds, "seconds"),
      fig("Median time", t.medianSeconds, "seconds"),
      fig("Scroll depth", t.avgScroll / 100, "percent"),
      fig("Views, last 24h", a.last24h.views, "count", `${a.previous24h.views} the 24 hours before`),
      fig("Unique visitors, last 24h", a.last24h.uniqueVisitors, "count"),
      fig("Views placed on the map", a.geo.placedViews, "count"),
      fig("Views not placed", a.geo.unplacedViews, "count"),
    ]),
    table("analytics", "Traffic by day", [c("Day", "date"), c("Views"), c("Unique visitors"), c("Conversions"), c("Average time", "seconds")], a.daily.map((d) => [d.date, d.views, d.uniques, d.conversions, d.avgSeconds])),
    { ...table("analytics", "Traffic by hour today", [c("Hour (UTC)"), c("Views"), c("Unique visitors"), c("Conversions")], a.hourly.map((h) => [h.hour, h.views, h.uniques, h.conversions])), period: "today, UTC" },
    table(
      "analytics",
      "Every page",
      [c("Page", "text"), c("Path", "text"), c("Views"), c("Unique visitors"), c("Average time", "seconds"), c("Scroll depth", "percent"), c("Conversions"), c("Conversion rate", "percent"), c("Sections read")],
      a.pages.map((p) => [p.label, p.path, p.views, p.uniques, p.avgSeconds, p.avgScroll / 100, p.conversions, p.conversionRate, p.sectionCount]),
    ),
    split("Referrers", a.referrers),
    split("Devices", a.devices),
    split("Browsers", a.browsers),
    split("Operating systems", a.operatingSystems),
    table("analytics", "Countries", [c("Country code", "text"), c("Views"), c("Unique visitors"), c("Conversions"), c("Average time", "seconds"), c("Share of views", "percent")], a.geo.countries.map((r) => [r.label, r.views, r.uniques, r.conversions, r.avgSeconds, r.share])),
    table("analytics", "Clicks", [c("Element", "text"), c("Kind", "text"), c("Path", "text"), c("Clicks")], a.clicks.map((r) => [r.label, r.kind, r.path, r.count])),
    table("analytics", "Links off the site", [c("Host", "text"), c("Label", "text"), c("Clicks")], a.outbound.map((r) => [r.host, r.label, r.count])),
  ];
}

// Users and organizations ------------------------------------------------------------------------

export function usersTables(u: UsersPayload, planCounts: Record<string, number>, from: string | null = null): ReportTable[] {
  return [
    headline("users", "Headline figures", [
      fig("Accounts", u.counts.accounts, "count"),
      fig("Suspended", u.counts.suspended, "count"),
      fig("Live devices", u.counts.liveDevices, "count"),
      fig("Cost this month", money(u.counts.monthCostMicros), "money", "This UTC month"),
    ]),
    {
      ...table(
        "users",
        "Plans",
        [c("Plan", "text"), c("Plan id", "text"), c("Accounts"), c("Monthly limit", "money"), c("Daily limit", "money"), c("First build allowance", "money"), c("Lifetime limit", "money")],
        u.plans.map((p) => [p.name, p.id, planCounts[p.id] ?? null, money(p.monthlyLimitMicros), money(p.dailyLimitMicros), money(p.firstBuildLimitMicros), money(p.lifetimeLimitMicros)]),
      ),
      period: "as of now",
    },
    table("users", "Confirmed sign ups by day", [c("Day", "date"), c("Confirmed sign ups")], u.signups.filter((d) => !from || d.date >= from).map((d) => [d.date, d.count]), "Users sign ups by day"),
    table(
      "users",
      `Top accounts by AI spend, ${u.window === "30d" ? "last 30 days" : "all time"}`,
      [c("Account (username)", "text"), c("Plan", "text"), c("Status", "text"), c("Joined", "date"), c("Last seen", "date"), c("Live devices"), c("Chats saved"), c("Memory sent"), c("Tokens moved"), c("AI tokens"), c("AI spend", "money"), c("Shares usage statistics", "text")],
      u.rows.map((r) => [r.username ?? "No username", r.plan, r.status, isoDay(r.createdAt), isoDay(r.lastSeenAt), r.devices, r.chatsSaved, r.memorySent, r.tokensSent, r.aiTokens, money(r.periodCostMicros), r.shareUsage ? "yes" : "no"]),
      "Users top accounts",
    ),
  ];
}

export function organizationsTables(o: OrgsPayload): ReportTable[] {
  return [
    headline("organizations", "Headline figures", [
      fig("Organizations", o.rows.length, "count"),
      fig("Members", sum(o.rows, (r) => r.members), "count"),
      fig("Tokens saved", sum(o.rows, (r) => r.tokensSaved), "count"),
      fig("Memories", sum(o.rows, (r) => r.memories), "count"),
      fig("AI cost", money(sum(o.rows, (r) => r.costMicros)), "money"),
    ]),
    table(
      "organizations",
      "Every organization",
      [c("Organization", "text"), c("Slug", "text"), c("Plan", "text"), c("Members"), c("Tokens saved"), c("Memories"), c("Chats"), c("AI cost", "money"), c("Created", "date")],
      o.rows.map((r) => [r.name, r.slug, r.plan, r.members, r.tokensSaved, r.memories, r.chats, money(r.costMicros), isoDay(r.createdAt)]),
    ),
  ];
}

/** Counts only: how many joined each list, and by day. Never an address. */
export function interestedTables(counts: Record<string, number>, byDay: Record<string, { date: string; count: number }[]>, from: string | null = null): ReportTable[] {
  const lists = Object.keys(counts);
  const days = [...new Set(lists.flatMap((l) => (byDay[l] ?? []).map((d) => d.date)))].filter((d) => !from || d >= from).sort();
  const at = (l: string, d: string) => byDay[l]?.find((x) => x.date === d)?.count ?? 0;
  return [
    headline("interested", "Headline figures", lists.map((l) => fig(`${l[0]!.toUpperCase()}${l.slice(1)} list`, counts[l] ?? 0, "count", "People on the list"))),
    table("interested", "Joined by day", [c("Day", "date"), ...lists.map((l) => c(`${l[0]!.toUpperCase()}${l.slice(1)}`))], days.map((d) => [d, ...lists.map((l) => at(l, d))])),
  ];
}

// Growth -----------------------------------------------------------------------------------------

export function growthTables(g: GrowthPayload): ReportTable[] {
  const s = g.summary;
  const deleted = sum(g.series, (p) => p.deleted);
  const head = headline("growth", "Headline figures", [
    fig("Users", s.usersTotal, "count", `${s.usersAtStart} at the start`),
    fig("Users at the start", s.usersAtStart, "count"),
    fig("New users", s.newUsers, "count"),
    fig("New users, week over week", s.week.growth, "signed", `${s.week.newUsers} vs ${s.week.previous}`),
    fig("User base, week over week", s.week.baseGrowth, "signed", `${s.week.usersWeekAgo} a week ago, ${s.week.usersTotal} now`),
    fig("Month over month", s.lastMonth.growth, "signed", `${isoDay(s.lastMonth.month)?.slice(0, 7) ?? ""}: ${s.lastMonth.newUsers} vs ${s.lastMonth.previous}`),
    fig("This month so far", s.thisMonth.growth, "signed", `${s.thisMonth.newUsers} vs ${s.thisMonth.sameDaysLastMonth} over ${s.thisMonth.days} days`),
    fig("Compound monthly growth", s.compound.rate, "signed", s.compound.rate === null ? "Needs two full months" : `${s.compound.start ?? 0} to ${s.compound.end ?? 0} users over ${s.compound.months} months`),
    fig("Activation rate", s.activation.rate, "percent", `${s.activation.activated} of ${s.activation.eligible} accounts`),
    fig("Deleted accounts", deleted, "count"),
    fig("Invites created", s.invites.created, "count"),
    fig("Invites opened", s.invites.opened, "count"),
    fig("Invite open rate", s.invites.openRate, "percent"),
    fig("Invites redeemed", s.invites.redeemed, "count"),
    fig("Invite redeem rate", s.invites.redeemRate, "percent"),
    fig("Referral links shared", s.referrals.linksShared, "count"),
    fig("Referral link opens", s.referrals.linkOpens, "count"),
    fig("Referral sign ups", s.referrals.signups, "count"),
    fig("Referral sign ups held back", s.referrals.blocked, "count"),
    fig("Qualified", s.referrals.qualified, "count"),
    fig("Rewards paid", s.referrals.rewards, "count"),
    fig("Credit paid", money(s.referrals.creditPaidMicros), "money"),
    fig("Viral coefficient", s.referrals.viral, "ratio"),
    fig("DAU", s.active.dau, "count", s.active.day),
    fig("WAU", s.active.wau, "count"),
    fig("MAU", s.active.mau, "count"),
    fig("DAU/MAU", s.active.dauMau, "percent"),
    fig("Seen today", s.seen.day, "count"),
    fig("Seen this week", s.seen.week, "count"),
    fig("Seen this month", s.seen.month, "count"),
    fig("Chats saved", s.usage.chatsSaved, "count"),
    fig("Memories built", s.usage.memoriesBuilt, "count"),
    fig("Context imports", s.usage.contextImports, "count"),
    fig("Transfers", s.usage.transfers, "count"),
    fig("AI tokens", s.tokens.ai, "count"),
    fig("AI spend", money(s.tokens.aiCostMicros), "money"),
    fig("Tokens saved", s.tokens.saved, "count"),
    fig("Original context tokens", s.tokens.original, "count"),
    fig("Time saved", hours(s.tokens.timeSavedSeconds), "hours"),
    fig("Cost per seen account", money(s.costPerSeen.perSeenMicros), "money", s.costPerSeen.month ? `${s.costPerSeen.month.slice(0, 7)}: ${(money(s.costPerSeen.costMicros) ?? 0).toFixed(2)} USD over ${s.costPerSeen.seen} seen` : ""),
    fig("Average first build cost", money(s.firstBuildCost.avgMicros), "money", `${s.firstBuildCost.accounts} first builds`),
  ]);
  const bucket = g.grain === "day" ? "Day" : g.grain === "week" ? "Week of" : "Month";
  const series = table(
    "growth",
    `Every series by ${g.grain}`,
    [
      c(bucket, "date"),
      c("New users"),
      c("Deleted"),
      c("Users"),
      c("Sign ups by invite"),
      c("Sign ups by referral"),
      c("Sign ups organic"),
      c("Installs"),
      c("Uninstalls"),
      c("DAU"),
      c("WAU"),
      c("MAU"),
      c("Seen"),
      c("Chats saved"),
      c("Memories built"),
      c("Context imports"),
      c("Transfers"),
      c("AI tokens"),
      c("AI spend", "money"),
      c("Tokens saved"),
      c("Original tokens"),
      c("Time saved", "hours"),
      c("Credit paid", "money"),
      c("AI cost per seen account", "money"),
      c("AI cost per active account", "money"),
    ],
    g.series.map((p) => {
      const active = g.grain === "day" ? p.dau : g.grain === "week" ? p.wau : p.mau;
      return [
        p.bucket,
        p.newUsers,
        p.deleted,
        p.usersTotal,
        p.signupsInvite,
        p.signupsReferral,
        p.signupsOrganic,
        p.installs,
        p.uninstalls,
        p.dau,
        p.wau,
        p.mau,
        p.seen,
        p.chatsSaved,
        p.memoriesBuilt,
        p.contextImports,
        p.transfers,
        p.aiTokens,
        money(p.aiCostMicros),
        p.tokensSaved,
        p.originalTokens,
        hours(p.timeSavedSeconds),
        money(p.creditMicros),
        p.seen ? money(p.aiCostMicros / p.seen) : null,
        active ? money(p.aiCostMicros / active) : null,
      ];
    }),
    "Growth series",
  );
  const timingCols = [c("Timing", "text"), c("AI", "text"), c("Runs"), c("Average", "ms"), c("p50", "ms"), c("p90", "ms"), c("Chats"), c("Failures"), c("Failure share", "percent"), c("Memories"), c("Memories a run", "decimal"), c("First builds"), c("Characters a save"), c("Source tokens"), c("Injected tokens"), c("Share of source sent", "percent"), c("Tokens moved")];
  const timingRow = (t: GrowthPayload["timings"][number]): Cell[] => [
    MEASURE_LABEL[t.kind] ?? t.kind,
    t.ai === "all" ? "Every AI" : t.ai,
    t.runs,
    t.avgMs,
    t.p50Ms,
    t.p90Ms,
    t.chats,
    t.failures,
    t.failureShare,
    t.memories,
    t.memoriesPerRun,
    t.firstBuilds,
    t.charsPerRun,
    t.sourceTokens,
    t.injectedTokens,
    t.compression,
    t.tokensMoved,
  ];
  const edges = TIMING_EDGES_MS.map((e, i) => (i === TIMING_EDGES_MS.length - 1 ? `${e} ms or more` : `${e} to ${TIMING_EDGES_MS[i + 1]} ms`));
  return [
    head,
    series,
    table("growth", "Sign ups by source and utm source", [c("Source", "text"), c("utm source", "text"), c("Sign ups")], g.sources.map((r) => [r.source, r.utmSource ?? "None", r.signups])),
    table("growth", "Sign ups by utm source", [c("utm source", "text"), c("Sign ups")], byUtmSource(g.sources).map((r) => [r.utmSource ?? "None", r.signups])),
    table("growth", "Funnel", [c("Step"), c("Name", "text"), c("Count"), c("Share of the step before", "percent"), c("Counted on its own", "text")], g.funnel.map((f) => [f.step, f.label, f.value, f.shareOfPrevious, f.ownCount ? "yes" : "no"])),
    table("growth", "Timings", timingCols, g.timings.map(timingRow)),
    table("growth", "Timing buckets", [c("Timing", "text"), c("AI", "text"), ...edges.map((e) => c(e))], g.timings.map((t) => [MEASURE_LABEL[t.kind] ?? t.kind, t.ai === "all" ? "Every AI" : t.ai, ...TIMING_EDGES_MS.map((_, i) => t.hist[i] ?? 0)])),
    table("growth", "By AI site", [c("AI site", "text"), c("Chats saved"), c("Memory sent"), c("Tokens saved"), c("Chat save p50", "ms"), c("Extract all p50 per chat", "ms")], g.aiBreakdown.map((r) => [r.name, r.chatsSaved, r.memorySent, r.tokensSaved, r.chatSaveP50Ms, r.extractPerChatP50Ms])),
  ];
}

// Retention --------------------------------------------------------------------------------------

export function retentionTables(r: RetentionPayload): ReportTable[] {
  const s = r.summary;
  const of = (a: number, b: number) => `${a} of ${b}`;
  const weeks = Math.max(0, ...r.cohorts.map((x) => Math.max(x.shares.length, x.active.length)));
  return [
    headline("retention", "Headline figures", [
      fig("D1", s.d1.rate, "percent", of(s.d1.kept, s.d1.eligible)),
      fig("D1+", s.d1.rateAfter, "percent", of(s.d1.keptAfter, s.d1.eligible)),
      fig("D7", s.d7.rate, "percent", of(s.d7.kept, s.d7.eligible)),
      fig("D7+", s.d7.rateAfter, "percent", of(s.d7.keptAfter, s.d7.eligible)),
      fig("D30", s.d30.rate, "percent", of(s.d30.kept, s.d30.eligible)),
      fig("D30+", s.d30.rateAfter, "percent", of(s.d30.keptAfter, s.d30.eligible)),
      fig("Installs reported", s.installs.made, "count"),
      fig("Installs that made an account", s.installs.withAccountRate, "percent", of(s.installs.withAccount, s.installs.made)),
      fig("Installs kept 1 day", s.installs.kept1.rate, "percent", of(s.installs.kept1.kept, s.installs.kept1.eligible)),
      fig("Installs kept 7 days", s.installs.kept7.rate, "percent", of(s.installs.kept7.kept, s.installs.kept7.eligible)),
      fig("Installs kept 30 days", s.installs.kept30.rate, "percent", of(s.installs.kept30.kept, s.installs.kept30.eligible)),
      fig("Uninstalls", s.uninstalls.count, "count"),
      fig("Uninstall rate", s.uninstalls.rate, "percent", of(s.uninstalls.count, s.uninstalls.aliveAtStart)),
      fig("Gave a reason", s.uninstalls.count ? s.uninstalls.withReason / s.uninstalls.count : null, "percent", of(s.uninstalls.withReason, s.uninstalls.count)),
      fig("Joined", s.joins, "count"),
      fig("Deleted", s.deleted, "count"),
      fig("Churned", s.churned, "count"),
      fig("Resurrected", s.resurrected, "count"),
      fig("Quick ratio", s.quickRatio, "ratio"),
      fig("Built a first memory", s.firstMemory.share, "percent", of(s.firstMemory.withBuild, s.firstMemory.accounts)),
      fig("Median time to first memory", s.firstMemory.medianHours, "hours"),
      fig("Memory backup on", s.backup.syncShare, "percent", of(s.backup.syncOn, s.backup.live)),
      fig("With a backup file", s.backup.fileShare, "percent", of(s.backup.withFile, s.backup.live)),
      fig("Average account lifetime", s.lifetime.meanDays, "days", `${s.lifetime.goneInactive} gone inactive`),
      fig("Average age of live accounts", s.lifetime.meanAgeDays, "days", `${s.lifetime.live} live accounts`),
    ]),
    table(
      "retention",
      "Weekly cohorts, share active in week N",
      [c("Week of", "date"), c("Accounts"), ...Array.from({ length: weeks }, (_, i) => c(`Week ${i}`, "percent"))],
      r.cohorts.map((x) => [x.cohort, x.size, ...Array.from({ length: weeks }, (_, i) => x.shares[i] ?? null)]),
      "Retention cohorts share",
    ),
    table(
      "retention",
      "Weekly cohorts, accounts active in week N",
      [c("Week of", "date"), c("Accounts"), ...Array.from({ length: weeks }, (_, i) => c(`Week ${i}`))],
      r.cohorts.map((x) => [x.cohort, x.size, ...Array.from({ length: weeks }, (_, i) => x.active[i] ?? null)]),
      "Retention cohorts count",
    ),
    table(
      "retention",
      "Joins and leaves by week",
      [c("Week of", "date"), c("Joined"), c("Deleted"), c("Removed Coere"), c("Went inactive"), c("Resurrected"), c("Net accounts"), c("Net active"), c("Retained users"), c("Uses per retained user", "decimal"), c("Installs"), c("Uninstalls"), c("Installs in place"), c("Uninstall rate", "percent")],
      r.weekly.map((w) => [w.week, w.joins, w.deleted, w.uninstalled, w.wentInactive, w.resurrected, w.netAccounts, w.netActive, w.retainedUsers, w.usesPerRetained, w.installs, w.uninstalls, w.installsAlive, w.uninstallRate]),
      "Retention weekly",
    ),
    table("retention", "Why people removed Coere", [c("Reason", "text"), c("Uninstalls"), c("With a note")], r.reasons.map((x) => [x.label, x.uninstalls, x.withNote]), "Retention reasons"),
  ];
}

// Spending and limits ----------------------------------------------------------------------------

export function spendingTables(cost: CostPayload, from: string | null): ReportTable[] {
  const days = cost.daily.filter((d) => !from || d.date >= from);
  // The chart's lines cover the range the report loaded (30 days, or all time from the first day with spend).
  const models = cost.chart.models;
  const modelDates = [...new Set(models.flatMap((m) => m.points.map((p) => p.date)))].filter((d) => !from || d >= from).sort();
  return [
    headline("spending", "Headline figures", [
      fig("Spent this month", money(cost.monthMicros), "money", `${(money(cost.lastSameDaysMicros) ?? 0).toFixed(2)} USD the same days last month`),
      fig("Today", money(cost.todayMicros), "money", `${(money(cost.yesterdayMicros) ?? 0).toFixed(2)} USD yesterday`),
      fig("Yesterday", money(cost.yesterdayMicros), "money"),
      fig("Last month in full", money(cost.lastMonthMicros), "money"),
      fig("Storage a month", money(cost.storageMonthMicros), "money"),
      fig("Storage held", cost.storageBytes, "bytes"),
      fig("AI calls in the range", cost.total.requests, "count"),
      fig("AI spend in the range", money(cost.total.costMicros), "money"),
    ]),
    table("spending", "Cost per day", [c("Day", "date"), c("AI spend, every model", "money")], days.map((d) => [d.date, money(d.count)]), "Spending per day"),
    table("spending", "Cost per model per day", [c("Day", "date"), ...models.map((m) => c(m.label || "Reservations", "money"))], modelDates.map((d) => [d, ...models.map((m) => money(m.points.find((p) => p.date === d)?.count ?? 0))]), "Spending per model per day"),
    table(
      "spending",
      "By model in full",
      [c("Model", "text"), c("Requests"), c("Input tokens"), c("Output tokens"), c("Cache write tokens"), c("Cache read tokens"), c("Cost", "money")],
      [...cost.byModel.map((m) => [m.model || "Reservations", m.requests, m.inputTokens, m.outputTokens, m.cacheWriteTokens, m.cacheReadTokens, money(m.costMicros)]), ["Total", cost.total.requests, cost.total.inputTokens, cost.total.outputTokens, cost.total.cacheWriteTokens, cost.total.cacheReadTokens, money(cost.total.costMicros)]],
      "Spending by model",
    ),
    { ...table("spending", "Cost per kind of call", [c("Kind", "text"), c("Requests"), c("Input tokens"), c("Output tokens"), c("Cost", "money")], (cost.byKind ?? []).map((k) => [k.label, k.requests, k.inputTokens, k.outputTokens, money(k.costMicros)]), "Spending by kind"), period: `${cost.kindFrom} to the report day` },
    table("spending", "Top spending accounts", [c("Account (username)", "text"), c("Requests"), c("Tokens"), c("Cost", "money")], cost.accounts.map((a) => [a.username ?? "No username", a.requests, a.tokens, money(a.costMicros)]), "Spending top accounts"),
  ];
}

export function limitsTables(l: LimitsPayload): ReportTable[] {
  return [
    headline("limits", "Settings", [
      fig("Monthly ceiling for every account", money(l.ceiling.micros), "money", l.ceiling.stored ? "Saved" : "Not saved, so the default applies"),
      fig("Ceiling enforced", l.ceiling.enforced ? "yes" : "no", "text"),
      fig("Accounts at the ceiling this month", l.ceiling.reached, "count"),
      fig("Accounts past 80% of the ceiling", l.ceiling.near, "count"),
      fig("Accounts", l.accounts, "count"),
      fig("Accounts past their free first build", l.firstBuildsUsed, "count"),
      fig("Accounts with their own monthly limit", l.overrides.monthly, "count"),
      fig("Accounts with their own daily limit", l.overrides.daily, "count"),
      fig("Accounts with their own first build allowance", l.overrides.first_build, "count"),
      fig("Accounts with their own lifetime limit", l.overrides.lifetime, "count"),
    ]),
    table(
      "limits",
      "Plan limits",
      [c("Plan", "text"), c("Plan id", "text"), c("Monthly limit", "money"), c("Daily limit", "money"), c("First build allowance", "money"), c("Lifetime limit", "money")],
      l.plans.map((p) => [p.name, p.id, money(p.monthlyLimitMicros), money(p.dailyLimitMicros), money(p.firstBuildLimitMicros), money(p.lifetimeLimitMicros)]),
    ),
  ];
}

// Security, email and custom ---------------------------------------------------------------------

/** Counts, the daily sign ins and the blocks the page lists. No address of the log's own, no event rows. */
export function securityTables(s: SecurityPayload): ReportTable[] {
  const kinds = Object.entries(s.counts).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  return [
    headline("security", "Headline figures", [
      fig("Security events", kinds.reduce((a, [, n]) => a + n, 0), "count"),
      fig("Live blocks", s.blocks.filter((b) => b.live).length, "count"),
      fig("Blocks that ended in the last 30 days", s.blocks.filter((b) => !b.live).length, "count"),
      fig("Live lifts", s.lifts.length, "count"),
      fig("Tables with Row Level Security off", s.rlsOff.length, "count", s.rlsOff.map((t) => `${t.schema}.${t.name}`).join(", ")),
      fig("Memory views by an admin", s.memoryViews.length, "count"),
    ]),
    table("security", "Events by kind", [c("Kind", "text"), c("Events")], kinds.map(([k, n]) => [k, n])),
    table("security", "Sign ins and failures by day", [c("Day", "date"), c("Sign ins"), c("Failed sign ins"), c("Failed admin sign ins")], s.daily.map((d) => [d.date, d.signIns, d.failures, d.adminFailures]), "Security sign ins by day"),
    { ...table("security", "Blocked addresses", [c("Address or range", "text"), c("Source", "text"), c("Why", "text"), c("Since", "date"), c("Ends", "date"), c("Lifted", "date"), c("Live", "text")], s.blocks.map((b) => [b.target, b.source, b.reason, isoDay(b.createdAt), isoDay(b.expiresAt) ?? "until lifted", isoDay(b.liftedAt), b.live ? "yes" : "no"])), period: "live, and ended in the last 30 days" },
  ];
}

/** Counts only: never an address, never a message row. */
export function emailTables(e: EmailPayload): ReportTable[] {
  const t = e.totals;
  const settled = t.delivered + t.bounced + t.complained + t.failed;
  return [
    headline("email", "Headline figures", [
      fig("Emails", t.all, "count"),
      fig("Delivered", t.delivered, "count"),
      fig("On the way", t.onTheWay, "count"),
      fig("Bounced", t.bounced, "count"),
      fig("Marked as spam", t.complained, "count"),
      fig("Not sent", t.failed, "count"),
      fig("Delivered share", settled ? t.delivered / settled : null, "percent", "Delivered over settled"),
      fig("Sends with", e.setup.mode === "resend" ? "Resend" : e.setup.mode === "sink" ? "a local folder" : "off", "text"),
    ]),
    table("email", "By kind", [c("Kind", "text"), c("Emails"), c("Delivered"), c("Problems")], e.byKind.map((k) => [k.label, k.all, k.delivered, k.problems])),
    table("email", "Emails by day", [c("Day", "date"), c("Emails"), c("Problems")], e.byDay.map((d) => [d.day, d.all, d.problems]), "Email by day"),
  ];
}

/** Invite counts and statuses only: no code, link, name, note or account. */
export function customTables(i: InvitesPayload): ReportTable[] {
  const v = i.invites;
  const byStatus = INVITE_STATUSES.map((s) => [INVITE_STATUS_LABEL[s], v.filter((x) => x.status === s).length] as Cell[]);
  const plans = [...new Set(v.map((x) => x.planId))].sort();
  return [
    headline("custom", "Headline figures", [
      fig("Invites", v.length, "count"),
      fig("Opens", sum(v, (x) => x.opens), "count"),
      fig("Uses", sum(v, (x) => x.uses), "count"),
      fig("Invites with a use left", v.filter((x) => !x.revokedAt && x.uses < x.maxUses && x.status !== "expired").length, "count"),
      fig("Revoked", v.filter((x) => x.revokedAt).length, "count"),
    ]),
    table("custom", "Invites by status", [c("Status", "text"), c("Invites")], byStatus),
    table("custom", "Invites by plan", [c("Plan", "text"), c("Invites"), c("Uses"), c("Opens")], plans.map((p) => [p, v.filter((x) => x.planId === p).length, sum(v.filter((x) => x.planId === p), (x) => x.uses), sum(v.filter((x) => x.planId === p), (x) => x.opens)])),
  ];
}
