import "server-only";

import PDFDocument from "pdfkit";

import { captionOf, cellOf, exportPageLabel, header, plainCell, type Report, type ReportTable } from "./report";

/**
 * The report as a PDF of data (pdfkit, MIT), drawn on the server and meant
 * to be read by a person or handed to an AI: real text throughout, never a
 * picture of a table. The Coere wordmark and the range; a key: value
 * summary; the notes and contents; then each page under its own heading,
 * each table under "Page / Section" with a caption naming the period, the
 * row count and the units, every row in full. A table wider than the page
 * is split into parts that each repeat its first column. Plain numbers, ISO
 * dates, units in the headers. The definitions, with every metric id, end
 * it. A4 landscape, in the PDF's own Helvetica, so nothing is fetched.
 */

const PAGE = { w: 841.89, h: 595.28 };
const M = 36;
const W = PAGE.w - M * 2;
const BOTTOM = PAGE.h - M - 14;

const INK = "#111318";
const MUTED = "#5f6673";
const SOFT = "#9aa1ad";
const RULE = "#e3e6eb";
const BAND = "#f6f7f9";
const BRAND = "#2f5bea";

const SIZE = 7.2;
const PAD = 3;

type Doc = PDFKit.PDFDocument;

class Writer {
  y = M;
  constructor(readonly doc: Doc) {}

  newPage(): void {
    this.doc.addPage();
    this.y = M;
  }

  room(space: number): void {
    if (this.y + space > BOTTOM) this.newPage();
  }

  text(s: string, o: { size?: number; font?: string; color?: string; width?: number; gap?: number; x?: number } = {}): void {
    const d = this.doc;
    d.font(o.font ?? "Helvetica").fontSize(o.size ?? 8.5).fillColor(o.color ?? INK);
    const width = o.width ?? W;
    const h = d.heightOfString(s, { width });
    this.room(h);
    d.text(s, o.x ?? M, this.y, { width });
    this.y += h + (o.gap ?? 3);
  }
}

function header1(w: Writer, r: Report): void {
  const d = w.doc;
  d.font("Helvetica-Bold").fontSize(22).fillColor(INK).text("Coere", M, w.y, { lineBreak: false });
  const word = d.widthOfString("Coere");
  d.circle(M + word + 4, w.y + 18, 2.7).fill(BRAND);
  d.font("Helvetica").fontSize(8.5).fillColor(MUTED).text("Admin metrics report", M, w.y + 8, { width: W, align: "right" });
  w.y += 34;
  w.text(r.title, { size: 15, font: "Helvetica-Bold", gap: 2 });
  w.text(`Range: ${r.rangeLabel}, ${r.from ?? "the first account"} to ${r.to}. Generated ${r.generatedAt} (UTC).`, { color: MUTED, gap: 10 });
}

function heading(w: Writer, s: string, size: number, gap = 5): void {
  w.room(size * 3.5);
  w.text(s, { size, font: "Helvetica-Bold", gap });
}

function summary(w: Writer, r: Report): void {
  heading(w, "Summary", 12);
  w.text("Machine readable block: one key: value pair a line. Units are in the key (pct is percent, usd is US dollars).", { size: 7.5, color: MUTED, gap: 4 });
  for (const [k, v] of r.summary) w.text(`${k}: ${v}`, { font: "Courier", size: 8, gap: 0.5 });
  w.y += 8;
  heading(w, "Notes", 10, 3);
  for (const n of r.notes) w.text(`- ${n}`, { size: 8, color: MUTED, gap: 1 });
  w.y += 8;
  heading(w, "Contents", 10, 3);
  for (const p of r.pages) {
    const tables = r.tables.filter((t) => t.page === p);
    if (tables.length) w.text(`${exportPageLabel(p)}: ${tables.map((t) => `${t.section} (${t.rows.length} ${t.rows.length === 1 ? "row" : "rows"})`).join("; ")}.`, { size: 8, gap: 2 });
  }
  w.text(`Definitions: every metric id with its definition (${r.definitions.length} rows).`, { size: 8, gap: 2 });
}

/** The columns' widths from their content, header included, each between a floor and a cap. */
function widths(doc: Doc, heads: string[], rows: string[][]): number[] {
  doc.font("Helvetica").fontSize(SIZE);
  return heads.map((h, i) => {
    const cells = rows.slice(0, 400).map((r) => doc.widthOfString(r[i] ?? ""));
    doc.font("Helvetica-Bold");
    const hw = Math.min(doc.widthOfString(h), 110);
    doc.font("Helvetica");
    return Math.min(240, Math.max(36, hw, ...cells) + PAD * 2 + 1);
  });
}

/** Splits the columns into parts that fit the page's width, each starting with the first column. */
function parts(ws: number[]): number[][] {
  const out: number[][] = [];
  let cur = [0];
  let used = ws[0]!;
  for (let i = 1; i < ws.length; i++) {
    if (used + ws[i]! > W && cur.length > 1) {
      out.push(cur);
      cur = [0];
      used = ws[0]!;
    }
    cur.push(i);
    used += ws[i]!;
  }
  out.push(cur);
  return out;
}

