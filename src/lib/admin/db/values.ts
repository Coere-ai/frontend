import type { DbColumn, KeyValue } from "./types";

/**
 * Turns what the page sent for one column into the value PostgREST takes,
 * or says plainly why it cannot. The same rules run in the edit panel (to
 * show the error under the field) and on the server (to refuse). Big
 * integers stay strings, so an int8 never loses digits in a JS number.
 * Pure and client safe.
 */

export type Coerced = { ok: true; value: unknown } | { ok: false; error: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const INTEGER = /^-?\d{1,19}$/;
const NUMBER = /^-?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^\d{2}:\d{2}(:\d{2}(\.\d{1,6})?)?([+-]\d{2}(:?\d{2})?|Z)?$/;

const INT8_MAX = BigInt("9223372036854775807");

/** Longest text a field takes here, so one save cannot fill the database. */
export const MAX_TEXT = 200_000;

const ok = (value: unknown): Coerced => ({ ok: true, value });
const no = (error: string): Coerced => ({ ok: false, error });

/** `raw` is a string from a field, a boolean from a switch, a parsed JSON value, or null. */
export function coerce(c: Pick<DbColumn, "name" | "kind" | "notNull" | "enumValues" | "type">, raw: unknown): Coerced {
  if (raw === null || raw === undefined) return c.notNull ? no(`${c.name} cannot be empty.`) : ok(null);
  switch (c.kind) {
    case "boolean":
      if (typeof raw === "boolean") return ok(raw);
      if (raw === "true" || raw === "false") return ok(raw === "true");
      return no(`${c.name} takes true or false.`);
    case "integer": {
      const s = typeof raw === "number" && Number.isSafeInteger(raw) ? String(raw) : typeof raw === "string" ? raw.trim() : "";
      if (!INTEGER.test(s)) return no(`${c.name} takes a whole number.`);
      if (c.type === "smallint" && Math.abs(Number(s)) > 32767) return no(`${c.name} is too large.`);
      if (c.type === "integer" && Math.abs(Number(s)) > 2147483647) return no(`${c.name} is too large.`);
      if (c.type === "bigint" && (BigInt(s) > INT8_MAX || BigInt(s) < -INT8_MAX - BigInt(1))) return no(`${c.name} is too large.`);
      return ok(s);
    }
    case "number": {
      const s = typeof raw === "number" && Number.isFinite(raw) ? String(raw) : typeof raw === "string" ? raw.trim() : "";
      return NUMBER.test(s) ? ok(s) : no(`${c.name} takes a number.`);
    }
    case "uuid": {
      const s = typeof raw === "string" ? raw.trim() : "";
      return UUID.test(s) ? ok(s.toLowerCase()) : no(`${c.name} takes a uuid.`);
    }
    case "timestamp": {
      const s = typeof raw === "string" ? raw.trim() : "";
      if (!s || s.length > 40 || Number.isNaN(Date.parse(s))) return no(`${c.name} takes a date and time.`);
      return ok(new Date(Date.parse(s)).toISOString());
    }
    case "date": {
      const s = typeof raw === "string" ? raw.trim() : "";
      return DATE.test(s) && !Number.isNaN(Date.parse(s)) ? ok(s) : no(`${c.name} takes a date like 2026-12-04.`);
    }
    case "time": {
      const s = typeof raw === "string" ? raw.trim() : "";
      return TIME.test(s) ? ok(s) : no(`${c.name} takes a time like 14:03.`);
    }
    case "enum": {
      const s = typeof raw === "string" ? raw : "";
      return c.enumValues?.includes(s) ? ok(s) : no(`${c.name} takes one of its listed values.`);
    }
    case "json":
    case "array": {
      let v = raw;
      if (typeof raw === "string") {
        try {
          v = JSON.parse(raw);
        } catch {
          return no(`${c.name} is not valid JSON.`);
        }
      }
      if (c.kind === "array" && !Array.isArray(v) && v !== null) return no(`${c.name} takes a JSON list.`);
      if (v === null) return c.notNull ? no(`${c.name} cannot be empty.`) : ok(null);
      if (JSON.stringify(v).length > MAX_TEXT) return no(`${c.name} is too long.`);
      return ok(v);
    }
    case "text":
    case "network":
    case "other": {
      if (typeof raw !== "string") return no(`${c.name} takes text.`);
      if (raw.length > MAX_TEXT) return no(`${c.name} is too long.`);
      return ok(raw);
    }
    case "bytes":
      return no(`${c.name} holds bytes, which are not edited here.`);
  }
}

/** A primary key value as sent back by the page: one plain value, checked against its column. */
export function keyValue(c: DbColumn, raw: unknown): { ok: true; value: KeyValue } | { ok: false } {
  if (typeof raw !== "string" && typeof raw !== "number" && typeof raw !== "boolean") return { ok: false };
  const r = coerce({ ...c, notNull: true }, raw);
  if (!r.ok || (typeof r.value !== "string" && typeof r.value !== "number" && typeof r.value !== "boolean")) return { ok: false };
  return { ok: true, value: r.value };
}
