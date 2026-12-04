import "server-only";

import { headers } from "next/headers";

import { json } from "@/lib/admin/http";
import { addressOf, logSecurityEvent } from "@/lib/security/events";
import { hitLimit, ipSubject } from "@/lib/security/limit";
import { supabase } from "@/lib/supabase";

import { browserColumns } from "./policy";
import { likeEscape, PAGE_SIZE, parseRowsQuery, selectList, shapeRow } from "./rows-query";
import { readSchema } from "./schema-read";
import type { DbTable, RowPayload, RowsPayload, RowsQuery } from "./types";
import { findTable, matchOf } from "./write-plan";

/**
 * The table browser's two reads, through supabase-js query builders with
 * the server key: a page of rows, and one row whole. The table and every
 * column come from the schema, never from the request as text. Each read
 * counts against `admin_rows_read.ip`, so a stolen admin cookie cannot copy
 * the database in a loop unnoticed.
 */

async function limited(): Promise<Response | null> {
  const head = await headers();
  if ((await hitLimit("admin_rows_read.ip", ipSubject(addressOf(head)))).allowed) return null;
  await logSecurityEvent("rate_limited", { headers: head, route: "/admin/database", reason: "Admin row reads" });
  return json(429, { error: "That is a lot of reads at once. Wait a minute and try again." });
}

async function tableFrom(p: URLSearchParams): Promise<DbTable | Response> {
  const t = findTable(await readSchema(), p.get("table"));
  return t ?? json(400, { error: "That table is not in the schema." });
}

/** The query builder with one filter, its value always passed as a value. */
function filtered(q: ReturnType<ReturnType<ReturnType<typeof supabase>["from"]>["select"]>, f: RowsQuery["filter"]) {
  if (!f) return q;
  switch (f.op) {
    case "null":
      return q.is(f.column, null);
    case "notnull":
      return q.not(f.column, "is", null);
    case "contains":
      return q.ilike(f.column, `%${likeEscape(f.value.trim())}%`);
    case "starts":
      return q.ilike(f.column, `${likeEscape(f.value.trim())}%`);
    default:
      return q.filter(f.column, f.op, f.value.trim());
  }
}

export async function loadRows(req: Request): Promise<Response | RowsPayload> {
  const stop = await limited();
  if (stop) return stop;
  const p = new URL(req.url).searchParams;
  const t = await tableFrom(p);
  if (t instanceof Response) return t;
  const parsed = parseRowsQuery(t, p);
  if (!parsed.ok) return json(400, { error: parsed.error });
  const q = parsed.query;
  let read = filtered(supabase().from(t.name).select(selectList(t), { count: "estimated" }), q.filter);
  if (q.sort) read = read.order(q.sort, { ascending: !q.desc, nullsFirst: false });
  const from = q.page * PAGE_SIZE;
  const { data, error, count } = await read.range(from, from + PAGE_SIZE - 1);
  if (error) {
    // A value Postgres would not take for the column, say. The code only, never the message.
    console.error("[/api/admin/database/rows] read failed:", error.code ?? "unknown");
    return json(400, { error: "Postgres did not take that query. Check the filter." });
  }
  const rows = ((data ?? []) as unknown as Record<string, unknown>[]).map((r) => shapeRow(t, r));
  return { table: t.name, page: q.page, pageSize: PAGE_SIZE, total: typeof count === "number" ? count : null, sort: q.sort, desc: q.desc, rows };
}

export async function loadRow(req: Request): Promise<Response | RowPayload> {
  const stop = await limited();
  if (stop) return stop;
  const p = new URL(req.url).searchParams;
  const t = await tableFrom(p);
  if (t instanceof Response) return t;
  let key: unknown = null;
  try {
    key = JSON.parse(p.get("key") ?? "null");
  } catch {
    key = null;
  }
  const match = matchOf(t, key);
  if (!match) return json(400, { error: "A row is read by its whole primary key." });
  const reveal = p.get("reveal");
  if (reveal && !browserColumns(t).some((c) => c.name === reveal && c.email)) return json(400, { error: "Only an email can be revealed." });
  let read = supabase().from(t.name).select(selectList(t));
  for (const [k, v] of Object.entries(match)) read = read.eq(k, v);
  const { data, error } = await read.limit(2);
  if (error) {
    console.error("[/api/admin/database/row] read failed:", error.code ?? "unknown");
    return json(500, { error: "Could not read the row." });
  }
  const list = (data ?? []) as unknown as Record<string, unknown>[];
  if (list.length !== 1) return json(404, { error: "That row is gone." });
  return { table: t.name, key: match, cells: shapeRow(t, list[0]!, { whole: true, reveal }).cells };
}
