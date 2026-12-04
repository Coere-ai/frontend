import "server-only";

import ExcelJS from "exceljs";

import { captionOf, cellOf, exportPageLabel, header, type CellFormat, type Report } from "./report";

/**
 * The report as a real .xlsx (exceljs, MIT), with the same content as the
 * PDF: an About sheet first (the summary as key and value, the notes, and
 * a contents list with each sheet's caption), then one sheet a table with
 * a bold, frozen, filterable header row whose labels carry their units,
 * real dates and number formats, and a Definitions sheet last with every
 * registry id. Loaded only by the export route, on the server.
 */

const NUM_FMT: Record<CellFormat, string | undefined> = {
  count: "0",
  decimal: "0.00",
  money: "0.00",
  percent: "0.0%",
  signed: "+0.0%;-0.0%;0.0%",
  ratio: "0.00",
  hours: "0.0",
  days: "0.0",
  ms: "0",
  seconds: "0",
  bytes: "0",
  date: "yyyy-mm-dd",
  text: undefined,
};

const HEADER_FILL: ExcelJS.Fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF1F3F6" } };

/** An ISO day as a date the sheet can sort and filter, at UTC midnight. */
function dateOf(v: unknown): Date | string | null {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}/.test(v)) return (v as string | null) ?? null;
  const d = new Date(`${v.slice(0, 10)}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? v : d;
}

function headRow(ws: ExcelJS.Worksheet): void {
  const head = ws.getRow(1);
  head.font = { bold: true };
  head.fill = HEADER_FILL;
  head.alignment = { vertical: "middle" };
}

export async function reportToXlsx(report: Report): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Coere admin";
  wb.created = new Date(report.generatedAt);
  const page = { orientation: "landscape" as const, fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: "1:1" };

  const about = wb.addWorksheet("About", { views: [{ state: "frozen", ySplit: 1 }], pageSetup: page });
  about.columns = [
    { header: "Key", key: "a", width: 34 },
    { header: "Value", key: "b", width: 50 },
    { header: "Section", key: "c", width: 44 },
    { header: "Caption", key: "d", width: 90 },
  ];
  headRow(about);
  for (const [k, v] of report.summary) about.addRow([k, v]);
  for (const n of report.notes) about.addRow(["note", n]);
  about.addRow([]);
  const contents = about.addRow(["Sheet", "Page", "Section", "Caption"]);
  contents.font = { bold: true };
  for (const t of report.tables) about.addRow([t.sheet, exportPageLabel(t.page), t.section, captionOf(t)]);
  about.addRow(["Definitions", "Every page", "Definitions", `Every metric id with its definition. ${report.definitions.length} rows.`]);
  for (const col of [1, 2, 3]) about.getColumn(col).alignment = { vertical: "top" };
  about.getColumn(4).alignment = { wrapText: true, vertical: "top" };

  for (const t of report.tables) {
    const ws = wb.addWorksheet(t.sheet, { views: [{ state: "frozen", ySplit: 1 }], pageSetup: { ...page, orientation: t.columns.length > 8 ? "landscape" : "portrait" } });
    ws.columns = t.columns.map((c, i) => {
      const longest = Math.max(header(c).length, ...t.rows.slice(0, 300).map((r) => String(cellOf(r[i], c).value ?? "").length));
      return { header: header(c), key: `c${i}`, width: Math.min(60, Math.max(10, longest + 2)) };
    });
    headRow(ws);
    for (const r of t.rows) {
      const cells = t.columns.map((c, i) => cellOf(r[i], c));
      const row = ws.addRow(cells.map((c) => (c.format === "date" ? dateOf(c.value) : c.value)));
      cells.forEach((c, i) => {
        const fmt = NUM_FMT[c.format];
        if (fmt && (typeof c.value === "number" || c.format === "date")) row.getCell(i + 1).numFmt = fmt;
      });
    }
    if (t.rows.length) ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: t.columns.length } };
  }

  const defs = wb.addWorksheet("Definitions", { views: [{ state: "frozen", ySplit: 1 }], pageSetup: page });
  defs.columns = [
    { header: "Metric id", key: "id", width: 44 },
    { header: "Page", key: "page", width: 16 },
    { header: "Kind", key: "kind", width: 10 },
    { header: "Label", key: "label", width: 40 },
    { header: "Definition", key: "def", width: 100 },
  ];
  headRow(defs);
  for (const d of report.definitions) defs.addRow([d.id, d.page, d.kind, d.label, d.definition]);
  defs.getColumn(5).alignment = { wrapText: true, vertical: "top" };
  defs.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: 5 } };

  const out = await wb.xlsx.writeBuffer();
  return Buffer.from(out as ArrayBuffer);
}
