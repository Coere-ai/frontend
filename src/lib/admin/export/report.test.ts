import assert from "node:assert/strict";
import { createRequire, register } from "node:module";
import { describe, test } from "node:test";

import { REGISTRY } from "@/admin/metrics/registry";

import { ACTIVITY, ANALYTICS, COST, EMAIL, GROWTH, INTERESTED_BY_DAY, INTERESTED_COUNTS, INVITES, LIMITS, ORGS, RETENTION, SECURITY, STATISTICS, USERS } from "./fixtures";
import { buildReport, captionOf, cellOf, exportFileName, header, plainCell, readExportFormat, readExportScope, type PageBlock, type Report, type ReportTable } from "./report";
import { analyticsTables, customTables, emailTables, growthTables, interestedTables, limitsTables, organizationsTables, retentionTables, securityTables, spendingTables, statisticsTables, usersTables } from "./tables";

// xlsx.ts and pdf.ts are server only; here `server-only` loads as an empty module.
const local = createRequire(`${process.cwd()}/package.json`);
const serverOnly = local.resolve("server-only");
local.cache[serverOnly] = { id: serverOnly, filename: serverOnly, loaded: true, exports: {} } as NodeJS.Module;
register(`data:text/javascript,${encodeURIComponent("export async function resolve(s, c, next) { return s === 'server-only' ? { url: 'data:text/javascript,', shortCircuit: true } : next(s, c); }")}`);

const PERIOD = "2026-11-05 to 2026-12-04";
const BLOCKS: PageBlock[] = [
  { page: "statistics", tables: statisticsTables(STATISTICS, ACTIVITY), period: PERIOD },
  { page: "analytics", tables: analyticsTables(ANALYTICS), period: "the last 30 days to 2026-12-04" },
  { page: "users", tables: usersTables(USERS, { free: 200, ultra: 112 }), period: "as of 2026-12-04" },
  { page: "organizations", tables: organizationsTables(ORGS), period: "as of 2026-12-04" },
  { page: "interested", tables: interestedTables(INTERESTED_COUNTS, INTERESTED_BY_DAY), period: "as of 2026-12-04" },
  { page: "growth", tables: growthTables(GROWTH), period: PERIOD },
  { page: "retention", tables: retentionTables(RETENTION), period: PERIOD },
  { page: "spending", tables: spendingTables(COST, "2026-11-05"), period: PERIOD },
  { page: "limits", tables: limitsTables(LIMITS), period: "as of 2026-12-04" },
  { page: "security", tables: securityTables(SECURITY), period: PERIOD },
  { page: "email", tables: emailTables(EMAIL), period: PERIOD },
  { page: "custom", tables: customTables(INVITES), period: "as of 2026-12-04" },
];
const REPORT: Report = buildReport({ scope: "all", range: "30d", from: "2026-11-05", to: "2026-12-04", generatedAt: "2026-12-04T10:00:00.000Z", blocks: BLOCKS });

const find = (page: string, section: RegExp) => {
  const t = REPORT.tables.find((x) => x.page === page && section.test(x.section));
  assert.ok(t, `no ${page} table matching ${section}`);
  return t;
};
const valueOf = (t: ReportTable, label: string) => {
  const row = t.rows.find((r) => r[0] === label);
  assert.ok(row, `no row ${label} in ${t.sheet}`);
  return plainCell(cellOf(row[1], t.columns[1]!));
};

