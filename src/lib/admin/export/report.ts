/**
 * The metrics report the admin exports (docs/admin.md 7): one neutral
 * model built from the readers' answers, which the spreadsheet (xlsx.ts)
 * and the PDF (pdf.ts) both draw. Pure, so the tests build every table from
 * fixed reader output. Money is in dollars, shares are fractions (0.25 is
 * 25%), days are ISO dates. No email ever goes in: the readers it takes
 * hold none, and account names are usernames as the pages show them.
 */

import type { ActivityPayload, StatisticsPayload } from "@/lib/admin/types";
import type { GrowthPayload } from "@/lib/admin/growth";
import type { GrowthRange } from "@/lib/admin/growth-range";
import { GROWTH_RANGE_LABEL } from "@/lib/admin/growth-range";
import { byUtmSource, MEASURE_LABEL } from "@/lib/admin/growth-rows";
import type { RetentionPayload } from "@/lib/admin/retention";
import { REGISTRY, pageLabel, type AdminPageId } from "@/admin/metrics/registry";

/** How a value is written: in the sheet as a number format, in the PDF as text. */
export type CellFormat = "count" | "decimal" | "money" | "percent" | "signed" | "ratio" | "hours" | "days" | "ms" | "bytes" | "date" | "text";

export type CellValue = string | number | null;
/** A cell whose format differs from its column's, as in a headline table's Value column. */
export interface TypedCell {
  value: CellValue;
  format: CellFormat;
}
export type Cell = CellValue | TypedCell;

export interface Column {
  label: string;
  format: CellFormat;
}

/** A chart the PDF draws from a table: x is a column index, ys the columns drawn. */
export interface ChartSpec {
  title: string;
  kind: "line" | "bar";
  x: number;
  ys: number[];
}

export interface ReportTable {
  /** The sheet's name: unique, at most 31 characters. */
  sheet: string;
  title: string;
  page: ExportPage;
  /** A headline table: figures as tiles in the PDF. */
  headline?: boolean;
  /** False for a table only the spreadsheet carries, such as each AI's timings. */
  pdf?: boolean;
  columns: Column[];
  rows: Cell[][];
  charts?: ChartSpec[];
}

export interface Report {
  title: string;
  pages: ExportPage[];
  range: GrowthRange;
  rangeLabel: string;
  from: string | null;
  to: string | null;
  generatedAt: string;
  tables: ReportTable[];
  notes: string[];
  definitions: { page: string; label: string; definition: string }[];
}

export const EXPORT_PAGES = ["growth", "retention", "statistics"] as const;
export type ExportPage = (typeof EXPORT_PAGES)[number];
export type ExportScope = ExportPage | "all";

export const readExportScope = (raw: string | null | undefined): ExportScope => (raw === "all" || (EXPORT_PAGES as readonly string[]).includes(raw ?? "") ? (raw as ExportScope) : "all");
export const readExportFormat = (raw: string | null | undefined): "pdf" | "xlsx" | null => (raw === "pdf" || raw === "xlsx" ? raw : null);
export const scopePages = (s: ExportScope): ExportPage[] => (s === "all" ? [...EXPORT_PAGES] : [s]);

/** The file's name: fixed words, the scope, the range and the day. Never taken from a request as typed. */
export function exportFileName(scope: ExportScope, range: GrowthRange, generatedAt: string, ext: "pdf" | "xlsx"): string {
  return `coere-${scope === "all" ? "metrics" : scope}-${range}-${generatedAt.slice(0, 10)}.${ext}`;
}

const typed = (value: CellValue, format: CellFormat): TypedCell => ({ value, format });
const money = (micros: number | null | undefined): number | null => (micros === null || micros === undefined ? null : Math.round(micros) / 1_000_000);
const hours = (seconds: number) => Math.round((seconds / 3600) * 100) / 100;

const HEADLINE_COLUMNS: Column[] = [
  { label: "Figure", format: "text" },
  { label: "Value", format: "text" },
  { label: "Detail", format: "text" },
];
/** A detail line's whole numbers get thousands separators; a date's digits stay as they are. */
const grouped = (s: string) => s.replace(/(?<![-\d.])\d{4,}(?![-\d])/g, (n) => Number(n).toLocaleString("en-US"));
const fig = (label: string, value: CellValue, format: CellFormat, detail = ""): Cell[] => [label, typed(value, format), grouped(detail)];

// Growth ------------------------------------------------------------------------------------------

