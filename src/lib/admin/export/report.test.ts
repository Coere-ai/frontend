import assert from "node:assert/strict";
import { createRequire, register } from "node:module";
import { describe, test } from "node:test";

import type { GrowthPayload } from "@/lib/admin/growth";
import { toGrowthSummary, toTimings } from "@/lib/admin/growth-rows";
import type { RetentionPayload } from "@/lib/admin/retention";
import { toRetentionSummary } from "@/lib/admin/retention-rows";
import type { ActivityPayload, StatisticsPayload } from "@/lib/admin/types";

import { buildReport, cellOf, exportFileName, formatCell, growthTables, readExportFormat, readExportScope, retentionTables, statisticsTables, type ReportTable } from "./report";

// xlsx.ts and pdf.ts are server only; here `server-only` loads as an empty module.
const local = createRequire(`${process.cwd()}/package.json`);
const serverOnly = local.resolve("server-only");
local.cache[serverOnly] = { id: serverOnly, filename: serverOnly, loaded: true, exports: {} } as NodeJS.Module;
register(`data:text/javascript,${encodeURIComponent("export async function resolve(s, c, next) { return s === 'server-only' ? { url: 'data:text/javascript,', shortCircuit: true } : next(s, c); }")}`);

// Fixed reader output: what the readers answer, already parsed. --------------------------------

const GROWTH: GrowthPayload = {
  range: "30d",
  grain: "day",
  needsMigration: false,
  summary: toGrowthSummary({
    from: "2026-11-05",
    to: "2026-12-04",
    usersTotal: 312,
    usersAtStart: 280,
    newUsers: 35,
    week: { newUsers: 9, previous: 6, growth: 0.5, usersTotal: 312, usersWeekAgo: 303, baseGrowth: 0.0297 },
    lastMonth: { month: "2026-11-01", newUsers: 40, previous: 32, growth: 0.25 },
    thisMonth: { month: "2026-12-01", days: 4, newUsers: 5, sameDaysLastMonth: 4, growth: 0.25 },
    compound: { firstMonth: null, lastMonth: null, months: 1, start: null, end: null, rate: null },
    activation: { eligible: 30, activated: 18, rate: 0.6 },
    invites: { created: 4, opened: 3, redeemed: 2, openRate: 0.75, redeemRate: 0.6667 },
    referrals: { linksShared: 12, linkOpens: 20, signups: 6, blocked: 1, qualified: 4, rewards: 4, creditPaidMicros: 20_000_000, viral: 0.0214 },
    active: { day: "2026-12-04", dau: 40, wau: 120, mau: 210, dauMau: 0.1905 },
    seen: { day: 55, week: 150, month: 240 },
    usage: { chatsSaved: 900, memoriesBuilt: 60, contextImports: 140, transfers: 22 },
    tokens: { ai: 4_200_000, aiCostMicros: 61_250_000, saved: 1_800_000, original: 2_400_000, timeSavedSeconds: 340_000 },
    costPerSeen: { month: "2026-11-01", costMicros: 55_000_000, seen: 230, perSeenMicros: 239_130 },
    firstBuildCost: { accounts: 20, avgMicros: 410_000 },
  }),
  series: [
    { bucket: "2026-12-03", newUsers: 2, deleted: 1, usersTotal: 311, signupsInvite: 1, signupsReferral: 0, signupsOrganic: 1, installs: 3, uninstalls: 0, dau: 38, wau: 118, mau: 209, seen: 50, chatsSaved: 30, memoriesBuilt: 2, contextImports: 5, transfers: 1, aiTokens: 120_000, aiCostMicros: 2_500_000, tokensSaved: 60_000, originalTokens: 80_000, timeSavedSeconds: 7200, creditMicros: 0 },
    { bucket: "2026-12-04", newUsers: 1, deleted: 0, usersTotal: 312, signupsInvite: 0, signupsReferral: 1, signupsOrganic: 0, installs: 1, uninstalls: 1, dau: 40, wau: 120, mau: 210, seen: 55, chatsSaved: 25, memoriesBuilt: 1, contextImports: 4, transfers: 0, aiTokens: 90_000, aiCostMicros: 1_750_000, tokensSaved: 40_000, originalTokens: 52_000, timeSavedSeconds: 5400, creditMicros: 5_000_000 },
  ],
  sources: [
    { source: "organic", utmSource: null, signups: 20 },
    { source: "organic", utmSource: "newsletter", signups: 7 },
    { source: "referral", utmSource: null, signups: 6 },
  ],
  funnel: [
    { step: 1, name: "site_visitors", label: "Site visitors", value: 1200, ownCount: true, shareOfPrevious: null },
    { step: 4, name: "accounts_made", label: "Accounts made", value: 35, ownCount: false, shareOfPrevious: null },
    { step: 5, name: "extension_connected", label: "Extension connected", value: 28, ownCount: false, shareOfPrevious: 0.8 },
  ],
  timings: toTimings([{ kind: "chat_save", ai: "all", runs: 100, units: 100, ms: 120_000, hist: [0, 10, 40, 50, 0, 0, 0, 0, 0, 0, 0, 0], chats: 100, chars: 400_000 }]),
  aiBreakdown: [{ ai: "chatgpt", name: "ChatGPT", chatsSaved: 600, memorySent: 90, tokensSaved: 1_200_000, chatSaveP50Ms: 900, extractPerChatP50Ms: 1500 }],
};

