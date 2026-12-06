"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";

import type { PeopleSort, PeopleWindow } from "@/lib/admin/activity";
import type { PersonRow, UsersPayload } from "@/lib/admin/types";
import { ago, compact, day, dollars, whole } from "@/lib/dashboard/format";
import { StatusDot } from "@/stats/panel/parts";
import { bodyCellClass, EmptyCard, headCellClass, Kpi, Section, Segmented } from "@/stats/panel/ui";
import { Avatar } from "@/site/ui/avatar";

import { AdminPanel } from "../admin-panel";
import { fieldClass, fieldStyle } from "../controls";
import { DayChart } from "../day-chart";
import { useAdminData } from "../use-admin-data";

import { backTrail, nextTrail } from "./page-trail";

interface Column {
  label: string;
  /** The sort this column's header sets, when it sorts. */
  sort?: PeopleSort;
  cell: (r: PersonRow, window: PeopleWindow) => React.ReactNode;
}

/**
 * Five columns that answer who is using Coere and how much, each on one
 * line. Plan, devices, memory and the rest live on the account's own page,
 * one click away.
 */
const COLUMNS: Column[] = [
  {
    label: "Person",
    cell: (r) => (
      // The username names the person; the placeholder email is never shown.
      <span className="inline-flex items-center gap-2">
        <Avatar src={r.avatarUrl} name={r.displayName ?? r.username} size={22} tone="admin" />
        <Link href={`/admin/users/${r.id}`} onClick={(e) => e.stopPropagation()} className="underline-offset-2 hover:underline">
          {r.username ?? "No username"}
        </Link>
        {r.status === "suspended" ? <StatusDot tone="negative">Suspended</StatusDot> : null}
        {r.developer ? <span className="text-[11px] text-[color:var(--color-muted)]">Developer</span> : null}
        {r.displayName ? <span className="hidden truncate text-[color:var(--color-muted-soft)] xl:inline">{r.displayName}</span> : null}
      </span>
    ),
  },
  { label: "Chats saved", sort: "chats", cell: (r) => (r.shareUsage ? compact(r.chatsSaved) : <span className="text-[color:var(--color-muted-soft)]">Not shared</span>) },
  { label: "Tokens moved", sort: "tokens", cell: (r) => (r.shareUsage ? compact(r.tokensSent) : <span className="text-[color:var(--color-muted-soft)]">Not shared</span>) },
  { label: "AI spend", sort: "spend", cell: (r) => dollars(r.periodCostMicros) },
  { label: "Last active", sort: "last_active", cell: (r) => (r.lastSeenAt ? ago(r.lastSeenAt) : "Never") },
  { label: "Joined", sort: "joined", cell: (r) => day(r.createdAt) },
];

const SORT_NAME: Record<PeopleSort, string> = { chats: "chats saved", tokens: "tokens moved", spend: "AI spend", last_active: "last active", joined: "joined" };

/**
 * Every account, 50 a page, paged on the server (admin_people). The search
 * keeps usernames that start with what is typed; a column header sorts by
 * it, highest first; the window switch reads the numbers over all time or
 * the last 30 days. Next and Back walk the pages. A row opens the account,
 * where the plan, status, devices, memory, limits, suspend, revoke and
 * password actions live.
 */