export function growthTables(g: GrowthPayload): ReportTable[] {
  const s = g.summary;
  const deleted = g.series.reduce((a, p) => a + p.deleted, 0);
  const headline: ReportTable = {
    sheet: "Growth headline",
    title: "Growth: headline figures",
    page: "growth",
    headline: true,
    columns: HEADLINE_COLUMNS,
    rows: [
      fig("Users", s.usersTotal, "count", `${s.usersAtStart} at the start`),
      fig("New users", s.newUsers, "count"),
      fig("New users, week over week", s.week.growth, "signed", `${s.week.newUsers} vs ${s.week.previous}`),
      fig("User base, week over week", s.week.baseGrowth, "signed", `${s.week.usersWeekAgo} a week ago`),
      fig("Month over month", s.lastMonth.growth, "signed", `${s.lastMonth.newUsers} vs ${s.lastMonth.previous}`),
      fig("This month so far", s.thisMonth.growth, "signed", `${s.thisMonth.newUsers} vs ${s.thisMonth.sameDaysLastMonth}`),
      fig("Compound monthly growth", s.compound.rate, "signed", s.compound.rate === null ? "Needs two full months" : `${s.compound.start ?? 0} to ${s.compound.end ?? 0} users`),
      fig("Activation rate", s.activation.rate, "percent", `${s.activation.activated} of ${s.activation.eligible} accounts`),
      fig("Deleted accounts", deleted, "count"),
      fig("Invites created", s.invites.created, "count"),
      fig("Invites opened", s.invites.opened, "count"),
      fig("Invite open rate", s.invites.openRate, "percent"),
      fig("Invites redeemed", s.invites.redeemed, "count"),
      fig("Invite redeem rate", s.invites.redeemRate, "percent"),
      fig("Referral links shared", s.referrals.linksShared, "count"),
      fig("Referral link opens", s.referrals.linkOpens, "count"),
      fig("Referral sign ups", s.referrals.signups, "count", s.referrals.blocked ? `${s.referrals.blocked} held back` : ""),
      fig("Qualified", s.referrals.qualified, "count", `${s.referrals.rewards} rewards paid`),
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
      fig("Tokens saved", s.tokens.saved, "count", `Of ${s.tokens.original} original`),
      fig("Time saved, hours", hours(s.tokens.timeSavedSeconds), "hours"),
      fig("Cost per seen account", money(s.costPerSeen.perSeenMicros), "money", s.costPerSeen.month ? `${s.costPerSeen.month.slice(0, 7)}, ${s.costPerSeen.seen} seen` : ""),
      fig("Average first build cost", money(s.firstBuildCost.avgMicros), "money", `${s.firstBuildCost.accounts} first builds`),
    ],
  };
  const series: ReportTable = {
    sheet: "Growth over time",
    title: `Growth by ${g.grain}`,
    page: "growth",
    columns: [
      { label: g.grain === "day" ? "Day" : g.grain === "week" ? "Week of" : "Month", format: "date" },
      { label: "New users", format: "count" },
      { label: "Deleted", format: "count" },
      { label: "Users", format: "count" },
      { label: "By invite", format: "count" },
      { label: "By referral", format: "count" },
      { label: "Organic", format: "count" },
      { label: "Installs", format: "count" },
      { label: "Uninstalls", format: "count" },
      { label: "DAU", format: "count" },
      { label: "WAU", format: "count" },
      { label: "MAU", format: "count" },
      { label: "Seen", format: "count" },
      { label: "Chats saved", format: "count" },
      { label: "Memories built", format: "count" },
      { label: "Context imports", format: "count" },
      { label: "Transfers", format: "count" },
      { label: "AI tokens", format: "count" },
      { label: "AI spend", format: "money" },
      { label: "Tokens saved", format: "count" },
      { label: "Original tokens", format: "count" },
      { label: "Time saved, hours", format: "hours" },
      { label: "Credit paid", format: "money" },
    ],
    rows: g.series.map((p) => [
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
    ]),
    charts: [
      { title: "Users over time", kind: "line", x: 0, ys: [3] },
      { title: "New users and deleted accounts", kind: "bar", x: 0, ys: [1, 2] },
      { title: "Sign ups by source", kind: "bar", x: 0, ys: [4, 5, 6] },
      { title: "Active over time", kind: "line", x: 0, ys: [9, 10, 11] },
      { title: "Usage over time", kind: "line", x: 0, ys: [13, 14, 15, 16] },
      { title: "Tokens saved", kind: "bar", x: 0, ys: [19] },
    ],
  };
  const sources: ReportTable = {
    sheet: "Sign ups by utm source",
    title: "Sign ups by utm source",
    page: "growth",
    columns: [
      { label: "utm source", format: "text" },
      { label: "Sign ups", format: "count" },
    ],
    rows: byUtmSource(g.sources).map((r) => [r.utmSource ?? "None", r.signups]),
  };
  const funnel: ReportTable = {
    sheet: "Funnel",
    title: "Funnel",
    page: "growth",
    columns: [
      { label: "Step", format: "count" },
      { label: "Name", format: "text" },
      { label: "Count", format: "count" },
      { label: "Share of the step before", format: "percent" },
      { label: "Counted on its own", format: "text" },
    ],
    rows: g.funnel.map((f) => [f.step, f.label, f.value, f.shareOfPrevious, f.ownCount ? "Yes" : "No"]),
  };
  const timingColumns: Column[] = [
      { label: "Timing", format: "text" },
      { label: "AI", format: "text" },
      { label: "Runs", format: "count" },
      { label: "Average, ms", format: "ms" },
      { label: "p50, ms", format: "ms" },
      { label: "p90, ms", format: "ms" },
      { label: "Chats", format: "count" },
      { label: "Failure share", format: "percent" },
      { label: "Memories a run", format: "decimal" },
      { label: "First builds", format: "count" },
      { label: "Characters a save", format: "count" },
      { label: "Share of source sent", format: "percent" },
  ];
  const timingRow = (t: GrowthPayload["timings"][number]): Cell[] => [MEASURE_LABEL[t.kind] ?? t.kind, t.ai === "all" ? "Every AI" : t.ai, t.runs, t.avgMs, t.p50Ms, t.p90Ms, t.chats, t.failureShare, t.memoriesPerRun, t.firstBuilds, t.charsPerRun, t.compression];
  const timings: ReportTable = { sheet: "Timings", title: "Timings, every AI", page: "growth", columns: timingColumns, rows: g.timings.filter((t) => t.ai === "all").map(timingRow) };
  const timingsByAi: ReportTable = { sheet: "Timings by AI", title: "Timings by AI", page: "growth", pdf: false, columns: timingColumns, rows: g.timings.filter((t) => t.ai !== "all").map(timingRow) };
  const byAi: ReportTable = {
    sheet: "By AI site",
    title: "By AI site",
    page: "growth",
    columns: [
      { label: "AI site", format: "text" },
      { label: "Chats saved", format: "count" },
      { label: "Memory sent", format: "count" },
      { label: "Tokens saved", format: "count" },
      { label: "Chat save p50, ms", format: "ms" },
      { label: "Extract all p50, ms", format: "ms" },
    ],
    rows: g.aiBreakdown.map((r) => [r.name, r.chatsSaved, r.memorySent, r.tokensSaved, r.chatSaveP50Ms, r.extractPerChatP50Ms]),
  };
  return [headline, series, sources, funnel, timings, timingsByAi, byAi];
}