const RETENTION: RetentionPayload = {
  range: "30d",
  weeks: 26,
  needsMigration: false,
  summary: toRetentionSummary({
    from: "2026-11-05",
    to: "2026-12-04",
    accounts: {
      d1: { eligible: 4, kept: 1, keptAfter: 2, rate: 0.25, rateAfter: 0.5 },
      d7: { eligible: 3, kept: 1, keptAfter: 1, rate: 0.3333, rateAfter: 0.3333 },
      d30: { eligible: 0, kept: 0, keptAfter: 0, rate: null, rateAfter: null },
    },
    joins: 35,
    deleted: 2,
    churned: 5,
    resurrected: 1,
    quickRatio: 5.14,
  }),
  cohorts: [
    { cohort: "2026-11-09", size: 10, active: [10, 6, 4], shares: [1, 0.6, 0.4] },
    { cohort: "2026-11-16", size: 8, active: [8, 5], shares: [1, 0.625] },
  ],
  weekly: [{ week: "2026-11-30", joins: 9, deleted: 1, uninstalled: 2, wentInactive: 3, resurrected: 1, netAccounts: 8, netActive: 7, retainedUsers: 40, usesPerRetained: 6.5, installs: 12, uninstalls: 2, installsAlive: 200, uninstallRate: 0.01 }],
  reasons: [{ reason: "not_useful", label: "Not useful", uninstalls: 3, withNote: 1 }],
  notes: [{ at: "2026-12-01T10:00:00Z", reason: "other", label: "Other", note: "A note a person typed." }],
};

const STATISTICS: StatisticsPayload = {
  totals: { accounts: 312, organizations: 6, costMicros: 900_000_000, tokensUsed: 50_000_000, tokensSaved: 9_000_000, memories: 4000, chats: 2500, contextImports: 1400, transfers: 200, extractions: 300, coriChats: 50, actionRuns: 20, storageBytes: 52_428_800 },
  daily: [],
  topAccounts: [{ id: "a", name: "maya_collins", tokensSaved: 400_000 }],
  topOrgs: [{ id: "o", name: "Fernhill Creative", tokensSaved: 1_500_000 }],
} as unknown as StatisticsPayload;

const zero = { accounts: 0, sharing: 0, activeToday: 0, active7d: 0, active30d: 0, signUps: 0, chatsSaved: 0, memorySent: 0, tokensSent: 0, tokensSaved: 0, aiRequests: 0, aiTokens: 0, aiCostMicros: 0 };
const ACTIVITY: ActivityPayload = {
  ready: true,
  range: { key: "30d", days: 30, from: "2026-11-05", to: "2026-12-04", beforeFrom: "2026-10-06", beforeTo: "2026-11-04" },
  tz: "UTC",
  totals: { ...zero, accounts: 312, sharing: 280, activeToday: 41, active7d: 130, active30d: 220, signUps: 35, chatsSaved: 900, aiCostMicros: 61_250_000 },
  before: { ...zero, signUps: 28, chatsSaved: 700, aiCostMicros: 50_000_000 },
  year: [
    { date: "2026-10-01", chatsSaved: 9, memorySent: 1, tokensSent: 10, tokensSaved: 5, uses: 10, activeAccounts: 3, signUps: 1, aiRequests: 4, aiTokens: 100, aiCostMicros: 10_000 },
    { date: "2026-12-04", chatsSaved: 25, memorySent: 4, tokensSent: 900, tokensSaved: 400, uses: 40, activeAccounts: 40, signUps: 1, aiRequests: 30, aiTokens: 90_000, aiCostMicros: 1_750_000 },
  ],
  peak: [],
  breakdown: [{ direction: "in", kind: "chat_save", ai: "claude", uses: 300, tokensSent: 0, tokensSaved: 0 }],
} as unknown as ActivityPayload;

