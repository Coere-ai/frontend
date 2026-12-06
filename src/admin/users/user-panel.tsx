"use client";

import { useState } from "react";

import { RANGE_LABEL, type RangeKey } from "@/lib/admin/activity";
import type { UserDetailPayload } from "@/lib/admin/types";
import { ago, bytes, compact, day, dollars, whole } from "@/lib/dashboard/format";
import { Disclosure, StatusDot } from "@/stats/panel/parts";
import { limitsInForce } from "@/lib/admin/limits-in-force";
import { Kpi, Meter, Section, StatList, Table } from "@/stats/panel/ui";

import { RangeControl, useViewerZone, ZoneControl, type ZoneChoice } from "../activity/activity-controls";
import { AiBreakdown } from "../activity/ai-breakdown";
import { PeakGrid, type PeakMetric } from "../activity/peak-grid";
import { YearGraph, type DayMetric } from "../activity/year-graph";
import { AdminPanel } from "../admin-panel";
import { CostIcon } from "../cost-icons";
import { MemoryGraph } from "../memory-graph";
import { useAdminData } from "../use-admin-data";
import { Avatar } from "@/site/ui/avatar";

import { AccountActions } from "./account-actions";

const plural = (n: number, one: string, many: string) => `${compact(n)} ${Math.round(n) === 1 ? one : many}`;

const PERSON_YEAR: DayMetric[] = [
  { key: "chats", label: "Chats saved", unit: (n) => plural(n, "chat saved", "chats saved"), value: (d) => d.chatsSaved },
  { key: "tokens", label: "Tokens moved", unit: (n) => plural(n, "token sent into chats", "tokens sent into chats"), value: (d) => d.tokensSent },
  { key: "ai", label: "AI calls", unit: (n) => plural(n, "AI call", "AI calls"), value: (d) => d.aiRequests },
];

const PERSON_PEAK: PeakMetric[] = [
  { key: "moves", label: "Saves and sends", unit: (n) => plural(n, "save or send", "saves and sends"), value: (c) => c.chatsSaved + c.memorySent },
  { key: "uses", label: "All features", unit: (n) => plural(n, "use", "uses"), value: (c) => c.uses },
];

/** Their own activity, or one line when they do not share usage statistics. */
function PersonActivity({ data }: { data: UserDetailPayload }) {
  const a = data.activity;
  if (!a.ready) return <p className="text-[12.5px] text-[color:var(--color-ink)]">Their activity needs migration 20261126100000_activity.</p>;
  if (!a.shareUsage)
    return (
      <p className="text-[12.5px] text-[color:var(--color-ink)]">
        They do not share usage statistics.
      </p>
    );
  const range = RANGE_LABEL[a.range.key];
  return (
    <>
      <YearGraph title="Their last year" days={a.year} today={a.range.to} metrics={PERSON_YEAR} />
      <PeakGrid title="When they are busy" cells={a.peak} metrics={PERSON_PEAK} zone={a.tz} average={false} />
      <AiBreakdown title="What they moved where" rows={a.breakdown} rangeLabel={range} />
    </>
  );
}

/** This month's spend as a share of the limit that holds now, the gate's own first line. */
function usageText(data: UserDetailPayload): string {
  const first = limitsInForce(data.spend)[0];
  if (!first || first.limitMicros <= 0) return "No limit";
  const pct = Math.round((first.spentMicros / first.limitMicros) * 100);
  return first.spentMicros > 0 && pct === 0 ? "<1%" : `${pct}%`;
}

/** Each limit in force as a bar, with what it has spent against it. */
function UsageMeters({ data }: { data: UserDetailPayload }) {
  const lines = limitsInForce(data.spend);
  if (!lines.length) return null;
  return (
    <Section title="Usage">
      <div className="grid gap-3 rounded-2xl border p-5 md:grid-cols-2" style={{ borderColor: "var(--color-border)", background: "var(--color-surface)" }}>
        {lines.map((l) => (
          <div key={l.label} className="min-w-0">
            <div className="mb-1.5 flex items-baseline justify-between gap-3 text-[12.5px]">
              <span className="text-[color:var(--color-muted)]">{l.label}</span>
              <span className="text-[color:var(--color-ink)] tabular-nums">
                {dollars(l.spentMicros)} of {dollars(l.limitMicros)}
                {l.reached ? <span style={{ color: "var(--color-negative)" }}>, paused</span> : null}
              </span>
            </div>
            <Meter used={l.spentMicros} limit={l.limitMicros} label={l.label} wide />
          </div>
        ))}
      </div>
    </Section>
  );
}