// Retention ---------------------------------------------------------------------------------------

export function retentionTables(r: RetentionPayload): ReportTable[] {
  const s = r.summary;
  const kept = (d: { kept: number; eligible: number }) => `${d.kept} of ${d.eligible}`;
  const headline: ReportTable = {
    sheet: "Retention headline",
    title: "Retention: headline figures",
    page: "retention",
    headline: true,
    columns: HEADLINE_COLUMNS,
    rows: [
      fig("D1", s.d1.rate, "percent", kept(s.d1)),
      fig("D1+", s.d1.rateAfter, "percent", `${s.d1.keptAfter} of ${s.d1.eligible}`),
      fig("D7", s.d7.rate, "percent", kept(s.d7)),
      fig("D7+", s.d7.rateAfter, "percent", `${s.d7.keptAfter} of ${s.d7.eligible}`),
      fig("D30", s.d30.rate, "percent", kept(s.d30)),
      fig("D30+", s.d30.rateAfter, "percent", `${s.d30.keptAfter} of ${s.d30.eligible}`),
      fig("Installs that made an account", s.installs.withAccountRate, "percent", `${s.installs.withAccount} of ${s.installs.made}`),
      fig("Installs kept 1 day", s.installs.kept1.rate, "percent", kept(s.installs.kept1)),
      fig("Installs kept 7 days", s.installs.kept7.rate, "percent", kept(s.installs.kept7)),
      fig("Installs kept 30 days", s.installs.kept30.rate, "percent", kept(s.installs.kept30)),
      fig("Uninstall rate", s.uninstalls.rate, "percent", `${s.uninstalls.count} of ${s.uninstalls.aliveAtStart}`),
      fig("Gave a reason", s.uninstalls.count ? s.uninstalls.withReason / s.uninstalls.count : null, "percent", `${s.uninstalls.withReason} of ${s.uninstalls.count}`),
      fig("Joined", s.joins, "count"),
      fig("Deleted", s.deleted, "count"),
      fig("Churned", s.churned, "count"),
      fig("Resurrected", s.resurrected, "count"),
      fig("Quick ratio", s.quickRatio, "ratio"),
      fig("Built a first memory", s.firstMemory.share, "percent", `${s.firstMemory.withBuild} of ${s.firstMemory.accounts}`),
      fig("Median time to first memory, hours", s.firstMemory.medianHours, "hours"),
      fig("Memory backup on", s.backup.syncShare, "percent", `${s.backup.syncOn} of ${s.backup.live}`),
      fig("With a backup file", s.backup.fileShare, "percent", `${s.backup.withFile} of ${s.backup.live}`),
      fig("Average account lifetime, days", s.lifetime.meanDays, "days", `${s.lifetime.goneInactive} gone inactive`),
      fig("Average age of live accounts, days", s.lifetime.meanAgeDays, "days", `${s.lifetime.live} live accounts`),
    ],
  };
  const weeksShown = Math.max(0, ...r.cohorts.map((c) => c.shares.length));
  const cohorts: ReportTable = {
    sheet: "Cohorts",
    title: "Weekly cohorts, share active in week N",
    page: "retention",
    columns: [{ label: "Week of", format: "date" }, { label: "Size", format: "count" }, ...Array.from({ length: weeksShown }, (_, i) => ({ label: `Week ${i}`, format: "percent" as const }))],
    rows: r.cohorts.map((c) => [c.cohort, c.size, ...Array.from({ length: weeksShown }, (_, i) => c.shares[i] ?? null)]),
  };
  const weekly: ReportTable = {
    sheet: "Joins and leaves",
    title: "Joins and leaves by week",
    page: "retention",
    columns: [
      { label: "Week of", format: "date" },
      { label: "Joined", format: "count" },
      { label: "Deleted", format: "count" },
      { label: "Removed Coere", format: "count" },
      { label: "Went inactive", format: "count" },
      { label: "Resurrected", format: "count" },
      { label: "Net accounts", format: "count" },
      { label: "Net active", format: "count" },
      { label: "Retained users", format: "count" },
      { label: "Uses per retained user", format: "decimal" },
      { label: "Installs", format: "count" },
      { label: "Uninstalls", format: "count" },
      { label: "Installs in place", format: "count" },
      { label: "Uninstall rate", format: "percent" },
    ],
    rows: r.weekly.map((w) => [w.week, w.joins, w.deleted, w.uninstalled, w.wentInactive, w.resurrected, w.netAccounts, w.netActive, w.retainedUsers, w.usesPerRetained, w.installs, w.uninstalls, w.installsAlive, w.uninstallRate]),
    charts: [
      { title: "Joins and leaves by week", kind: "bar", x: 0, ys: [1, 2, 3, 4] },
      { title: "Went inactive and resurrected", kind: "line", x: 0, ys: [4, 5] },
      { title: "Usage per retained user", kind: "line", x: 0, ys: [9] },
      { title: "Uninstall rate by week", kind: "line", x: 0, ys: [13] },
    ],
  };
  const reasons: ReportTable = {
    sheet: "Uninstall reasons",
    title: "Why people removed Coere",
    page: "retention",
    columns: [
      { label: "Reason", format: "text" },
      { label: "Uninstalls", format: "count" },
      { label: "With a note", format: "count" },
    ],
    rows: r.reasons.map((x) => [x.label, x.uninstalls, x.withNote]),
  };
  return [headline, cohorts, weekly, reasons];
}

