import "server-only";

import PDFDocument from "pdfkit";

import { cellOf, formatCell, type ChartSpec, type Column, type Report, type ReportTable, type TypedCell } from "./report";

/**
 * The report as a printable PDF (pdfkit, MIT), drawn on the server: the
 * Coere wordmark, the range and the time it was made, each page's headline
 * figures as tiles, every chart as a static chart on a light ground with a
 * one line summary, the other tables as tables, and the definitions at the
 * end. A4, in the PDF's own Helvetica, so nothing is fetched.
 */

const A4 = { w: 595.28, h: 841.89 };
const M = 46;
const W = A4.w - M * 2;
const BOTTOM = A4.h - M - 18;

const INK = "#111318";
const MUTED = "#5f6673";
const SOFT = "#9aa1ad";
const RULE = "#e3e6eb";
const TILE = "#f6f7f9";
const BRAND = "#2f5bea";
/** Five hues that stay apart in print and for most colour vision. */
const SERIES = ["#2f5bea", "#e07b28", "#16936b", "#b8336a", "#6d4fd8"];

const PAGE_TITLE: Record<string, string> = { growth: "Growth", retention: "Retention", statistics: "Statistics" };

type Doc = PDFKit.PDFDocument;

class Writer {
  y = M;
  constructor(readonly doc: Doc) {}

  /** A new page when `space` does not fit below. */
  room(space: number): void {
    if (this.y + space > BOTTOM) {
      this.doc.addPage();
      this.y = M;
    }
  }

  text(s: string, o: { size?: number; font?: string; color?: string; x?: number; width?: number; gap?: number; align?: "left" | "right" | "center" } = {}): void {
    const d = this.doc;
    d.font(o.font ?? "Helvetica").fontSize(o.size ?? 9).fillColor(o.color ?? INK);
    const width = o.width ?? W;
    const h = d.heightOfString(s, { width });
    this.room(h);
    d.text(s, o.x ?? M, this.y, { width, align: o.align ?? "left" });
    this.y += h + (o.gap ?? 4);
  }
}

function header(w: Writer, r: Report): void {
  const d = w.doc;
  d.font("Helvetica-Bold").fontSize(24).fillColor(INK).text("Coere", M, w.y, { lineBreak: false });
  const word = d.widthOfString("Coere");
  d.circle(M + word + 4.5, w.y + 19.5, 3).fill(BRAND);
  d.font("Helvetica").fontSize(9).fillColor(MUTED).text("Admin report", M, w.y + 9, { width: W, align: "right" });
  w.y += 40;
  w.text(r.title, { size: 16, font: "Helvetica-Bold", gap: 2 });
  w.text(`${r.rangeLabel}${r.from && r.to ? `, ${r.from} to ${r.to}` : ""}. Generated ${r.generatedAt.replace("T", " ").slice(0, 16)} UTC.`, { color: MUTED, gap: 2 });
  for (const n of r.notes) w.text(n, { color: MUTED, size: 8, gap: 1 });
  w.y += 8;
  d.moveTo(M, w.y).lineTo(M + W, w.y).lineWidth(0.6).strokeColor(RULE).stroke();
  w.y += 14;
}

function sectionTitle(w: Writer, title: string): void {
  w.room(60);
  w.text(title, { size: 14, font: "Helvetica-Bold", gap: 8 });
}

function tableTitle(w: Writer, title: string, need = 40): void {
  w.room(need);
  w.text(title, { size: 10.5, font: "Helvetica-Bold", gap: 6 });
}

/** A headline table as tiles, three a row: the label, the figure, the detail. */
function tiles(w: Writer, t: ReportTable): void {
  const d = w.doc;
  const cols = 3;
  const gap = 8;
  const tw = (W - gap * (cols - 1)) / cols;
  const th = 54;
  t.rows.forEach((row, i) => {
    const col = i % cols;
    if (col === 0) w.room(th + gap);
    const x = M + col * (tw + gap);
    const y = w.y;
    d.roundedRect(x, y, tw, th, 6).fillColor(TILE).fill();
    const label = String(cellOf(row[0] ?? null, t.columns[0]!).value ?? "");
    const value = formatCell(cellOf(row[1] ?? null, t.columns[1]!));
    const detail = String(cellOf(row[2] ?? null, t.columns[2]!).value ?? "");
    d.font("Helvetica").fontSize(7.5).fillColor(MUTED).text(label, x + 9, y + 8, { width: tw - 18, lineBreak: false, ellipsis: true });
    d.font("Helvetica-Bold").fontSize(15).fillColor(INK).text(value, x + 9, y + 20, { width: tw - 18, lineBreak: false, ellipsis: true });
    if (detail) d.font("Helvetica").fontSize(7).fillColor(SOFT).text(detail, x + 9, y + 40, { width: tw - 18, lineBreak: false, ellipsis: true });
    if (col === cols - 1 || i === t.rows.length - 1) w.y += th + gap;
  });
  w.y += 10;
}

