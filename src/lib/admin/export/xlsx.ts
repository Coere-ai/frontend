import "server-only";

import ExcelJS from "exceljs";

import { cellOf, type CellFormat, type Report } from "./report";

/**
 * The report as a real .xlsx (exceljs, MIT): a first About sheet with the
 * range, the time it was made, notes and every definition, then one sheet
 * per table with a bold, frozen header row, number formats and widths that
 * fit. Loaded only by the export route, on the server.
 */

const NUM_FMT: Record<CellFormat, string | undefined> = {
  count: "#,##0",
  decimal: "#,##0.00",
  money: '"$"#,##0.00',
  percent: "0.0%",
  signed: "+0.0%;-0.0%;0.0%",
  ratio: "0.00",
  hours: "#,##0.0",
  days: "#,##0.0",
  ms: "#,##0",
  bytes: "#,##0",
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

export async function reportToXlsx(report: Report): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Coere admin";
  wb.created = new Date(report.generatedAt);

  const about = wb.addWorksheet("About", { views: [{ state: "frozen", ySplit: 1 }], pageSetup: { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
  about.columns = [
    { header: "Item", key: "a", width: 34 },
    { header: "Value", key: "b", width: 44 },
    { header: "Definition", key: "c", width: 80 },
  ];
  about.getRow(1).font = { bold: true };
  about.getRow(1).fill = HEADER_FILL;
  about.addRow(["Report", report.title]);
  about.addRow(["Range", report.from && report.to ? `${report.rangeLabel}: ${report.from} to ${report.to}` : report.rangeLabel]);
  about.addRow(["Generated", report.generatedAt.replace("T", " ").slice(0, 16) + " UTC"]);
  for (const n of report.notes) about.addRow(["Note", n]);
  about.addRow([]);
  const defHead = about.addRow(["Figure", "Page", "Definition"]);
  defHead.font = { bold: true };
  for (const d of report.definitions) about.addRow([d.label, d.page, d.definition]);
  about.getColumn(1).alignment = { vertical: "top" };
  about.getColumn(2).alignment = { vertical: "top" };
  about.getColumn(3).alignment = { wrapText: true, vertical: "top" };

  for (const t of report.tables) {
    const ws = wb.addWorksheet(t.sheet, {
      views: [{ state: "frozen", ySplit: 1 }],
      // Printed, a sheet fits the page's width, landscape when it is wide, with its header on every page.
      pageSetup: { orientation: t.columns.length > 8 ? "landscape" : "portrait", fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: "1:1" },
    });
    ws.columns = t.columns.map((c, i) => {
      const longest = Math.max(c.label.length, ...t.rows.slice(0, 200).map((r) => String(cellOf(r[i] ?? null, c).value ?? "").length));
      return { header: c.label, key: `c${i}`, width: Math.min(60, Math.max(10, longest + 2)) };
    });
    const head = ws.getRow(1);
    head.font = { bold: true };
    head.fill = HEADER_FILL;
    head.alignment = { vertical: "middle" };
    for (const r of t.rows) {
      const cells = t.columns.map((c, i) => cellOf(r[i] ?? null, c));
      const row = ws.addRow(cells.map((c) => (c.format === "date" ? dateOf(c.value) : c.value)));
      cells.forEach((c, i) => {
        const fmt = NUM_FMT[c.format];
        if (fmt && typeof c.value === "number") row.getCell(i + 1).numFmt = fmt;
        if (c.format === "date") row.getCell(i + 1).numFmt = NUM_FMT.date!;
      });
    }
    if (t.rows.length) ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: t.columns.length } };
  }
  const out = await wb.xlsx.writeBuffer();
  return Buffer.from(out as ArrayBuffer);
}