// Statistics --------------------------------------------------------------------------------------

export function statisticsTables(stats: StatisticsPayload, act: ActivityPayload | null): ReportTable[] {
  const t = stats.totals;
  const rows: Cell[][] = [];
  if (act?.ready) {
    const a = act.totals;
    const b = act.before;
    const vs = (n: number) => `${n} the range before`;
    rows.push(
      fig("Accounts", a.accounts, "count", `${a.sharing} sharing`),
      fig("Active today", a.activeToday, "count"),
      fig("Active in 7 days", a.active7d, "count"),
      fig("Active in 30 days", a.active30d, "count"),
      fig("Confirmed sign ups", a.signUps, "count", vs(b.signUps)),
      fig("Chats saved", a.chatsSaved, "count", vs(b.chatsSaved)),
      fig("Memory sent", a.memorySent, "count", vs(b.memorySent)),
      fig("Tokens moved", a.tokensSent, "count", vs(b.tokensSent)),
      fig("AI tokens", a.aiTokens, "count", vs(b.aiTokens)),
      fig("AI spend", money(a.aiCostMicros), "money", `$${(money(b.aiCostMicros) ?? 0).toFixed(2)} the range before`),
    );
  } else {
    rows.push(fig("Accounts", t.accounts, "count"));
  }
  rows.push(
    fig("Organizations", t.organizations, "count"),
    fig("Memories", t.memories, "count", "Held now"),
    fig("Chats in memory", t.chats, "count", "Held now"),
    fig("Storage", t.storageBytes, "bytes", "Held now"),
    fig("Tokens saved", t.tokensSaved, "count", "All time"),
    fig("Context imports", t.contextImports, "count", "All time"),
    fig("Transfers", t.transfers, "count", "All time"),
    fig("Extractions", t.extractions, "count", "All time"),
    fig("Cori chats", t.coriChats, "count", "All time"),
    fig("Actions", t.actionRuns, "count", "All time"),
    fig("AI spend, all time", money(t.costMicros), "money", "All time"),
  );
  const out: ReportTable[] = [{ sheet: "Statistics headline", title: "Statistics: headline figures", page: "statistics", headline: true, columns: HEADLINE_COLUMNS, rows }];
  if (act?.ready) {
    const days = act.year.filter((d) => d.date >= act.range.from && d.date <= act.range.to);
    out.push({
      sheet: "Statistics by day",
      title: "Activity by day",
      page: "statistics",
      columns: [
        { label: "Day", format: "date" },
        { label: "Chats saved", format: "count" },
        { label: "Memory sent", format: "count" },
        { label: "Tokens moved", format: "count" },
        { label: "Tokens saved", format: "count" },
        { label: "Feature uses", format: "count" },
        { label: "Active accounts", format: "count" },
        { label: "Confirmed sign ups", format: "count" },
        { label: "AI calls", format: "count" },
        { label: "AI tokens", format: "count" },
        { label: "AI spend", format: "money" },
      ],
      rows: days.map((d) => [d.date, d.chatsSaved, d.memorySent, d.tokensSent, d.tokensSaved, d.uses, d.activeAccounts, d.signUps, d.aiRequests, d.aiTokens, money(d.aiCostMicros)]),
      charts: [
        { title: "Active accounts by day", kind: "line", x: 0, ys: [6] },
        { title: "Chats saved and memory sent", kind: "bar", x: 0, ys: [1, 2] },
        { title: "AI spend by day", kind: "bar", x: 0, ys: [10] },
      ],
    });
    out.push({
      sheet: "What moved where",
      title: "What moved where",
      page: "statistics",
      columns: [
        { label: "Direction", format: "text" },
        { label: "Feature", format: "text" },
        { label: "AI", format: "text" },
        { label: "Uses", format: "count" },
        { label: "Tokens sent", format: "count" },
        { label: "Tokens saved", format: "count" },
      ],
      rows: act.breakdown.map((r) => [r.direction === "in" ? "Saved into Coere" : r.direction === "out" ? "Sent into a chat" : "Other", r.kind, r.ai || "None", r.uses, r.tokensSent, r.tokensSaved]),
    });
  }
  out.push({
    sheet: "Top accounts",
    title: "Top accounts by tokens saved",
    page: "statistics",
    columns: [
      { label: "Account", format: "text" },
      { label: "Tokens saved", format: "count" },
    ],
    rows: stats.topAccounts.map((r) => [r.name, r.tokensSaved]),
  });
  out.push({
    sheet: "Top organizations",
    title: "Top organizations by tokens saved",
    page: "statistics",
    columns: [
      { label: "Organization", format: "text" },
      { label: "Tokens saved", format: "count" },
    ],
    rows: stats.topOrgs.map((r) => [r.name, r.tokensSaved]),
  });
  return out;
}