function drawTable(w: Writer, heads: string[], rows: string[][], numeric: boolean[], caption: string, title: string): void {
  const d = w.doc;
  const all = widths(d, heads, rows);
  const split = parts(all);
  split.forEach((cols, pi) => {
    const sum = cols.reduce((a, i) => a + all[i]!, 0);
    // A text column at the end takes the room left, so wrapped text has space; numbers keep their width.
    const stretch = !numeric[cols.at(-1)!];
    const ws = cols.map((i, k) => all[i]! + (stretch && k === cols.length - 1 ? Math.max(0, W - sum) : 0));
    const tableW = ws.reduce((a, b) => a + b, 0);
    heading(w, split.length > 1 ? `${title} (part ${pi + 1} of ${split.length})` : title, 10, 2);
    w.text(split.length > 1 ? `${caption} This part: ${cols.map((i) => heads[i]).join(", ")}.` : caption, { size: 7.5, color: MUTED, gap: 4 });
    const headH = () => {
      d.font("Helvetica-Bold").fontSize(SIZE);
      return Math.max(...cols.map((i, k) => d.heightOfString(heads[i]!, { width: ws[k]! - PAD * 2 }))) + PAD * 2;
    };
    const drawHead = () => {
      const h = headH();
      w.room(h + 14);
      let x = M;
      d.rect(M, w.y, tableW, h).fillColor(BAND).fill();
      cols.forEach((i, k) => {
        d.font("Helvetica-Bold").fontSize(SIZE).fillColor(INK).text(heads[i]!, x + PAD, w.y + PAD, { width: ws[k]! - PAD * 2, align: numeric[i] ? "right" : "left" });
        x += ws[k]!;
      });
      w.y += h;
      d.moveTo(M, w.y).lineTo(M + tableW, w.y).lineWidth(0.6).strokeColor(SOFT).stroke();
    };
    drawHead();
    if (!rows.length) {
      w.text("No rows in this period.", { size: SIZE, color: MUTED, gap: 10 });
      return;
    }
    for (const r of rows) {
      d.font("Helvetica").fontSize(SIZE);
      const h = Math.max(...cols.map((i, k) => d.heightOfString(r[i] ?? "", { width: ws[k]! - PAD * 2 }))) + PAD * 1.6;
      if (w.y + h > BOTTOM) {
        w.newPage();
        drawHead();
      }
      let x = M;
      cols.forEach((i, k) => {
        d.font("Helvetica").fontSize(SIZE).fillColor(INK).text(r[i] ?? "", x + PAD, w.y + PAD * 0.8, { width: ws[k]! - PAD * 2, align: numeric[i] ? "right" : "left" });
        x += ws[k]!;
      });
      w.y += h;
      d.moveTo(M, w.y).lineTo(M + tableW, w.y).lineWidth(0.3).strokeColor(RULE).stroke();
    }
    w.y += 12;
  });
}

function reportTable(w: Writer, t: ReportTable): void {
  const heads = t.columns.map(header);
  const rows = t.rows.map((r) => t.columns.map((c, i) => plainCell(cellOf(r[i], c))));
  const numeric = t.headline ? [false, true, false, false] : t.columns.map((c) => c.format !== "text" && c.format !== "date");
  drawTable(w, heads, rows, numeric, captionOf(t), `${exportPageLabel(t.page)} / ${t.section}`);
}

export function reportToPdf(r: Report): Promise<Buffer> {
  const doc = new PDFDocument({ size: "A4", layout: "landscape", margin: M, bufferPages: true, info: { Title: r.title, Author: "Coere", Subject: `Admin metrics, ${r.rangeLabel}, ${r.from ?? "start"} to ${r.to}` } });
  const chunks: Buffer[] = [];
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on("data", (c: Buffer) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
  });
  const w = new Writer(doc);
  header1(w, r);
  summary(w, r);
  for (const p of r.pages) {
    const tables = r.tables.filter((t) => t.page === p);
    if (!tables.length) continue;
    w.newPage();
    heading(w, `Page: ${exportPageLabel(p)}`, 14, 8);
    for (const t of tables) reportTable(w, t);
  }
  w.newPage();
  heading(w, "Definitions", 14, 4);
  drawTable(
    w,
    ["Metric id", "Page", "Kind", "Label", "Definition"],
    r.definitions.map((d) => [d.id, d.page, d.kind, d.label, d.definition]),
    [false, false, false, false, false],
    `Every metric id in the admin registry with its definition. ${r.definitions.length} rows.`,
    "Definitions / Every metric",
  );
  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    const bottom = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    doc.font("Helvetica").fontSize(6.5).fillColor(SOFT).text(`Coere admin metrics, ${r.from ?? "start"} to ${r.to}. Page ${i + 1} of ${range.count}.`, M, PAGE.h - M + 6, { width: W, align: "right", lineBreak: false });
    doc.page.margins.bottom = bottom;
  }
  doc.end();
  return done;
}