/** A round top for the axis: 1, 2 or 5 times a power of ten. */
function niceMax(v: number): number {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= v) return m * p;
  return 10 * p;
}

const num = (c: TypedCell) => (typeof c.value === "number" && Number.isFinite(c.value) ? c.value : 0);

/** One chart from a table, light ground, with its legend and a summary line that states the figures. */
function chart(w: Writer, t: ReportTable, spec: ChartSpec): void {
  const d = w.doc;
  const H = 150;
  tableTitle(w, spec.title, H + 70);
  const xs = t.rows.map((r) => String(cellOf(r[spec.x] ?? null, t.columns[spec.x]!).value ?? ""));
  const series = spec.ys.map((y, i) => ({ col: t.columns[y]!, color: SERIES[i % SERIES.length]!, values: t.rows.map((r) => num(cellOf(r[y] ?? null, t.columns[y]!))) }));
  const min = Math.min(0, ...series.flatMap((s) => s.values));
  const max = niceMax(Math.max(0, ...series.flatMap((s) => s.values)));
  const lo = min < 0 ? -niceMax(-min) : 0;

  // Legend
  let lx = M;
  for (const s of series) {
    d.rect(lx, w.y + 2, 8, 8).fillColor(s.color).fill();
    d.font("Helvetica").fontSize(8).fillColor(MUTED).text(s.col.label, lx + 12, w.y + 1.5, { lineBreak: false });
    lx += 12 + d.widthOfString(s.col.label) + 14;
  }
  w.y += 16;

  const left = M + 40;
  const plotW = W - 44;
  const top = w.y;
  const yOf = (v: number) => top + H - ((v - lo) / (max - lo || 1)) * H;
  // Grid and axis labels
  for (let i = 0; i <= 4; i++) {
    const v = lo + ((max - lo) * i) / 4;
    const y = yOf(v);
    d.moveTo(left, y).lineTo(left + plotW, y).lineWidth(0.5).strokeColor(i === 0 || v === 0 ? SOFT : RULE).stroke();
    d.font("Helvetica").fontSize(7).fillColor(SOFT).text(formatCell({ value: v, format: series[0]!.col.format === "money" ? "money" : series[0]!.col.format === "percent" ? "percent" : "count" }), M - 6, y - 3.5, { width: 44, align: "right" });
  }
  const n = xs.length;
  if (n === 0) {
    d.font("Helvetica").fontSize(8).fillColor(MUTED).text("Not yet.", left, top + H / 2 - 4, { width: plotW, align: "center" });
  } else if (spec.kind === "bar" && n * series.length <= 160) {
    const slot = plotW / n;
    const bw = Math.max(1, (slot * 0.8) / series.length);
    series.forEach((s, si) => {
      s.values.forEach((v, i) => {
        const x = left + i * slot + slot * 0.1 + si * bw;
        const y0 = yOf(0);
        const y1 = yOf(v);
        d.rect(x, Math.min(y0, y1), bw, Math.max(0.5, Math.abs(y0 - y1))).fillColor(s.color).fill();
      });
    });
  } else {
    const step = n > 1 ? plotW / (n - 1) : 0;
    for (const s of series) {
      s.values.forEach((v, i) => {
        const x = left + (n > 1 ? i * step : plotW / 2);
        if (i === 0) d.moveTo(x, yOf(v));
        else d.lineTo(x, yOf(v));
      });
      d.lineWidth(1.4).strokeColor(s.color).stroke();
      if (n === 1) d.circle(left + plotW / 2, yOf(s.values[0]!), 2).fillColor(s.color).fill();
    }
  }
  // X labels: first, middle and last.
  const picks = n <= 3 ? xs.map((_, i) => i) : [0, Math.floor((n - 1) / 2), n - 1];
  for (const i of picks) {
    const x = n > 1 ? left + (i / (n - 1)) * plotW : left + plotW / 2;
    const align = i === 0 ? "left" : i === n - 1 ? "right" : "center";
    const bx = align === "left" ? x : align === "right" ? x - 80 : x - 40;
    d.font("Helvetica").fontSize(7).fillColor(SOFT).text(xs[i] ?? "", bx, top + H + 4, { width: 80, align });
  }
  w.y = top + H + 16;
  // The summary line states the figures: a level's last value, a flow's total.
  const parts = series.map((s) => {
    const last = s.values.at(-1) ?? 0;
    const total = s.values.reduce((a, b) => a + b, 0);
    const isLevel = spec.kind === "line" || s.col.format === "percent";
    return `${s.col.label} ${formatCell({ value: isLevel ? last : total, format: s.col.format })}${isLevel ? " at the end" : " in all"}`;
  });
  w.text(`${parts.join(", ")}.`, { size: 8, color: MUTED, gap: 14 });
}