// The report --------------------------------------------------------------------------------------

export interface ReportInput {
  scope: ExportScope;
  range: GrowthRange;
  generatedAt: string;
  growth?: GrowthPayload | null;
  retention?: RetentionPayload | null;
  statistics?: StatisticsPayload | null;
  activity?: ActivityPayload | null;
}

/** Every definition of the pages in the report, from the shared registry, in its order. */
export function definitionsFor(pages: readonly ExportPage[]): Report["definitions"] {
  return REGISTRY.filter((e) => (pages as readonly string[]).includes(e.page) && e.kind !== "action" && e.kind !== "page").map((e) => ({
    page: pageLabel(e.page as AdminPageId),
    label: e.label,
    definition: e.definition,
  }));
}

export function buildReport(i: ReportInput): Report {
  const pages = scopePages(i.scope);
  const tables: ReportTable[] = [];
  const notes: string[] = [];
  let from: string | null = null;
  let to: string | null = null;
  for (const p of pages) {
    if (p === "statistics" && i.statistics) {
      tables.push(...statisticsTables(i.statistics, i.activity ?? null));
      if (i.range === "all") notes.push("Statistics has no all time range; its activity figures are the last 12 months.");
      if (i.activity && !i.activity.ready) notes.push("Statistics' activity figures need migration 20261126100000_activity.");
    }
    if (p === "growth" && i.growth) {
      if (i.growth.needsMigration) notes.push("Growth needs migration 14.");
      else tables.push(...growthTables(i.growth));
      from ??= i.growth.summary.from || null;
      to ??= i.growth.summary.to || null;
    }
    if (p === "retention" && i.retention) {
      if (i.retention.needsMigration) notes.push("Retention needs migration 14.");
      else tables.push(...retentionTables(i.retention));
      from ??= i.retention.summary.from || null;
      to ??= i.retention.summary.to || null;
    }
  }
  if (!from && i.activity?.ready) {
    from = i.activity.range.from;
    to = i.activity.range.to;
  }
  notes.push("Days and weeks are UTC. Money is US dollars.");
  return {
    title: i.scope === "all" ? "Coere metrics" : `Coere ${pageLabel(i.scope)}`,
    pages,
    range: i.range,
    rangeLabel: GROWTH_RANGE_LABEL[i.range],
    from,
    to,
    generatedAt: i.generatedAt,
    tables: uniqueSheets(tables),
    notes,
    definitions: definitionsFor(pages),
  };
}

