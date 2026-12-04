/**
 * The terminal's output shapes: aligned tables, a page of rows with a line
 * saying where it is, choices in columns, and plain dates. Pure, so the
 * tests pin them.
 */

/** Columns a character takes in a monospace face: CJK and full width forms take two. */
export function charWidth(cp: number): number {
  if (
    (cp >= 0x1100 && cp <= 0x115f) ||
    (cp >= 0x2e80 && cp <= 0xa4cf) ||
    (cp >= 0xac00 && cp <= 0xd7a3) ||
    (cp >= 0xf900 && cp <= 0xfaff) ||
    (cp >= 0xfe30 && cp <= 0xfe4f) ||
    (cp >= 0xff00 && cp <= 0xff60) ||
    (cp >= 0xffe0 && cp <= 0xffe6) ||
    (cp >= 0x1f300 && cp <= 0x1faff)
  )
    return 2;
  return 1;
}

export function textWidth(s: string): number {
  let w = 0;
  for (const ch of s) w += charWidth(ch.codePointAt(0)!);
  return w;
}

/** Cut to `max` columns, ending in an ellipsis when cut. */
export function clip(s: string, max: number): string {
  if (textWidth(s) <= max) return s;
  let out = "";
  let w = 0;
  for (const ch of s) {
    const cw = charWidth(ch.codePointAt(0)!);
    if (w + cw > max - 1) break;
    out += ch;
    w += cw;
  }
  return `${out}…`;
}

const pad = (s: string, width: number, right: boolean): string => {
  const gap = " ".repeat(Math.max(0, width - textWidth(s)));
  return right ? gap + s : s + gap;
};

export interface Column<T> {
  label: string;
  cell: (row: T) => string;
  /** Numbers line up on the right. */
  right?: boolean;
  /** Longest a cell may run before it is cut; 36 unless set. */
  max?: number;
}

/** A header, a rule and the rows, each column as wide as its widest cell, two spaces apart. */
export function table<T>(columns: readonly Column<T>[], rows: readonly T[]): string {
  const cells = rows.map((r) => columns.map((c) => clip((c.cell(r) ?? "").replace(/\s+/g, " "), c.max ?? 36)));
  const widths = columns.map((c, i) => Math.max(textWidth(c.label), ...cells.map((row) => textWidth(row[i]))));
  const line = (vals: readonly string[]) =>
    vals
      .map((v, i) => pad(v, widths[i], columns[i].right === true))
      .join("  ")
      .trimEnd();
  return [line(columns.map((c) => c.label)), line(widths.map((w) => "-".repeat(w))), ...cells.map(line)].join("\n");
}

/** Words filled into lines of at most `width` columns; a word longer than a line gets one to itself. */
export function wrapWords(text: string, width: number): string[] {
  const lines: string[] = [];
  let cur = "";
  for (const word of text.split(/\s+/).filter(Boolean)) {
    if (cur && textWidth(cur) + 1 + textWidth(word) > width) {
      lines.push(cur);
      cur = word;
    } else cur = cur ? `${cur} ${word}` : word;
  }
  if (cur || !lines.length) lines.push(cur);
  return lines;
}

/** Label and value pairs, the labels lined up. */
export function pairs(rows: readonly (readonly [string, string])[]): string {
  const w = Math.max(...rows.map(([k]) => textWidth(k))) + 2;
  return rows.map(([k, v]) => pad(k, w, false) + v).join("\n");
}

export interface Paged<T> {
  rows: T[];
  page: number;
  pages: number;
  total: number;
  /** "Rows 21 to 40 of 57. Page 2 of 3: --page 3 for more." */
  footer: string;
}

export function paginate<T>(all: readonly T[], limit: number, page: number, more = false): Paged<T> {
  const total = all.length;
  const pages = Math.max(1, Math.ceil(total / limit));
  const at = Math.min(Math.max(1, page), pages);
  const rows = all.slice((at - 1) * limit, at * limit);
  let footer: string;
  if (total === 0) footer = "No rows.";
  else {
    const first = (at - 1) * limit + 1;
    const last = first + rows.length - 1;
    footer = `Rows ${first} to ${last} of ${total}${more ? " read so far" : ""}.`;
    if (pages > 1) footer += ` Page ${at} of ${pages}${at < pages ? `: --page ${at + 1} for more` : ""}.`;
    if (page > pages) footer = `There is no page ${page}. ${footer}`;
  }
  return { rows, page: at, pages, total, footer };
}

/** Choices in as many columns as fit `width`, read down each column, as a shell lists them. */
export function columns(words: readonly string[], width: number): string {
  if (!words.length) return "";
  const colW = Math.max(...words.map(textWidth)) + 2;
  const per = Math.max(1, Math.floor((width + 2) / colW));
  const rowsN = Math.ceil(words.length / per);
  const out: string[] = [];
  for (let r = 0; r < rowsN; r++) {
    const line: string[] = [];
    for (let c = 0; c < per; c++) {
      const w = words[c * rowsN + r];
      if (w !== undefined) line.push(pad(w, colW, false));
    }
    out.push(line.join("").trimEnd());
  }
  return out.join("\n");
}

const two = (n: number) => String(n).padStart(2, "0");

/** "2026-12-04 14:03" in the viewer's own time, or a dash for none. */
export function when(iso: string | null | undefined): string {
  if (!iso) return "-";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "-";
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}`;
}

/** "2026-12-04", or a dash. */
export function dayOf(iso: string | null | undefined): string {
  return iso ? iso.slice(0, 10) : "-";
}

/** A share as "41.2%", or a dash when there is none yet. */
export function pct(rate: number | null | undefined): string {
  return rate === null || rate === undefined || !Number.isFinite(rate) ? "-" : `${(rate * 100).toFixed(1)}%`;
}
