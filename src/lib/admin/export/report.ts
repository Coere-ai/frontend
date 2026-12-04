/**
 * The metrics report the admin exports (docs/admin.md 7): one neutral
 * model built from the readers' answers, which the spreadsheet (xlsx.ts)
 * and the PDF (pdf.ts) both draw. It is written to be read by a person and
 * by an AI alike: every figure every admin page shows for the range, every
 * chart as its full table, ISO dates, plain numbers with the unit in the
 * header, a caption on every table, a short key: value summary first and
 * every definition last.
 *
 * Pure, so the tests build every table from fixed reader output. Money is
 * US dollars, shares are fractions (0.25 is 25%; the PDF writes 25.0 under
 * a "%" header), days are ISO dates. Never an email, an invite code or
 * link, an IP address the pages do not show, or a note a person typed.
 */

import { REGISTRY, pageLabel, type AdminPageId } from "@/admin/metrics/registry";
import { GROWTH_RANGE_LABEL, type GrowthRange } from "@/lib/admin/growth-range";

/** How a value is kept: in the sheet as a number format, in the PDF as plain text. */
export type CellFormat = "count" | "decimal" | "money" | "percent" | "signed" | "ratio" | "hours" | "days" | "ms" | "seconds" | "bytes" | "date" | "text";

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

export interface ReportTable {
  /** The sheet's name: unique, at most 31 characters. */
  sheet: string;
  page: ExportPage;
  /** The section on the page, as the page titles it. */
  section: string;
  /** What period the table covers, in words with ISO dates, set by buildReport. */
  period?: string;
  /** A headline table: Figure, Value, Unit and Detail, one figure a row. */
  headline?: boolean;
  columns: Column[];
  rows: Cell[][];
}

export interface Report {
  title: string;
  scope: ExportScope;
  pages: ExportPage[];
  range: GrowthRange;
  rangeLabel: string;
  from: string | null;
  to: string;
  generatedAt: string;
  /** The machine readable block at the top: key, value. */
  summary: [string, string][];
  notes: string[];
  tables: ReportTable[];
  definitions: { id: string; page: string; kind: string; label: string; definition: string }[];
}

export const EXPORT_PAGES = ["statistics", "analytics", "users", "organizations", "interested", "growth", "retention", "spending", "limits", "security", "email", "custom"] as const;
export type ExportPage = (typeof EXPORT_PAGES)[number];
export type ExportScope = ExportPage | "all";

export const readExportScope = (raw: string | null | undefined): ExportScope => (raw === "all" || (EXPORT_PAGES as readonly string[]).includes(raw ?? "") ? (raw as ExportScope) : "all");
export const readExportFormat = (raw: string | null | undefined): "pdf" | "xlsx" | null => (raw === "pdf" || raw === "xlsx" ? raw : null);
export const scopePages = (s: ExportScope): ExportPage[] => (s === "all" ? [...EXPORT_PAGES] : [s]);
export const exportPageLabel = (p: ExportPage): string => pageLabel(p as AdminPageId);

/** The file's name: fixed words, the scope, the range and the day. Never taken from a request as typed. */
export function exportFileName(scope: ExportScope, range: GrowthRange, generatedAt: string, ext: "pdf" | "xlsx"): string {
  return `coere-${scope === "all" ? "everything" : scope}-${range}-${generatedAt.slice(0, 10)}.${ext}`;
}

// Cells ------------------------------------------------------------------------------------------

export const typed = (value: CellValue, format: CellFormat): TypedCell => ({ value, format });
export const money = (micros: number | null | undefined): number | null => (micros === null || micros === undefined || !Number.isFinite(micros) ? null : Math.round(micros) / 1_000_000);
export const hours = (seconds: number | null | undefined): number | null => (seconds === null || seconds === undefined ? null : Math.round((seconds / 3600) * 100) / 100);
export const isoDay = (v: string | null | undefined): string | null => (v ? v.slice(0, 10) : null);

