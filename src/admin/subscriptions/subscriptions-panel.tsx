"use client";

import Link from "next/link";
import { useMemo, useState } from "react";

import type { SubscriberRow, SubscriptionsPayload } from "@/lib/admin/subscriptions";
import { day, dollars, whole } from "@/lib/dashboard/format";
import { PlusMinus } from "@/stats/panel/parts";
import { EmptyCard, Kpi, LABEL, Meter, Segmented, TabCapsules, Table } from "@/stats/panel/ui";
import { Select } from "@/components/ui/select";
import { Avatar } from "@/site/ui/avatar";

import { AdminPanel } from "../admin-panel";
import { fieldClass, fieldStyle } from "../controls";
import { CostIcon } from "../cost-icons";
import { DayChart } from "../day-chart";
import { useAdminData } from "../use-admin-data";

const TABS = [
  { id: "overview", label: "Overview" },
  { id: "subscribers", label: "Subscribers" },
  { id: "statistics", label: "Statistics" },
  { id: "payments", label: "Payments" },
] as const;
type Tab = (typeof TABS)[number]["id"];

type Filter = "all" | "near" | "limit" | "paying";
const FILTERS: { value: Filter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "near", label: "Near the limit" },
  { value: "limit", label: "At the limit" },
  { value: "paying", label: "Paying" },
];

const STATUS: Record<NonNullable<SubscriberRow["status"]>, { word: string; color: string }> = {
  trialing: { word: "Trial", color: "var(--color-chart)" },
  active: { word: "Active", color: "var(--color-positive)" },
  past_due: { word: "Past due", color: "var(--color-series-4)" },
  canceled: { word: "Canceled", color: "var(--color-muted-soft)" },
};

const share = (r: SubscriberRow) => (r.limitMicros && r.limitMicros > 0 ? r.monthCostMicros / r.limitMicros : 0);
const price = (micros: number) => (micros > 0 ? `${dollars(micros)}/mo` : "Free");
const card = { borderColor: "var(--color-border)", background: "var(--color-surface)" } as const;

/** A large figure in a framed card, tinted when it is money in or a loss. */
function BigStat({ label, value, tone, icon }: { label: string; value: string; tone?: "in" | "loss"; icon?: React.ReactNode }) {
  return (
    <div className="rounded-xl border px-4 py-4" style={card}>
      <div className={`${LABEL} flex items-center gap-1.5`}>
        {icon}
        {label}
      </div>
      <div className="mt-1.5 text-[26px] leading-tight font-semibold tracking-tight tabular-nums" style={{ color: tone === "in" ? "var(--color-positive)" : tone === "loss" ? "var(--color-negative)" : "var(--color-ink)" }}>
        {value}
      </div>
    </div>
  );
}

/** The money at a glance: lifetime in, cost and what is left, then the run rate. */
function Economics({ data }: { data: SubscriptionsPayload }) {
  const r = data.revenue;
  const profit = r.lifetimeMicros - data.counts.lifetimeCostMicros;
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-3">
        <BigStat label="Lifetime revenue" value={dollars(r.lifetimeMicros)} tone={r.lifetimeMicros > 0 ? "in" : undefined} icon={<CostIcon vendor="revenue" size={13} />} />
        <BigStat label="Lifetime AI cost" value={dollars(data.counts.lifetimeCostMicros)} icon={<CostIcon vendor="claude" size={13} />} />
        <BigStat label="Lifetime profit" value={`${profit < 0 ? "−" : ""}${dollars(Math.abs(profit))}`} tone={profit < 0 ? "loss" : profit > 0 ? "in" : undefined} />
      </div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Kpi label="Revenue this month" value={dollars(r.monthMicros)} />
        <Kpi label="Monthly recurring revenue" value={dollars(r.mrrMicros)} />
        <Kpi label="Annual recurring revenue" value={dollars(r.mrrMicros * 12)} />
        <Kpi label="Paying accounts" value={whole(r.paying)} />
      </div>
    </div>
  );
}

