"use client";

import Link from "next/link";
import { Fragment, useEffect, useMemo, useState } from "react";

import type { PeopleSort, PeopleWindow } from "@/lib/admin/activity";
import type { PersonRow, PlanRow, UsersPayload } from "@/lib/admin/types";
import { ago, bytes, compact, day, dollars, whole } from "@/lib/dashboard/format";
import { PlusMinus, StatusDot } from "@/stats/panel/parts";
import { EmptyCard, Kpi, LABEL, Meter, Section, Segmented } from "@/stats/panel/ui";
import { Select } from "@/components/ui/select";
import { Avatar } from "@/site/ui/avatar";

import { AdminPanel } from "../admin-panel";
import { fieldClass, fieldStyle } from "../controls";
import { DayChart } from "../day-chart";
import { CostIcon } from "../cost-icons";
import { useAdminData } from "../use-admin-data";

import { backTrail, nextTrail } from "./page-trail";

const SORTS: { value: PeopleSort; label: string }[] = [
  { value: "joined", label: "Newest" },
  { value: "last_active", label: "Last active" },
  { value: "spend", label: "Cost" },
  { value: "chats", label: "Chats saved" },
  { value: "tokens", label: "Tokens moved" },
];

const SORT_NAME: Record<PeopleSort, string> = { chats: "chats saved", tokens: "tokens moved", spend: "cost", last_active: "last active", joined: "joined" };

/** The grid every row and the head share: person, plan, usage, cost, paid, last active, joined, and the plus. */
const GRID = "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-4 md:grid-cols-[minmax(180px,1.6fr)_88px_minmax(150px,1.1fr)_90px_90px_96px_96px_20px]";

/** The monthly limit that holds for an account: its own, else its plan's. */
export function monthlyLimit(r: Pick<PersonRow, "monthlyLimitMicros" | "plan">, plans: readonly PlanRow[]): number | null {
  if (r.monthlyLimitMicros !== null) return r.monthlyLimitMicros;
  return plans.find((p) => p.id === r.plan)?.monthlyLimitMicros ?? null;
}

const planName = (id: string, plans: readonly PlanRow[]) => plans.find((p) => p.id === id)?.name ?? id;

function Mini({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="min-w-0 rounded-xl border px-3 py-2.5" style={{ borderColor: "var(--color-border)", background: "var(--color-surface)" }}>
      <div className={LABEL}>{label}</div>
      <div className="mt-1 truncate text-[14px] font-medium text-[color:var(--color-ink)] tabular-nums">{value}</div>
    </div>
  );
}

/** What a row shows once opened: its figures and the way to the account's page. */
function RowDetail({ r, plans, window }: { r: PersonRow; plans: readonly PlanRow[]; window: PeopleWindow }) {
  const limit = monthlyLimit(r, plans);
  const feature = (n: number) => (r.shareUsage ? compact(n) : "Not shared");
  return (
    <div className="space-y-3 border-t px-4 py-4" style={{ borderColor: "var(--color-rule-subtle)", background: "var(--color-canvas-soft)" }}>
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        <Mini label="This month" value={limit === null ? dollars(r.monthCostMicros) : `${dollars(r.monthCostMicros)} of ${dollars(limit)}`} />
        <Mini label="Cost all time" value={dollars(r.lifetimeCostMicros)} />
        <Mini label="Paid all time" value={dollars(r.paidMicros)} />
        <Mini label="Requests this month" value={whole(r.monthRequests)} />
        <Mini label={window === "30d" ? "Chats saved, 30 days" : "Chats saved"} value={feature(r.chatsSaved)} />
        <Mini label={window === "30d" ? "Tokens moved, 30 days" : "Tokens moved"} value={feature(r.tokensSent)} />
        <Mini label="Devices" value={whole(r.devices)} />
        <Mini label="Memory" value={bytes(r.memoryBytes)} />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-[12px] text-[color:var(--color-muted)]">
          {r.org ? `${r.org.role === "admin" ? "Admin" : "Member"} of ${r.org.name}` : "No organization"}
        </p>
        <Link
          href={`/admin/users/${r.id}`}
          className="inline-flex h-8 items-center rounded-full px-3.5 text-[12.5px] font-medium transition-opacity hover:opacity-90"
          style={{ background: "var(--color-accent)", color: "var(--color-on-ink)" }}
        >
          Open account
        </Link>
      </div>
    </div>
  );
}