const STATUS_WORD: Record<string, string> = { trialing: "Trial", active: "Active", past_due: "Past due", canceled: "Canceled" };

function billingHint(data: UserDetailPayload): string {
  const b = data.billing;
  if (b.subscription && b.subscription.status !== "canceled") return `${STATUS_WORD[b.subscription.status] ?? b.subscription.status}, ${dollars(b.paidMicros)} paid`;
  return b.paidMicros > 0 ? `${dollars(b.paidMicros)} paid` : "No payments yet";
}

/** The subscription and the payments, or one quiet line while there are none. */
function BillingSection({ data }: { data: UserDetailPayload }) {
  const b = data.billing;
  const s = b.subscription;
  const planName = (id: string) => data.plans.find((p) => p.id === id)?.name ?? id;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Kpi label="Plan" value={planName(s?.planId ?? data.user.plan)} />
        <Kpi label="Status" value={s ? (STATUS_WORD[s.status] ?? s.status) : "No subscription"} />
        <Kpi label="Price" value={s ? `${dollars(s.priceMicros)} a ${s.interval}` : "$0.00"} />
        <Kpi label="Renews" value={s?.renewsAt ? day(s.renewsAt) : "Not set"} />
      </div>
      <Table
        head={["Date", "Kind", "Source", "Amount"]}
        left={3}
        empty="No payments yet."
        rows={b.payments.map((p) => [day(p.createdAt), p.kind === "refund" ? "Refund" : "Charge", p.source, dollars(p.amountMicros)])}
      />
    </div>
  );
}

/**
 * One account: its figures on top (cost, what it paid, how much of its
 * limit it used), each limit as a bar, what the operator can change, then
 * folds for its activity, its subscription and payments, its devices, the
 * rest of its figures and its knowledge graph.
 */