describe("every page's tables, from fixed reader output", () => {
  test("every page is in the report, with a headline first", () => {
    assert.deepEqual([...new Set(REPORT.tables.map((t) => t.page))], ["statistics", "analytics", "users", "organizations", "interested", "growth", "retention", "spending", "limits", "security", "email", "custom"]);
    for (const p of REPORT.pages) assert.ok(REPORT.tables.find((t) => t.page === p)?.headline, p);
    const names = REPORT.tables.map((t) => t.sheet.toLowerCase());
    assert.equal(new Set(names).size, names.length);
    assert.ok(REPORT.tables.every((t) => t.sheet.length <= 31));
  });

  test("growth: every series a row a bucket, timing buckets, funnel, sources and by AI site", () => {
    const head = find("growth", /^Headline/);
    assert.equal(valueOf(head, "Users"), "312");
    assert.equal(valueOf(head, "New users, week over week"), "+50.0");
    assert.equal(valueOf(head, "Credit paid"), "20.00");
    assert.equal(valueOf(head, "Time saved"), "94.4");
    const series = find("growth", /^Every series/);
    assert.equal(series.rows.length, GROWTH.series.length);
    assert.deepEqual(series.rows[1]!.slice(0, 4), ["2026-12-04", 1, 0, 312]);
    assert.equal(series.columns.length, series.rows[0]!.length);
    const buckets = find("growth", /^Timing buckets/);
    assert.equal(buckets.columns.length, 14);
    assert.deepEqual(buckets.rows[0]!.slice(2), [0, 10, 40, 50, 0, 0, 0, 0, 0, 0, 0, 0]);
    assert.deepEqual(find("growth", /^Sign ups by utm source$/).rows, [["None", 26], ["newsletter", 7]]);
    assert.deepEqual(find("growth", /^Funnel/).rows[2], [5, "Extension connected", 28, 0.8, "no"]);
    assert.deepEqual(find("growth", /^By AI site/).rows, [["ChatGPT", 600, 90, 1_200_000, 900, 1500]]);
  });

  test("retention: the full cohort grid as shares and counts, weekly and reasons, no notes", () => {
    assert.equal(valueOf(find("retention", /^Headline/), "D1"), "25.0");
    const shares = find("retention", /share active/);
    assert.deepEqual(shares.columns.map((c) => c.label), ["Week of", "Accounts", "Week 0", "Week 1", "Week 2"]);
    assert.deepEqual(shares.rows[1], ["2026-11-16", 8, 1, 0.625, null]);
    assert.deepEqual(find("retention", /accounts active/).rows[0], ["2026-11-09", 10, 10, 6, 4]);
    assert.deepEqual(find("retention", /^Joins and leaves/).rows[0]!.slice(0, 6), ["2026-11-30", 9, 1, 2, 3, 1]);
    assert.deepEqual(find("retention", /^Why people/).rows, [["Not useful", 3, 1]]);
  });

  test("the other pages: statistics, analytics, users, organizations, interested, spending, limits, security, email, custom", () => {
    assert.equal(valueOf(find("statistics", /^Headline/), "Confirmed sign ups"), "35");
    assert.deepEqual(find("statistics", /^Trends by day/).rows.map((r) => r[0]), ["2026-12-04"]);
    assert.equal(find("statistics", /^The last year/).rows.length, 2);
    assert.equal(valueOf(find("analytics", /^Headline/), "Unique visitors"), "640");
    assert.equal(valueOf(find("analytics", /^Headline/), "Conversion rate"), "4.0");
    assert.deepEqual(find("users", /^Plans/).rows[1]!.slice(0, 3), ["Ultra", "ultra", 112]);
    assert.equal(find("users", /^Top accounts/).rows[0]![0], "maya_collins");
    assert.equal(valueOf(find("organizations", /^Headline/), "Members"), "7");
    assert.deepEqual(find("interested", /^Joined by day/).rows, [["2026-12-03", 0, 1, 0], ["2026-12-04", 2, 0, 0]]);
    assert.deepEqual(find("spending", /^Cost per day/).rows, [["2026-12-04", 1.75]]);
    assert.deepEqual(find("spending", /^By model/).rows.at(-1)!.slice(0, 2), ["Total", 900]);
    assert.equal(valueOf(find("limits", /^Settings/), "Monthly ceiling for every account"), "10.00");
    assert.deepEqual(find("security", /^Events by kind/).rows[0], ["sign_in", 500]);
    assert.equal(valueOf(find("email", /^Headline/), "Bounced"), "9");
    assert.deepEqual(find("custom", /^Invites by status/).rows.slice(0, 3), [["Created", 1], ["Opened", 0], ["Redeemed", 1]]);
  });

  test("nothing private: no email, invite code, link, invite name or note, no address the security log keeps, no typed notes", () => {
    const all = JSON.stringify(REPORT);
    assert.doesNotMatch(all, /@[a-z0-9-]+\.[a-z]{2,}/i);
    for (const secret of ["SECRETcode", "OTHERcode", "/welcome/", "Julie Moreau", "Theo Park", "met at the fair", "Welcome aboard", "198.51.100.23", "198.51.100.99", "198.51.100.7", "A note a person typed", "Maya Collins"]) assert.ok(!all.includes(secret), secret);
  });
});