function Row({ r, plans, open, onToggle, window }: { r: PersonRow; plans: readonly PlanRow[]; open: boolean; onToggle: () => void; window: PeopleWindow }) {
  const limit = monthlyLimit(r, plans);
  const name = r.username ?? "No username";
  return (
    <div className="border-t first:border-t-0" style={{ borderColor: "var(--color-rule-subtle)" }}>
      <div
        role="button"
        tabIndex={0}
        aria-expanded={open}
        aria-label={`${name}, ${open ? "close" : "open"}`}
        onClick={onToggle}
        onKeyDown={(e) => {
          if (e.target !== e.currentTarget || (e.key !== "Enter" && e.key !== " ")) return;
          e.preventDefault();
          onToggle();
        }}
        className={`${GRID} cursor-pointer px-4 py-3 transition-colors hover:bg-[color:var(--color-canvas-soft)]`}
        style={open ? { background: "var(--color-canvas-soft)" } : undefined}
      >
        <div className="flex min-w-0 items-center gap-3">
          <Avatar src={r.avatarUrl} name={r.displayName ?? r.username} size={30} tone="admin" />
          <div className="min-w-0">
            <div className="flex min-w-0 items-center gap-2">
              <Link href={`/admin/users/${r.id}`} onClick={(e) => e.stopPropagation()} className="truncate text-[13px] font-medium text-[color:var(--color-ink)] underline-offset-2 hover:underline">
                {name}
              </Link>
              {r.status === "suspended" ? <StatusDot tone="negative">Suspended</StatusDot> : null}
              {r.developer ? <span className="shrink-0 text-[11px] text-[color:var(--color-muted)]">Developer</span> : null}
            </div>
            <div className="truncate text-[12px] text-[color:var(--color-muted)]">{r.displayName ?? (r.org ? r.org.name : "No name")}</div>
          </div>
        </div>
        <span className="hidden truncate text-[12.5px] text-[color:var(--color-ink)] md:block">{planName(r.plan, plans)}</span>
        <div className="hidden md:block">
          <Meter used={r.monthCostMicros} limit={limit} label={`${name}'s use of the monthly limit`} wide />
        </div>
        <span className="hidden text-right text-[12.5px] text-[color:var(--color-ink)] tabular-nums md:block">{dollars(r.periodCostMicros)}</span>
        <span className="hidden text-right text-[12.5px] tabular-nums md:block" style={{ color: r.paidMicros > 0 ? "var(--color-positive)" : "var(--color-muted-soft)" }}>
          {dollars(r.paidMicros)}
        </span>
        <span className="hidden text-right text-[12.5px] whitespace-nowrap text-[color:var(--color-muted)] md:block">{r.lastSeenAt ? ago(r.lastSeenAt) : "Never"}</span>
        <span className="hidden text-right text-[12.5px] whitespace-nowrap text-[color:var(--color-muted)] md:block">{day(r.createdAt)}</span>
        <span className="justify-self-end text-[color:var(--color-ink)]">
          <PlusMinus open={open} />
        </span>
      </div>
      {open ? <RowDetail r={r} plans={plans} window={window} /> : null}
    </div>
  );
}

/**
 * Every account, 50 a page, paged on the server (admin_people). The figures
 * sit on top; then the sign ups; then the accounts, each row with its plan,
 * how much of its monthly limit it used, what it cost over the window, what
 * it paid and when it was last seen. A row opens in place with its other
 * figures and the way to its page, where the plan, limits, status, devices,
 * memory and password actions live. The search keeps usernames that start
 * with what is typed; Sort and the window pick the order and the numbers.
 */