function Overview({ data }: { data: SubscriptionsPayload }) {
  return (
    <div className="space-y-6">
      <section className="space-y-4 rounded-2xl border p-5" style={card}>
        <div>
          <h2 className="text-[15px] font-semibold tracking-tight text-[color:var(--color-ink)]">Subscriptions</h2>
          <p className="mt-0.5 text-[13px] text-[color:var(--color-muted)]">{data.billingReady && data.revenue.lifetimeMicros > 0 ? "Money in against what AI costs us." : "No payments yet. Billing is not on, so every plan reads $0."}</p>
        </div>
        <Economics data={data} />
      </section>
      <section>
        <div className="mb-3 flex items-center justify-between gap-3">
          <h3 className="text-[11px] font-semibold tracking-widest text-[color:var(--color-ink)] uppercase">Plans</h3>
          <Link href="/admin/limits" className="text-[12.5px] text-[color:var(--color-muted)] underline-offset-2 hover:text-[color:var(--color-ink)] hover:underline">
            Edit limits
          </Link>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {data.plans.map((p) => (
            <div key={p.id} className="rounded-2xl border px-5 py-4" style={card}>
              <div className="mb-3 flex items-center justify-between gap-2">
                <span className="text-[14px] font-semibold text-[color:var(--color-ink)]">{p.name}</span>
                <span className="text-[13px] font-semibold text-[color:var(--color-ink)] tabular-nums">{price(p.priceMicros)}</span>
              </div>
              <div className="grid grid-cols-3 gap-2.5">
                <Mini label="Monthly limit" value={dollars(p.monthlyLimitMicros)} />
                <Mini label="Accounts" value={whole(p.accounts)} />
                <Mini label="Share" value={data.counts.accounts ? `${Math.round((p.accounts / data.counts.accounts) * 100)}%` : "0%"} />
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

function Mini({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="min-w-0 rounded-xl border px-3 py-2.5" style={{ borderColor: "var(--color-border)", background: "var(--color-canvas-soft)" }}>
      <div className={LABEL}>{label}</div>
      <div className="mt-1 truncate text-[14px] font-medium text-[color:var(--color-ink)] tabular-nums">{value}</div>
    </div>
  );
}

const GRID = "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-4 md:grid-cols-[minmax(170px,1.5fr)_88px_84px_minmax(210px,2fr)_96px_90px_92px_20px]";

function SubscriberLine({ r, planName, open, onToggle }: { r: SubscriberRow; planName: string; open: boolean; onToggle: () => void }) {
  const name = r.username ?? "No username";
  const st = r.status ? STATUS[r.status] : null;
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
          <Avatar src={r.avatarUrl} name={r.displayName ?? r.username} size={28} tone="admin" />
          <div className="min-w-0">
            <div className="truncate text-[13px] font-medium text-[color:var(--color-ink)]">{name}</div>
            <div className="truncate text-[12px] text-[color:var(--color-muted)]">{r.displayName ?? "No name"}</div>
          </div>
        </div>
        <span className="hidden truncate text-[12.5px] text-[color:var(--color-ink)] md:block">{planName}</span>
        <span className="hidden md:block">
          <span className="inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11.5px] whitespace-nowrap" style={{ borderColor: "var(--color-border)", color: st ? "var(--color-ink)" : "var(--color-muted)" }}>
            <span aria-hidden className="h-1.5 w-1.5 rounded-full" style={{ background: st?.color ?? "var(--color-muted-soft)" }} />
            {st?.word ?? "Free"}
          </span>
        </span>
        <div className="hidden min-w-0 flex-col gap-1 md:flex">
          <Meter used={r.monthCostMicros} limit={r.limitMicros} label={`${name}'s use of the monthly limit`} wide />
          <span className="text-[11.5px] text-[color:var(--color-muted)] tabular-nums">
            {r.limitMicros ? `${dollars(r.monthCostMicros)} of ${dollars(r.limitMicros)}` : `${dollars(r.monthCostMicros)} used`}
          </span>
        </div>
        <span className="hidden text-right text-[12.5px] text-[color:var(--color-ink)] tabular-nums md:block">{dollars(r.lifetimeCostMicros)}</span>
        <span className="hidden text-right text-[12.5px] tabular-nums md:block" style={{ color: r.paidMicros > 0 ? "var(--color-positive)" : "var(--color-muted-soft)" }}>
          {dollars(r.paidMicros)}
        </span>
        <span className="hidden text-right text-[12.5px] whitespace-nowrap text-[color:var(--color-muted)] md:block">{r.renewsAt ? day(r.renewsAt) : "Not set"}</span>
        <span className="justify-self-end text-[color:var(--color-ink)]">
          <PlusMinus open={open} />
        </span>
      </div>
      {open ? (
        <div className="space-y-3 border-t px-4 py-4" style={{ borderColor: "var(--color-rule-subtle)", background: "var(--color-canvas-soft)" }}>
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <Mini label="This month" value={dollars(r.monthCostMicros)} />
            <Mini label="Monthly limit" value={r.limitMicros ? dollars(r.limitMicros) : "No limit"} />
            <Mini label="Cost all time" value={dollars(r.lifetimeCostMicros)} />
            <Mini label="Paid all time" value={dollars(r.paidMicros)} />
          </div>
          <div className="flex justify-end">
            <Link href={`/admin/users/${r.id}`} className="inline-flex h-8 items-center rounded-full px-3.5 text-[12.5px] font-medium transition-opacity hover:opacity-90" style={{ background: "var(--color-accent)", color: "var(--color-on-ink)" }}>
              Open account
            </Link>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function Subscribers({ data }: { data: SubscriptionsPayload }) {
  const [filter, setFilter] = useState<Filter>("all");
  const [plan, setPlan] = useState("all");
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<Set<string>>(() => new Set());
  const planName = (id: string) => data.plans.find((p) => p.id === id)?.name ?? id;
  const rows = useMemo(() => {
    const t = q.trim().toLowerCase();
    return data.rows.filter((r) => {
      if (plan !== "all" && r.plan !== plan) return false;
      if (filter === "near" && !(share(r) >= 0.8 && share(r) < 1)) return false;
      if (filter === "limit" && share(r) < 1) return false;
      if (filter === "paying" && r.paidMicros <= 0) return false;
      return !t || (r.username ?? "").toLowerCase().includes(t) || (r.displayName ?? "").toLowerCase().includes(t);
    });
  }, [data.rows, filter, plan, q]);
  const toggle = (id: string) =>
    setOpen((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Kpi label="Used AI this month" value={whole(data.counts.usedThisMonth)} />
        <Kpi label="Near the limit" value={whole(data.counts.nearLimit)} />
        <Kpi label="At the limit" value={whole(data.counts.atLimit)} />
        <Kpi label="AI cost this month" icon={<CostIcon vendor="claude" size={13} />} value={dollars(data.counts.monthCostMicros)} />
      </div>
      <div className="flex flex-wrap items-center gap-2.5">
        <input type="search" aria-label="Search accounts" placeholder="Search by username or name" value={q} onChange={(e) => setQ(e.target.value)} className={`${fieldClass} max-w-[280px] min-w-[180px] flex-1 rounded-full px-3.5`} style={fieldStyle} />
        <Segmented value={filter} onChange={(v) => setFilter(v as Filter)} options={FILTERS} />
        <Select tone="panel" size="sm" className="w-auto min-w-[8.5rem]" aria-label="Plan" value={plan} onChange={setPlan} options={[{ value: "all", label: "All plans" }, ...data.plans.map((p) => ({ value: p.id, label: p.name }))]} />
      </div>
      {rows.length ? (
        <div className="overflow-hidden rounded-2xl border" style={card}>
          <div className={`${GRID} hidden border-b px-4 py-2.5 md:grid`} style={{ borderColor: "var(--color-border)", background: "var(--color-canvas-soft)" }} aria-hidden>
            <span className={LABEL}>Subscriber</span>
            <span className={LABEL}>Plan</span>
            <span className={LABEL}>Status</span>
            <span className={LABEL}>Usage this month</span>
            <span className={`${LABEL} text-right`}>Lifetime cost</span>
            <span className={`${LABEL} text-right`}>Paid</span>
            <span className={`${LABEL} text-right`}>Renews</span>
            <span />
          </div>
          {rows.map((r) => (
            <SubscriberLine key={r.id} r={r} planName={planName(r.plan)} open={open.has(r.id)} onToggle={() => toggle(r.id)} />
          ))}
        </div>
      ) : (
        <EmptyCard>{data.rows.length ? "No account matches." : "No account has used AI this month."}</EmptyCard>
      )}
      <p className="text-[12px] text-[color:var(--color-muted)]">Accounts that used AI this month and every live subscription, fullest first.</p>
    </div>
  );
}

/** Labelled bars on one scale, the way the plans and limit use compare. */
function Bars({ rows, format = whole }: { rows: { id: string; label: string; value: number; color: string }[]; format?: (n: number) => string }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <div className="space-y-2">
      {rows.map((r) => (
        <div key={r.id} className="flex items-center gap-3">
          <span className="w-32 shrink-0 truncate text-[12.5px] text-[color:var(--color-ink)]">{r.label}</span>
          <div className="h-3 flex-1 overflow-hidden rounded-full" style={{ background: "var(--color-chart-track)" }}>
            <div className="h-full rounded-full transition-[width] duration-500" style={{ width: `${Math.round((r.value / max) * 100)}%`, background: r.color }} />
          </div>
          <span className="w-16 shrink-0 text-right text-[12.5px] text-[color:var(--color-ink)] tabular-nums">{format(r.value)}</span>
        </div>
      ))}
    </div>
  );
}

function GraphCard({ title, right, children }: { title: string; right?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl border p-5" style={card}>
      <div className="mb-4 flex items-center justify-between gap-2">
        <h3 className="text-[11px] font-semibold tracking-widest text-[color:var(--color-ink)] uppercase">{title}</h3>
        {right}
      </div>
      {children}
    </section>
  );
}

const SERIES = ["var(--color-series-1)", "var(--color-series-2)", "var(--color-series-3)", "var(--color-series-4)", "var(--color-series-5)"];

function Statistics({ data }: { data: SubscriptionsPayload }) {
  const lines = useMemo(() => [{ id: "revenue", label: "Money in", points: data.revenueByDay, format: dollars }], [data.revenueByDay]);
  const anyRevenue = data.revenueByDay.some((d) => d.count !== 0);
  const buckets = useMemo(() => {
    const b = [0, 0, 0, 0];
    for (const r of data.rows) {
      const s = share(r);
      b[s >= 1 ? 3 : s >= 0.8 ? 2 : s >= 0.5 ? 1 : 0]! += 1;
    }
    return b;
  }, [data.rows]);
  const paying = data.revenue.paying;
  const free = Math.max(0, data.counts.accounts - paying);
  const pct = (n: number) => (data.counts.accounts ? Math.round((n / data.counts.accounts) * 100) : 0);

  return (
    <div className="space-y-5">
      <section className="rounded-2xl border p-5" style={card}>
        <div className="mb-4">
          <h2 className="text-[15px] font-semibold tracking-tight text-[color:var(--color-ink)]">Statistics</h2>
          <p className="mt-0.5 text-[13px] text-[color:var(--color-muted)]">The money at a glance, then each trend below.</p>
        </div>
        <Economics data={data} />
      </section>
      <GraphCard title="Accounts by plan" right={<span className="text-[12px] text-[color:var(--color-muted)] tabular-nums">{whole(data.counts.accounts)} total</span>}>
        <Bars rows={data.plans.map((p, i) => ({ id: p.id, label: p.name, value: p.accounts, color: SERIES[i % SERIES.length]! }))} />
      </GraphCard>
      <GraphCard title="Use of the monthly limit">
        <Bars
          rows={[
            { id: "low", label: "Under half", value: buckets[0]!, color: "var(--color-chart)" },
            { id: "half", label: "Half to 80%", value: buckets[1]!, color: "var(--color-chart-deep)" },
            { id: "near", label: "80% to the limit", value: buckets[2]!, color: "var(--color-series-4)" },
            { id: "at", label: "At the limit", value: buckets[3]!, color: "var(--color-negative)" },
          ]}
        />
      </GraphCard>
      {anyRevenue ? (
        <DayChart title="Money in by day" lines={lines} ranges={["week", "month", "year"]} height={220} />
      ) : (
        <GraphCard title="Money in by day">
          <div className="flex h-[160px] items-center justify-center text-[13px] text-[color:var(--color-muted)]">No payments yet.</div>
        </GraphCard>
      )}
      <GraphCard title="Paying and free">
        <div className="flex h-3 overflow-hidden rounded-full" style={{ background: "var(--color-chart-track)" }}>
          <div className="h-full" style={{ width: `${pct(paying)}%`, background: "var(--color-positive)" }} />
          <div className="h-full" style={{ width: `${pct(free)}%`, background: "var(--color-muted-soft)" }} />
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-[12.5px] text-[color:var(--color-ink)]">
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden className="h-2.5 w-2.5 rounded-full" style={{ background: "var(--color-positive)" }} />
            Paying <span className="text-[color:var(--color-muted)] tabular-nums">{`${whole(paying)} (${pct(paying)}%)`}</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden className="h-2.5 w-2.5 rounded-full" style={{ background: "var(--color-muted-soft)" }} />
            Free <span className="text-[color:var(--color-muted)] tabular-nums">{`${whole(free)} (${pct(free)}%)`}</span>
          </span>
        </div>
      </GraphCard>
    </div>
  );
}

function Payments({ data }: { data: SubscriptionsPayload }) {
  if (!data.payments.length) return <EmptyCard>No payments yet. They show here once billing is on.</EmptyCard>;
  return (
    <Table
      head={["Date", "Account", "Kind", "Source", "Amount"]}
      left={4}
      empty="No payments yet."
      rows={data.payments.map((p) => [
        day(p.createdAt),
        p.userId ? (
          <Link key="a" href={`/admin/users/${p.userId}`} className="underline-offset-2 hover:underline">
            {p.username ?? "No username"}
          </Link>
        ) : (
          "Deleted account"
        ),
        p.kind === "refund" ? "Refund" : "Charge",
        p.source,
        dollars(p.amountMicros),
      ])}
    />
  );
}

/**
 * Subscriptions (docs/admin.md 16): the money in against what AI costs and
 * the plans, then every account that used AI this month with how much of
 * its monthly limit it used, what it cost and what it paid, the trends,
 * and the payments. Billing is not on yet, so what was paid reads $0.
 */
export function SubscriptionsPanel() {
  const [tab, setTab] = useState<Tab>("overview");
  const { data, error, reload } = useAdminData<SubscriptionsPayload>("/api/admin/subscriptions");
  return (
    <AdminPanel title="Subscriptions" ready={!!data} error={error} reload={reload}>
      <TabCapsules id="subscriptions" label="Subscriptions" tabs={TABS} value={tab} onPick={setTab} />
      {data ? (
        <div id={`subscriptions-panel-${tab}`} role="tabpanel" aria-labelledby={`subscriptions-tab-${tab}`}>
          {tab === "overview" ? <Overview data={data} /> : tab === "subscribers" ? <Subscribers data={data} /> : tab === "statistics" ? <Statistics data={data} /> : <Payments data={data} />}
        </div>
      ) : null}
    </AdminPanel>
  );
}