/** The unit a format is measured in, as headers and the Unit column name it. */
export function unitOf(f: CellFormat): string {
  switch (f) {
    case "money":
      return "USD";
    case "percent":
    case "signed":
      return "%";
    case "ms":
      return "ms";
    case "seconds":
      return "seconds";
    case "hours":
      return "hours";
    case "days":
      return "days";
    case "bytes":
      return "bytes";
    case "date":
      return "ISO date";
    case "count":
      return "count";
    case "ratio":
      return "ratio";
    default:
      return "";
  }
}

/** A column's header with its unit: "AI spend (USD)", "D1 (%)". Counts, text and dates go bare. */
export function header(c: Column): string {
  const u = unitOf(c.format);
  return u && !["count", "ISO date", ""].includes(u) ? `${c.label} (${u})` : c.label;
}

export const cellOf = (c: Cell | undefined, column: Column): TypedCell => (c !== null && c !== undefined && typeof c === "object" ? c : { value: c ?? null, format: column.format });

/**
 * A value as plain text for the PDF: no thousands separators and no unit
 * (the header has it). Shares as percent to one place, money to the cent.
 */
export function plainCell(c: TypedCell): string {
  const v = c.value;
  if (v === "") return "";
  if (v === null || v === undefined) return "n/a";
  if (typeof v === "string") return c.format === "date" ? v.slice(0, 10) : v;
  if (!Number.isFinite(v)) return "n/a";
  switch (c.format) {
    case "money":
      return v.toFixed(2);
    case "percent":
      return (Math.round(v * 1000) / 10).toFixed(1);
    case "signed": {
      const p = Math.round(v * 1000) / 10;
      return `${p > 0 ? "+" : ""}${p.toFixed(1)}`;
    }
    case "ratio":
    case "decimal":
      return (Math.round(v * 100) / 100).toString();
    case "hours":
    case "days":
      return (Math.round(v * 10) / 10).toString();
    default:
      return Math.round(v).toString();
  }
}

/** A detail line's whole numbers get thousands separators for reading; a date's digits stay as they are. */
const grouped = (s: string) => s.replace(/(?<![-\d.])\d{4,}(?![-\d])/g, (n) => Number(n).toLocaleString("en-US"));

export const HEADLINE_COLUMNS: Column[] = [
  { label: "Figure", format: "text" },
  { label: "Value", format: "text" },
  { label: "Unit", format: "text" },
  { label: "Detail", format: "text" },
];

/** One headline figure: its label, its value, its unit (from the format) and a few words of detail. */
export const fig = (label: string, value: CellValue, format: CellFormat, detail = ""): Cell[] => [label, typed(value, format), unitOf(format), grouped(detail)];

export function headline(page: ExportPage, section: string, rows: Cell[][]): ReportTable {
  return { sheet: `${exportPageLabel(page)} headline`, page, section, headline: true, columns: HEADLINE_COLUMNS, rows };
}

export function table(page: ExportPage, section: string, columns: Column[], rows: Cell[][], sheet?: string): ReportTable {
  return { sheet: sheet ?? `${exportPageLabel(page)} ${section}`, page, section, columns, rows };
}

// The report -------------------------------------------------------------------------------------

/** Each page's tables, already built, with the period it covers and any notes. */
export interface PageBlock {
  page: ExportPage;
  tables: ReportTable[];
  /** The period in words, such as "2026-11-05 to 2026-12-04" or "as of 2026-12-04". */
  period: string;
  notes?: string[];
}

/** Every registry entry: the ids Spotlight and the assistant use, with each definition. */
export function allDefinitions(): Report["definitions"] {
  return REGISTRY.map((e) => ({ id: e.id, page: pageLabel(e.page), kind: e.kind, label: e.label, definition: e.definition }));
}