describe("the report reads well for a person and an AI", () => {
  test("a key: value summary with the range and key figures", () => {
    const s = Object.fromEntries(REPORT.summary);
    assert.equal(s.range, "30 days");
    assert.equal(s.from, "2026-11-05");
    assert.equal(s.to, "2026-12-04");
    assert.equal(s.users_at_end, "312");
    assert.equal(s.d1_retention_pct, "25.0");
    assert.equal(s.ai_spend_usd, "61.25");
    assert.equal(s.emails_sent, "420");
  });

  test("captions name page, section, period and units; headers carry units; dates are ISO", () => {
    const series = find("growth", /^Every series/);
    assert.match(captionOf(series), /^Growth \/ Every series by day\. Period: 2026-11-05 to 2026-12-04\. 2 rows\. Units in headers: USD, hours\.$/);
    assert.ok(series.columns.map(header).includes("AI spend (USD)"));
    assert.equal(header({ label: "D1", format: "percent" }), "D1 (%)");
    assert.equal(plainCell({ value: 1234567, format: "count" }), "1234567");
    assert.equal(plainCell({ value: "2026-12-04T10:00:00Z", format: "date" }), "2026-12-04");
    assert.equal(plainCell({ value: null, format: "count" }), "n/a");
  });

  test("every registry entry, with its id, is in the definitions", () => {
    assert.equal(REPORT.definitions.length, REGISTRY.length);
    assert.deepEqual(new Set(REPORT.definitions.map((d) => d.id)), new Set(REGISTRY.map((e) => e.id)));
  });

  test("inputs and names", () => {
    assert.equal(readExportScope("spending"), "spending");
    assert.equal(readExportScope("../etc"), "all");
    assert.equal(readExportFormat("xlsx"), "xlsx");
    assert.equal(readExportFormat("csv"), null);
    assert.equal(exportFileName("all", "30d", "2026-12-04T10:00:00Z", "pdf"), "coere-everything-30d-2026-12-04.pdf");
  });
});

describe("the files", () => {
  test("the PDF is real text: extraction finds known figures, every caption and every registry id", async () => {
    const { reportToPdf } = await import("./pdf");
    const buf = await reportToPdf(REPORT);
    assert.equal(buf.subarray(0, 5).toString(), "%PDF-");
    const { extractText, getDocumentProxy } = await import("unpdf");
    const pdf = await getDocumentProxy(new Uint8Array(buf));
    assert.ok(pdf.numPages >= 8, `${pdf.numPages} pages`);
    const { text } = await extractText(pdf, { mergePages: true });
    const flat = text.replace(/\s+/g, " ");
    for (const s of ["users_at_end: 312", "d1_retention_pct: 25.0", "Growth / Every series by day", "Retention / Weekly cohorts, share active in week N", "AI spend (USD)", "2026-12-04", "Fernhill Creative", "maya_collins", "Page: Spending", "Definitions / Every metric"]) assert.ok(flat.includes(s), `missing ${s}`);
    const squeezed = text.replace(/\s+/g, "");
    const missing = REGISTRY.map((e) => e.id).filter((id) => !squeezed.includes(id));
    assert.deepEqual(missing, []);
    assert.doesNotMatch(flat, /@[a-z0-9-]+\.[a-z]{2,}/i);
  });

  test("the spreadsheet parses back with the same content: About first, every table, Definitions last", async () => {
    const { reportToXlsx } = await import("./xlsx");
    const buf = await reportToXlsx(REPORT);
    const ExcelJS = (await import("exceljs")).default;
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as unknown as ArrayBuffer);
    const names = wb.worksheets.map((w) => w.name);
    assert.deepEqual(names, ["About", ...REPORT.tables.map((t) => t.sheet), "Definitions"]);
    const about = wb.getWorksheet("About")!;
    assert.equal(about.getCell("A2").value, "report");
    assert.ok(about.getColumn(1).values.includes("users_at_end"));
    const series = wb.getWorksheet("Growth series")!;
    assert.equal(series.views[0]?.state, "frozen");
    assert.equal(series.getRow(1).font?.bold, true);
    assert.ok(series.getRow(1).values instanceof Array && (series.getRow(1).values as unknown[]).includes("AI spend (USD)"));
    assert.ok(series.getCell("A3").value instanceof Date);
    assert.equal(series.getCell("D3").value, 312);
    const defs = wb.getWorksheet("Definitions")!;
    const ids = new Set(defs.getColumn(1).values.filter((v): v is string => typeof v === "string"));
    assert.deepEqual(REGISTRY.map((e) => e.id).filter((id) => !ids.has(id)), []);
  });
});