export function UsersPanel() {
  const [sort, setSort] = useState<PeopleSort>("joined");
  const [win, setWin] = useState<PeopleWindow>("all");
  const [typed, setTyped] = useState("");
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<Set<string>>(() => new Set());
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
  const rows = data?.rows ?? [];
  const pageNo = trail.length;
  const toggle = (id: string) =>
    setOpen((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <AdminPanel title="Users" ready={!!data} error={error} reload={reload}>
      {data ? (
        <>
          <section className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
            <Kpi label="Accounts" value={whole(data.counts.accounts)} />
            <Kpi label="Live devices" value={whole(data.counts.liveDevices)} />
            <Kpi label="Cost this month" icon={<CostIcon vendor="claude" size={13} />} value={dollars(data.counts.monthCostMicros)} />
            <Kpi label="Paid this month" icon={<CostIcon vendor="revenue" size={13} />} value={dollars(data.counts.paidMonthMicros)} line={data.billingReady ? undefined : "No payments yet"} />
            <Kpi label="Suspended" value={whole(data.counts.suspended)} />
          </section>
          {/* The chart's own switches are wider than a phone; they scroll inside this box, not the page. */}
          <div className="overflow-x-auto">
            <DayChart title="Confirmed sign ups by day" lines={lines} />
          </div>
          <Section title="Accounts">
            <div className="mb-3 flex flex-wrap items-center gap-2.5">
              <input
                type="search"
                aria-label="Search by username"
                placeholder="Search by username"
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                className={`${fieldClass} max-w-[260px] min-w-[180px] flex-1 rounded-full px-3.5`}
                style={fieldStyle}
              />
              <span className="inline-flex items-center gap-2 text-[12px] text-[color:var(--color-muted)]">
                <span id="users-sort" className="hidden sm:inline">
                  Sort
                </span>
                <Select
                  tone="panel"
                  size="sm"
                  className="w-auto min-w-[9rem]"
                  aria-labelledby="users-sort"
                  value={data.sort}
                  disabled={!data.ready}
                  onChange={(v) => {
                    setSort(v as PeopleSort);
                    setTrail([null]);
                  }}
                  options={SORTS}
                />
              </span>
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
              <p className="ml-auto text-[12px] text-[color:var(--color-muted)]" aria-live="polite">
                {`Sorted by ${SORT_NAME[data.sort]}, page ${pageNo}`}
              </p>
            </div>
            {!data.ready ? (
              <p className="mb-2 text-[12px] text-[color:var(--color-ink)]">Run migration 20261126300000_admin_people for sorting. Newest first until then.</p>
            ) : data.window === "30d" && ["chats", "tokens", "spend"].includes(data.sort) ? (
              <p className="mb-2 text-[12px] text-[color:var(--color-muted)]">Only accounts with {SORT_NAME[data.sort]} in 30 days.</p>
            ) : null}
            {rows.length ? (
              <div className="overflow-hidden rounded-2xl border" style={{ borderColor: "var(--color-border)", background: "var(--color-surface)" }}>
                <div className={`${GRID} hidden border-b px-4 py-2.5 md:grid`} style={{ borderColor: "var(--color-border)", background: "var(--color-canvas-soft)" }} aria-hidden>
                  <span className={LABEL}>Person</span>
                  <span className={LABEL}>Plan</span>
                  <span className={LABEL}>Usage this month</span>
                  <span className={`${LABEL} inline-flex items-center justify-end gap-1.5`}>
                    <CostIcon vendor="claude" size={12} />
                    {data.window === "30d" ? "Cost, 30d" : "Cost"}
                  </span>
                  <span className={`${LABEL} text-right`}>Paid</span>
                  <span className={`${LABEL} text-right`}>Last active</span>
                  <span className={`${LABEL} text-right`}>Joined</span>
                  <span />
                </div>
                {rows.map((r) => (
                  <Fragment key={r.id}>
                    <Row r={r} plans={data.plans} open={open.has(r.id)} onToggle={() => toggle(r.id)} window={data.window} />
                  </Fragment>
                ))}
              </div>
            ) : (
              <EmptyCard>{query ? "No username starts with that." : "No accounts yet."}</EmptyCard>
            )}
            <nav aria-label="Pages" className="mt-3 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={trail.length < 2}
                onClick={() => setTrail(backTrail)}
                className="h-8 rounded-full border px-3.5 text-[12.5px] transition-colors hover:bg-[color:var(--color-raised)] disabled:opacity-50"
                style={{ borderColor: "var(--color-border)", background: "var(--color-surface)", color: "var(--color-ink)" }}
              >
                Back
              </button>
              <button
                type="button"
                disabled={!data.next || !current}
                onClick={() => setTrail((t) => nextTrail(t, data.next, current))}
                className="h-8 rounded-full border px-3.5 text-[12.5px] transition-colors hover:bg-[color:var(--color-raised)] disabled:opacity-50"
                style={{ borderColor: "var(--color-border)", background: "var(--color-surface)", color: "var(--color-ink)" }}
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