/** A plain table, at most `maxRows` rows and the columns that fit; the spreadsheet has the rest. */
function table(w: Writer, t: ReportTable, maxRows = 40, maxCols = 9): void {
  const d = w.doc;
  const cols: { c: Column; i: number }[] = t.columns.map((c, i) => ({ c, i })).slice(0, maxCols);
  tableTitle(w, t.title, 50);
  if (!t.rows.length) {
    w.text("Not yet.", { color: MUTED, gap: 12 });
    return;
  }
  const firstW = cols[0]!.c.format === "text" ? Math.min(170, W * 0.3) : 70;
  const restW = (W - firstW) / Math.max(1, cols.length - 1);
  const widths = cols.map((_, k) => (k === 0 ? firstW : restW));
  const rowH = 14;
  const drawHead = () => {
    w.room(rowH * 2);
    let x = M;
    cols.forEach(({ c }, k) => {
      d.font("Helvetica-Bold").fontSize(7.5).fillColor(MUTED).text(c.label, x + 3, w.y + 3, { width: widths[k]! - 6, align: k === 0 ? "left" : "right", lineBreak: false, ellipsis: true });
      x += widths[k]!;
    });
    w.y += rowH;
    d.moveTo(M, w.y).lineTo(M + W, w.y).lineWidth(0.6).strokeColor(SOFT).stroke();
  };
  drawHead();
  const rows = t.rows.slice(0, maxRows);
  rows.forEach((r, ri) => {
    if (w.y + rowH > BOTTOM) {
      d.addPage();
      w.y = M;
      drawHead();
    }
    if (ri % 2 === 1) d.rect(M, w.y, W, rowH).fillColor("#fafbfc").fill();
    let x = M;
    cols.forEach(({ c, i }, k) => {
      d.font("Helvetica").fontSize(7.5).fillColor(INK).text(formatCell(cellOf(r[i] ?? null, c)), x + 3, w.y + 3.5, { width: widths[k]! - 6, align: k === 0 ? "left" : "right", lineBreak: false, ellipsis: true });
      x += widths[k]!;
    });
    w.y += rowH;
  });
  d.moveTo(M, w.y).lineTo(M + W, w.y).lineWidth(0.4).strokeColor(RULE).stroke();
  w.y += 4;
  const cut = [t.rows.length > maxRows ? `First ${maxRows} of ${t.rows.length} rows.` : "", t.columns.length > maxCols ? `${maxCols} of ${t.columns.length} columns.` : ""].filter(Boolean);
  if (cut.length) w.text(`${cut.join(" ")} The spreadsheet has all.`, { size: 7.5, color: SOFT, gap: 2 });
  w.y += 12;
}

function definitions(w: Writer, r: Report): void {
  w.doc.addPage();
  w.y = M;
  sectionTitle(w, "Definitions");
  let page = "";
  for (const d of r.definitions) {
    if (d.page !== page) {
      page = d.page;
      w.y += 4;
      w.text(page, { size: 10.5, font: "Helvetica-Bold", gap: 4 });
    }
    const doc = w.doc;
    doc.font("Helvetica").fontSize(8);
    const h = doc.heightOfString(d.definition, { width: W - 150 });
    w.room(h + 4);
    doc.font("Helvetica-Bold").fontSize(8).fillColor(INK).text(d.label, M, w.y, { width: 140 });
    doc.font("Helvetica").fontSize(8).fillColor(MUTED).text(d.definition, M + 150, w.y, { width: W - 150 });
    w.y += Math.max(h, doc.font("Helvetica-Bold").fontSize(8).heightOfString(d.label, { width: 140 })) + 5;
  }
}

export function reportToPdf(r: Report): Promise<Buffer> {
  const doc = new PDFDocument({ size: "A4", margin: M, bufferPages: true, info: { Title: r.title, Author: "Coere", Subject: `Admin metrics, ${r.rangeLabel}` } });
  const chunks: Buffer[] = [];
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on("data", (c: Buffer) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
  });
  const w = new Writer(doc);
  header(w, r);
  for (const page of r.pages) {
    const tables = r.tables.filter((t) => t.page === page && t.pdf !== false);
    if (!tables.length) continue;
    if (page !== r.pages[0]) {
      doc.addPage();
      w.y = M;
    }
    sectionTitle(w, PAGE_TITLE[page] ?? page);
    for (const t of tables) {
      if (t.headline) tiles(w, t);
      else if (t.charts?.length) for (const c of t.charts) chart(w, t, c);
      else table(w, t, 40, t.sheet === "Cohorts" ? 14 : 9);
    }
  }
  definitions(w, r);
  // Page numbers, quietly, at the foot of every page.
  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    // Below the bottom margin, so pdfkit must not start a page for it.
    const bottom = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    doc.font("Helvetica").fontSize(7).fillColor(SOFT).text(`Coere admin report, page ${i + 1} of ${range.count}`, M, A4.h - M + 4, { width: W, align: "right", lineBreak: false });
    doc.page.margins.bottom = bottom;
  }
  doc.end();
  return done;
}
