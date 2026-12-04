import type { BrowserColumn, Cell } from "@/lib/admin/db/types";

/**
 * How the grid writes a value: times readably in the viewer's zone (the raw
 * value goes in the tooltip), JSON on one line, and what the edit panel
 * puts in a field to start with. Pure and tested.
 */

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const two = (n: number) => String(n).padStart(2, "0");

/** "4 Dec 2026, 14:03" in the viewer's own zone, or the raw text when it is not a time. */
export function readableTime(raw: string, kind: "timestamp" | "date" = "timestamp"): string {
  if (kind === "date") {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
    return m ? `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}` : raw;
  }
  const t = Date.parse(raw);
  if (Number.isNaN(t)) return raw;
  const d = new Date(t);
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}, ${two(d.getHours())}:${two(d.getMinutes())}`;
}

export const isMasked = (v: Cell): v is { $masked: "email"; text: string } => !!v && typeof v === "object" && !Array.isArray(v) && (v as { $masked?: unknown }).$masked === "email";
export const isCut = (v: Cell): v is { $cut: true; text: string; length: number } => !!v && typeof v === "object" && !Array.isArray(v) && (v as { $cut?: unknown }).$cut === true;

/** The grid's text for a cell, and the tooltip it carries. */
export function cellText(c: BrowserColumn, v: Cell): { text: string; title?: string; quiet?: boolean } {
  if (v === null || v === undefined) return { text: "NULL", quiet: true };
  if (isMasked(v)) return { text: v.text, title: "Click to show" };
  if (isCut(v)) return { text: `${v.text}…`, title: `${v.length.toLocaleString("en-US")} characters` };
  if ((c.kind === "timestamp" || c.kind === "date") && typeof v === "string") return { text: readableTime(v, c.kind), title: v };
  if (typeof v === "object") return { text: JSON.stringify(v) };
  return { text: String(v) };
}

/** True when the grid cannot show all of a value, so it offers the full view. */
export function isLong(v: Cell): boolean {
  if (isCut(v)) return true;
  if (v && typeof v === "object" && !isMasked(v)) return JSON.stringify(v).length > 48;
  return typeof v === "string" && (v.length > 60 || v.includes("\n"));
}

/** A whole value as the full view shows it: JSON indented, text as it is. */
export function fullText(v: Cell): string {
  if (v === null || v === undefined) return "NULL";
  if (typeof v === "object") return JSON.stringify(v, null, 2);
  return String(v);
}

/** A timestamp as a datetime-local field holds it, in the viewer's zone, to the second. */
export function toLocalInput(iso: string): string {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return "";
  const d = new Date(t);
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}T${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`;
}

/** What a field starts with for a value: text for most, JSON text for JSON and lists, a boolean for a switch. */
export function fieldStart(c: BrowserColumn, v: Cell): string | boolean | null {
  if (v === null || v === undefined) return null;
  if (c.kind === "boolean") return v === true;
  if (c.kind === "json" || c.kind === "array") return JSON.stringify(v, null, 2);
  if (c.kind === "timestamp" && typeof v === "string") return toLocalInput(v);
  if (typeof v === "object") return JSON.stringify(v);
  return String(v);
}