const valueOf = (t: ReportTable, label: string) => {
  const row = t.rows.find((r) => r[0] === label);
  assert.ok(row, `no row ${label} in ${t.sheet}`);
  return cellOf(row[1] ?? null, t.columns[1]!);
};

describe("the sheets, from fixed reader output", () => {
  test("growth: headline, series, sources, funnel, timings and by AI site", () => {
    const [headline, series, sources, funnel, timings, timingsByAi, byAi] = growthTables(GROWTH);
    assert.deepEqual([headline, series, sources, funnel, timings, timingsByAi, byAi].map((t) => t!.sheet), ["Growth headline", "Growth over time", "Sign ups by utm source", "Funnel", "Timings", "Timings by AI", "By AI site"]);
    assert.equal(timingsByAi!.pdf, false);
    assert.equal(headline!.rows.find((r) => r[0] === "Tokens saved")![2], "Of 2,400,000 original");
    assert.equal(headline!.rows.find((r) => r[0] === "Cost per seen account")![2], "2026-11, 230 seen");
    assert.deepEqual(valueOf(headline!, "Users"), { value: 312, format: "count" });
    assert.deepEqual(valueOf(headline!, "New users, week over week"), { value: 0.5, format: "signed" });
    assert.deepEqual(valueOf(headline!, "Credit paid"), { value: 20, format: "money" });
    assert.deepEqual(valueOf(headline!, "Deleted accounts"), { value: 1, format: "count" });
    assert.deepEqual(valueOf(headline!, "Time saved, hours"), { value: 94.44, format: "hours" });
    assert.equal(series!.rows.length, 2);
    assert.equal(series!.columns.length, series!.rows[0]!.length);
    assert.deepEqual(series!.rows[1]!.slice(0, 4), ["2026-12-04", 1, 0, 312]);
    assert.equal(series!.rows[1]![18], 1.75);
    assert.ok(series!.charts!.every((c) => c.ys.every((y) => y < series!.columns.length)));
    assert.deepEqual(sources!.rows, [["None", 26], ["newsletter", 7]]);
    assert.deepEqual(funnel!.rows[2], [5, "Extension connected", 28, 0.8, "No"]);
    assert.equal(timings!.rows[0]![0], "Chat save");
    assert.equal(timings!.rows[0]![2], 100);
    assert.deepEqual(byAi!.rows, [["ChatGPT", 600, 90, 1_200_000, 900, 1500]]);
  });

  test("retention: headline, cohorts padded to the longest, weekly and reasons; no free text notes", () => {
    const tables = retentionTables(RETENTION);
    assert.deepEqual(tables.map((t) => t.sheet), ["Retention headline", "Cohorts", "Joins and leaves", "Uninstall reasons"]);
    assert.deepEqual(valueOf(tables[0]!, "D1"), { value: 0.25, format: "percent" });
    assert.deepEqual(valueOf(tables[0]!, "D30"), { value: null, format: "percent" });
    assert.deepEqual(tables[1]!.columns.map((c) => c.label), ["Week of", "Size", "Week 0", "Week 1", "Week 2"]);
    assert.deepEqual(tables[1]!.rows[1], ["2026-11-16", 8, 1, 0.625, null]);
    assert.deepEqual(tables[2]!.rows[0]!.slice(0, 6), ["2026-11-30", 9, 1, 2, 3, 1]);
    assert.deepEqual(tables[3]!.rows, [["Not useful", 3, 1]]);
    assert.doesNotMatch(JSON.stringify(tables), /A note a person typed/);
  });

  test("statistics: headline with the range before, days in the range only, breakdown and top lists", () => {
    const tables = statisticsTables(STATISTICS, ACTIVITY);
    assert.deepEqual(tables.map((t) => t.sheet), ["Statistics headline", "Statistics by day", "What moved where", "Top accounts", "Top organizations"]);
    assert.deepEqual(valueOf(tables[0]!, "Confirmed sign ups"), { value: 35, format: "count" });
    assert.equal(tables[0]!.rows.find((r) => r[0] === "Confirmed sign ups")![2], "28 the range before");
    assert.deepEqual(valueOf(tables[0]!, "Storage"), { value: 52_428_800, format: "bytes" });
    assert.deepEqual(tables[1]!.rows.map((r) => r[0]), ["2026-12-04"]);
    assert.deepEqual(tables[2]!.rows[0], ["Saved into Coere", "chat_save", "claude", 300, 0, 0]);
    assert.deepEqual(tables[3]!.rows, [["maya_collins", 400_000]]);
  });

  test("the report: every page, unique sheet names, definitions from the registry, no email", () => {
    const r = buildReport({ scope: "all", range: "30d", generatedAt: "2026-12-04T10:00:00.000Z", growth: GROWTH, retention: RETENTION, statistics: STATISTICS, activity: ACTIVITY });
    assert.equal(r.title, "Coere metrics");
    assert.deepEqual([r.from, r.to], ["2026-11-05", "2026-12-04"]);
    const names = r.tables.map((t) => t.sheet.toLowerCase());
    assert.equal(new Set(names).size, names.length);
    assert.ok(r.tables.every((t) => t.sheet.length <= 31));
    assert.ok(r.definitions.length > 40);
    assert.ok(r.definitions.some((d) => d.label === "Time saved" && /238 words a minute/.test(d.definition)));
    assert.ok(new Set(r.definitions.map((d) => d.page)).size === 3);
    assert.doesNotMatch(JSON.stringify(r), /@[a-z0-9-]+\.[a-z]/i);
    const one = buildReport({ scope: "growth", range: "all", generatedAt: "2026-12-04T10:00:00.000Z", growth: { ...GROWTH, needsMigration: true } });
    assert.equal(one.tables.length, 0);
    assert.ok(one.notes.some((n) => /migration 14/.test(n)));
  });

  test("inputs, names and how a value reads", () => {
    assert.equal(readExportScope("growth"), "growth");
    assert.equal(readExportScope("../etc"), "all");
    assert.equal(readExportFormat("xlsx"), "xlsx");
    assert.equal(readExportFormat("csv"), null);
    assert.equal(exportFileName("all", "30d", "2026-12-04T10:00:00Z", "pdf"), "coere-metrics-30d-2026-12-04.pdf");
    assert.equal(formatCell({ value: 0.256, format: "percent" }), "25.6%");
    assert.equal(formatCell({ value: -0.1, format: "signed" }), "-10%");
    assert.equal(formatCell({ value: 1234.5, format: "money" }), "$1,234.50");
    assert.equal(formatCell({ value: 2500, format: "ms" }), "2.5 s");
    assert.equal(formatCell({ value: null, format: "count" }), "-");
    assert.equal(formatCell({ value: 52_428_800, format: "bytes" }), "50 MB");
  });
});