export function UserPanel({ id }: { id: string }) {
  const viewer = useViewerZone();
  const [range, setRange] = useState<RangeKey>("30d");
  const [zoneChoice, setZoneChoice] = useState<ZoneChoice>("local");
  const tz = zoneChoice === "local" ? viewer : "UTC";
  const { data, error, reload } = useAdminData<UserDetailPayload>(`/api/admin/users/${id}?range=${range}&tz=${encodeURIComponent(tz)}`);
  const u = data?.user;
  // A feature count of someone who turned usage statistics off is never shown, not even as 0.
  const feature = (n: number) => (data?.activity.shareUsage === false ? "Not shared" : compact(n));

  const g = data?.growth;
  const grant = g?.grant;
  const line = u
    ? [u.displayName, `${u.plan} plan`, u.developer ? "developer account" : null, u.org ? `${u.org.role} of ${u.org.name}` : null, u.lastSeenAt ? `seen ${ago(u.lastSeenAt)}` : "never seen"].filter(Boolean).join(", ")
    : undefined;

  return (
    <AdminPanel
      title={u ? (u.username ?? "Account") : "Account"}
      back={{ href: "/admin/users", label: "Users" }}
      leading={u ? <Avatar src={u.avatarUrl} name={u.displayName ?? u.username} size={40} tone="admin" /> : undefined}
      line={u?.status === "suspended" ? <StatusDot tone="negative">{`Suspended. ${line}`}</StatusDot> : line}
      ready={!!data}
      error={error}
      reload={reload}
      control={
        <>
          <RangeControl value={range} onChange={setRange} />
          <ZoneControl value={zoneChoice} onChange={setZoneChoice} />
        </>
      }
    >
      {data && u ? (
        <>
          <section aria-label="Figures" className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            <Kpi label="Cost this month" icon={<CostIcon vendor="claude" size={13} />} value={dollars(data.month.costMicros)} />
            <Kpi label="Lifetime cost" icon={<CostIcon vendor="claude" size={13} />} value={dollars(data.totals.costMicros)} />
            <Kpi label="Paid all time" icon={<CostIcon vendor="revenue" size={13} />} value={dollars(data.billing.paidMicros)} line={data.billing.paidMicros > 0 ? undefined : "No payments yet"} />
            <Kpi label="Usage this month" value={usageText(data)} />
            <Kpi label="Tokens saved" value={feature(data.totals.tokensSaved)} />
            <Kpi label="Memories" value={compact(data.totals.memories)} />
          </section>
          <UsageMeters data={data} />
          <AccountActions data={data} reload={reload} />
          <div className="space-y-2.5">
            <Disclosure summary="Activity" hint={data.activity.shareUsage ? RANGE_LABEL[data.activity.range.key] : "Not shared"}>
              <div className="space-y-8">
                <PersonActivity data={data} />
              </div>
            </Disclosure>
            <Disclosure summary="Subscription and payments" hint={billingHint(data)}>
              <BillingSection data={data} />
            </Disclosure>
            <Disclosure summary="Devices" hint={`${whole(u.devices)} live`}>
              <div className="overflow-x-auto whitespace-nowrap">
                <Table
                  left={2}
                  head={["Device", "Status", "Version", "Connected", "Last used"]}
                  empty="No device has connected."
                  rows={data.devices.map((d) => [
                    <span key="n" title={`Token ending ${d.hint}`}>
                      {d.name}
                    </span>,
                    d.revokedAt ? (
                      <span key="s" title={d.revokedReason ? d.revokedReason.replace("_", " ") : undefined}>
                        <StatusDot tone="muted">{`Revoked ${day(d.revokedAt)}`}</StatusDot>
                      </span>
                    ) : (
                      <StatusDot key="s" tone="positive">
                        Live
                      </StatusDot>
                    ),
                    d.version ?? "",
                    day(d.createdAt),
                    d.lastUsedAt ? ago(d.lastUsedAt) : "Never",
                  ])}
                />
              </div>
            </Disclosure>
            <Disclosure summary="Figures and details">
              <div className="space-y-6">
                <StatList
                  items={[
                    { label: "Chats", value: compact(data.totals.chats) },
                    { label: "Requests", value: compact(data.totals.requests) },
                    { label: "Tokens used", value: compact(data.totals.tokensUsed) },
                    { label: "Context imports", value: feature(data.totals.contextImports) },
                    { label: "Transfers", value: feature(data.totals.transfers) },
                    { label: "Extractions", value: feature(data.totals.extractions) },
                    { label: "Cori chats", value: feature(data.totals.coriChats) },
                    { label: "Actions", value: feature(data.totals.actionRuns) },
                    { label: "Memory file", value: data.memory ? bytes(data.memory.bytes) : "None" },
                    { label: "Requests this month", value: whole(data.month.requests), line: `${compact(data.month.inputTokens)} input and ${compact(data.month.outputTokens)} output tokens` },
                  ]}
                />
                <StatList
                  items={[
                    { label: "Status", value: u.status },
                    { label: "Joined", value: day(u.createdAt) },
                    { label: "Memory backup", value: u.memorySync ? "On" : "Off", line: data.memory?.uploadedAt ? `Last backed up ${ago(data.memory.uploadedAt)}` : undefined },
                    { label: "Sensitive memories", value: u.includeSensitive ? "Included" : "Left out" },
                    { label: "Usage statistics", value: data.activity.shareUsage ? "Shared" : "Off" },
                    ...(g
                      ? [
                          {
                            label: "Free plan",
                            value: grant ? grant.planId : "None",
                            line: grant
                              ? `From ${grant.source === "invite" ? "an invite" : "an admin"}, ${grant.forever || !grant.endsAt ? "for good" : `until ${day(new Date(Date.parse(grant.endsAt) - 1).toISOString())}`}`
                              : undefined,
                          },
                          { label: "Credit", value: dollars(g.creditMicros) },
                          { label: "Referred", value: whole(g.joined), line: `${whole(g.qualified)} qualified` },
                        ]
                      : []),
                  ]}
                />
              </div>
            </Disclosure>
            <Disclosure summary="Knowledge graph">
              <MemoryGraph url={`/api/admin/users/${id}/memory`} what="this person's" />
            </Disclosure>
          </div>
        </>
      ) : null}
    </AdminPanel>
  );
}