/** The summary's figures: a short list of the ones people ask for first, found in the headline tables by page and label. */
const SUMMARY: [ExportPage, string, string][] = [
  ["statistics", "Accounts", "accounts"],
  ["statistics", "Active in 30 days", "active_30_days"],
  ["growth", "Users", "users_at_end"],
  ["growth", "New users", "new_users"],
  ["growth", "Month over month", "month_over_month_new_users"],
  ["growth", "DAU", "dau"],
  ["growth", "WAU", "wau"],
  ["growth", "MAU", "mau"],
  ["growth", "DAU/MAU", "dau_over_mau"],
  ["growth", "Activation rate", "activation_rate"],
  ["growth", "AI spend", "ai_spend"],
  ["growth", "Tokens saved", "tokens_saved"],
  ["growth", "Time saved", "time_saved"],
  ["retention", "D1", "d1_retention"],
  ["retention", "D7", "d7_retention"],
  ["retention", "D30", "d30_retention"],
  ["retention", "Uninstall rate", "uninstall_rate"],
  ["spending", "Spent this month", "spent_this_month"],
  ["analytics", "Unique visitors", "site_unique_visitors"],
  ["email", "Emails", "emails_sent"],
  ["custom", "Invites", "invites"],
];

function summaryOf(r: Omit<Report, "summary">): [string, string][] {
  const out: [string, string][] = [
    ["report", r.title],
    ["scope", r.scope === "all" ? "every admin page" : r.scope],
    ["range", r.rangeLabel],
    ["from", r.from ?? "the first account"],
    ["to", r.to],
    ["generated_at", r.generatedAt],
    ["time_zone", "UTC"],
    ["currency", "USD"],
    ["pages", r.pages.join(", ")],
    ["tables", String(r.tables.length)],
  ];
  for (const [page, label, key] of SUMMARY) {
    const t = r.tables.find((x) => x.page === page && x.headline);
    const row = t?.rows.find((x) => x[0] === label);
    if (!t || !row) continue;
    const c = cellOf(row[1], t.columns[1]!);
    const unit = unitOf(c.format);
    out.push([`${key}${unit && unit !== "count" && unit !== "ISO date" ? `_${unit === "%" ? "pct" : unit.toLowerCase()}` : ""}`, plainCell(c)]);
  }
  return out;
}

export interface ReportInput {
  scope: ExportScope;
  range: GrowthRange;
  from: string | null;
  to: string;
  generatedAt: string;
  blocks: PageBlock[];
  notes?: string[];
}

export function buildReport(i: ReportInput): Report {
  const pages = scopePages(i.scope);
  const blocks = pages.map((p) => i.blocks.find((b) => b.page === p)).filter((b): b is PageBlock => !!b);
  const tables = uniqueSheets(blocks.flatMap((b) => b.tables.map((t) => ({ ...t, period: t.period ?? b.period }))));
  const notes = [...(i.notes ?? []), ...blocks.flatMap((b) => b.notes ?? []), "Days and weeks are UTC. Money is US dollars. Shares are percent in the PDF and percent formatted fractions in the spreadsheet."];
  const base = {
    title: i.scope === "all" ? "Coere admin metrics, every page" : `Coere admin metrics, ${exportPageLabel(i.scope)}`,
    scope: i.scope,
    pages,
    range: i.range,
    rangeLabel: GROWTH_RANGE_LABEL[i.range],
    from: i.from,
    to: i.to,
    generatedAt: i.generatedAt,
    notes,
    tables,
    definitions: allDefinitions(),
  };
  return { ...base, summary: summaryOf(base) };
}

/** A table's caption: page, section, period and units, so a table read alone still says what it is. */
export function captionOf(t: ReportTable): string {
  const units = [...new Set(t.columns.map((c) => unitOf(c.format)).filter((u) => u && u !== "count" && u !== "ISO date"))];
  return `${exportPageLabel(t.page)} / ${t.section}. Period: ${t.period ?? "as of the report"}. ${t.rows.length} ${t.rows.length === 1 ? "row" : "rows"}.${t.headline ? " Each value's unit is in the Unit column." : units.length ? ` Units in headers: ${units.join(", ")}.` : ""}`;
}

/** Sheet names are unique and at most 31 characters, as Excel needs. */
function uniqueSheets(tables: ReportTable[]): ReportTable[] {
  const seen = new Set<string>();
  return tables.map((t) => {
    const clean = t.sheet.replace(/[\\/?*[\]:]/g, " ");
    let name = clean.slice(0, 31);
    for (let n = 2; seen.has(name.toLowerCase()); n++) name = `${clean.slice(0, 27)} ${n}`;
    seen.add(name.toLowerCase());
    return { ...t, sheet: name };
  });
}