describe("the files open", () => {
  const report = buildReport({ scope: "all", range: "30d", generatedAt: "2026-12-04T10:00:00.000Z", growth: GROWTH, retention: RETENTION, statistics: STATISTICS, activity: ACTIVITY });

  test("the spreadsheet parses back: About first, every sheet, frozen bold headers, number formats", async () => {
    const { reportToXlsx } = await import("./xlsx");
    const buf = await reportToXlsx(report);
    assert.equal(buf.subarray(0, 2).toString(), "PK");
    const ExcelJS = (await import("exceljs")).default;
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as unknown as ArrayBuffer);
    const names = wb.worksheets.map((w) => w.name);
    assert.equal(names[0], "About");
    assert.deepEqual(names.slice(1), report.tables.map((t) => t.sheet));
    const about = wb.getWorksheet("About")!;
    assert.match(String(about.getCell("B3").value), /30 days: 2026-11-05 to 2026-12-04/);
    assert.ok(about.getColumn(3).values.some((v) => typeof v === "string" && /238 words a minute/.test(v)));
    const series = wb.getWorksheet("Growth over time")!;
    assert.equal(series.views[0]?.state, "frozen");
    assert.equal((series.views[0] as { ySplit?: number }).ySplit, 1);
    assert.equal(series.getRow(1).getCell(1).value, "Day");
    assert.equal(series.getRow(1).font?.bold, true);
    assert.ok(series.getCell("A3").value instanceof Date);
    assert.equal(series.getCell("D3").value, 312);
    assert.equal(series.getCell("S3").numFmt, '"$"#,##0.00');
    const headline = wb.getWorksheet("Retention headline")!;
    assert.equal(headline.getCell("B2").value, 0.25);
    assert.equal(headline.getCell("B2").numFmt, "0.0%");
  });

  test("the PDF starts with %PDF, has pages, and names its range", async () => {
    const { reportToPdf } = await import("./pdf");
    const buf = await reportToPdf(report);
    assert.equal(buf.subarray(0, 5).toString(), "%PDF-");
    const text = buf.toString("latin1");
    const pages = (text.match(/\/Type \/Page\b/g) ?? []).length;
    assert.ok(pages >= 4, `${pages} pages`);
    assert.match(text, /\/Title /);
    assert.match(text.slice(-1024), /%%EOF/);
  });
});