export function UsersPanel() {
  const router = useRouter();
  const [sort, setSort] = useState<PeopleSort>("joined");
  const [win, setWin] = useState<PeopleWindow>("all");
  const [typed, setTyped] = useState("");
  const [query, setQuery] = useState("");
  // The cursors of the pages before this one, so Back needs no reverse sort.
  const [trail, setTrail] = useState<(string | null)[]>([null]);
  const after = trail.at(-1) ?? null;

  useEffect(() => {
    const t = setTimeout(() => {
      setQuery(typed.trim());
      setTrail([null]);
    }, 250);
    return () => clearTimeout(t);
  }, [typed]);

  const url = useMemo(() => {
    const p = new URLSearchParams({ sort, window: win });
    if (query) p.set("q", query);
    if (after) p.set("after", after);
    return `/api/admin/users?${p}`;
  }, [sort, win, query, after]);
  const { data, error, reload, current } = useAdminData<UsersPayload>(url);

  const lines = useMemo(() => (data ? [{ id: "signups", label: "Confirmed sign ups", points: data.signups }] : []), [data]);
  const pick = (s: PeopleSort) => {
    setSort(s);
    setTrail([null]);
  };
  const rows = data?.rows ?? [];
  const pageNo = trail.length;

  return (
    <AdminPanel title="Users" ready={!!data} error={error} reload={reload}>
      {data ? (
        <>
          <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Kpi label="Accounts" value={whole(data.counts.accounts)} />
            <Kpi label="Suspended" value={whole(data.counts.suspended)} />
            <Kpi label="Live devices" value={whole(data.counts.liveDevices)} />
            <Kpi label="Cost this month" value={dollars(data.counts.monthCostMicros)} />
          </section>
          {/* The chart's own switches are wider than a phone; they scroll inside this box, not the page. */}
          <div className="overflow-x-auto">
            <DayChart title="Confirmed sign ups by day" lines={lines} />
          </div>
          <Section
            title="Accounts"
            control={
              <input
                type="search"
                aria-label="Search by username"
                placeholder="Username starts with"
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                className={`${fieldClass} max-w-[220px]`}
                style={fieldStyle}
              />
            }
          >
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div role="group" aria-label="Numbers over">
                <Segmented
                  value={data.window}
                  onChange={(v) => {
                    setWin(v as PeopleWindow);
                    setTrail([null]);
                  }}
                  options={[
                    { value: "all", label: "All time" },
                    { value: "30d", label: "Last 30 days" },
                  ]}
                />
              </div>
              <p className="text-[12px] text-[color:var(--color-muted)]" aria-live="polite">
                {`Sorted by ${SORT_NAME[data.sort]}, page ${pageNo}`}
              </p>
            </div>
            {!data.ready ? (
              <p className="mb-2 text-[12px] text-[color:var(--color-ink)]">
                Run migration 20261126300000_admin_people for sorting. Newest first until then.
              </p>
            ) : data.window === "30d" && ["chats", "tokens", "spend"].includes(data.sort) ? (
              <p className="mb-2 text-[12px] text-[color:var(--color-muted)]">Only accounts with {SORT_NAME[data.sort]} in 30 days.</p>
            ) : null}
            {rows.length ? (
              // relative keeps the headers' screen reader words inside the box that scrolls, not the page.
              <div className="relative overflow-x-auto rounded-xl border" style={{ borderColor: "var(--color-border)", background: "var(--color-surface)" }}>
                <table className="w-full text-[13px] whitespace-nowrap">
                  <thead>
                    <tr>
                      {COLUMNS.map((c, i) => {
                        const on = c.sort === data.sort;
                        return (
                          <th
                            key={c.label}
                            scope="col"
                            aria-sort={c.sort ? (on ? "descending" : "none") : undefined}
                            className={`${headCellClass} ${i === 0 ? "text-left" : "text-right"}`}
                          >
                            {c.sort && data.ready ? (
                              <button type="button" onClick={() => pick(c.sort!)} className={`inline-flex items-center gap-1 transition-colors ${on ? "text-[color:var(--color-ink)]" : "hover:text-[color:var(--color-ink)]"}`}>
                                {c.label}
                                {on ? (
                                  <svg aria-hidden width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                    <path d="m6 9 6 6 6-6" />
                                  </svg>
                                ) : null}
                                <span className="sr-only">{on ? ", sorted highest first" : ", sort by this"}</span>
                              </button>
                            ) : (
                              c.label
                            )}
                          </th>
                        );
                      })}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr
                        key={r.id}
                        className="cursor-pointer border-t transition-colors hover:bg-[color:var(--color-canvas-soft)]"
                        style={{ borderColor: "var(--color-rule-subtle)" }}
                        onClick={() => router.push(`/admin/users/${r.id}`)}
                      >
                        {COLUMNS.map((c, i) => (
                          <td key={c.label} className={`${bodyCellClass} ${i === 0 ? "text-left" : "text-right tabular-nums"}`} style={{ color: "var(--color-ink)" }}>
                            {c.cell(r, data.window)}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <EmptyCard>{query ? "No username starts with that." : "No accounts yet."}</EmptyCard>
            )}
            <nav aria-label="Pages" className="mt-3 flex items-center gap-2">
              <button
                type="button"
                disabled={trail.length < 2}
                onClick={() => setTrail(backTrail)}
                className="h-8 rounded-lg border px-3 text-[13px] transition-colors hover:bg-[color:var(--color-raised)] disabled:opacity-50"
                style={{ borderColor: "var(--color-border)", background: "var(--color-canvas-soft)", color: "var(--color-ink)" }}
              >
                Back
              </button>
              <button
                type="button"
                disabled={!data.next || !current}
                onClick={() => setTrail((t) => nextTrail(t, data.next, current))}
                className="h-8 rounded-lg border px-3 text-[13px] transition-colors hover:bg-[color:var(--color-raised)] disabled:opacity-50"
                style={{ borderColor: "var(--color-border)", background: "var(--color-canvas-soft)", color: "var(--color-ink)" }}
              >
                Next
              </button>
            </nav>
          </Section>
        </>
      ) : null}
    </AdminPanel>
  );
}