/** Sheet names are unique and at most 31 characters, as Excel needs. */
function uniqueSheets(tables: ReportTable[]): ReportTable[] {
  const seen = new Set<string>();
  return tables.map((t) => {
    let name = t.sheet.replace(/[\\/?*[\]:]/g, " ").slice(0, 31);
    for (let n = 2; seen.has(name.toLowerCase()); n++) name = `${t.sheet.slice(0, 27)} ${n}`;
    seen.add(name.toLowerCase());
    return { ...t, sheet: name };
  });
}

// Writing values as text, for the PDF -------------------------------------------------------------

export const cellOf = (c: Cell, column: Column): TypedCell => (c !== null && typeof c === "object" ? c : { value: c, format: column.format });

export function formatCell(c: TypedCell): string {
  const v = c.value;
  if (v === null || v === undefined || v === "") return "-";
  if (typeof v === "string") return v;
  if (!Number.isFinite(v)) return "-";
  switch (c.format) {
    case "money":
      return `$${v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    case "percent":
      return `${(Math.round(v * 1000) / 10).toLocaleString("en-US")}%`;
    case "signed": {
      const p = Math.round(v * 1000) / 10;
      return `${p > 0 ? "+" : ""}${p.toLocaleString("en-US")}%`;
    }
    case "ratio":
    case "decimal":
      return (Math.round(v * 100) / 100).toLocaleString("en-US");
    case "hours":
    case "days":
      return (Math.round(v * 10) / 10).toLocaleString("en-US");
    case "ms":
      return v >= 1000 ? `${(Math.round(v / 100) / 10).toLocaleString("en-US")} s` : `${Math.round(v)} ms`;
    case "bytes": {
      const units = ["B", "KB", "MB", "GB", "TB"];
      let x = v;
      let i = 0;
      while (x >= 1024 && i < units.length - 1) {
        x /= 1024;
        i++;
      }
      return `${i === 0 ? Math.round(x) : Math.round(x * 10) / 10} ${units[i]}`;
    }
    default:
      return Math.round(v).toLocaleString("en-US");
  }
}
