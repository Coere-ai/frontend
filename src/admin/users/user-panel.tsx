"use client";

import { useState } from "react";

import { RANGE_LABEL, type RangeKey } from "@/lib/admin/activity";
import type { UserDetailPayload } from "@/lib/admin/types";
import { ago, bytes, compact, day, dollars, whole } from "@/lib/dashboard/format";
import { Disclosure, StatusDot } from "@/stats/panel/parts";
import { Kpi, Section, StatList, Table } from "@/stats/panel/ui";

import { RangeControl, useViewerZone, ZoneControl, type ZoneChoice } from "../activity/activity-controls";
import { AiBreakdown } from "../activity/ai-breakdown";
import { PeakGrid, type PeakMetric } from "../activity/peak-grid";
import { YearGraph, type DayMetric } from "../activity/year-graph";
import { AdminPanel } from "../admin-panel";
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

/**
 * One account: its running totals, this month, its memory file, its own
 * activity (a year graph, peak times and what it moved where), its devices,
 * what the operator can change, and its knowledge graph behind a button.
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
          <section aria-label="Figures" className="space-y-4">
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Kpi label="Cost this month" value={dollars(data.month.costMicros)} />
              <Kpi label="Lifetime cost" value={dollars(data.totals.costMicros)} />
              <Kpi label="Tokens saved" value={feature(data.totals.tokensSaved)} />
              <Kpi label="Memories" value={compact(data.totals.memories)} />
            </div>
            <Disclosure summary="More figures and details">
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
          </section>
          <section aria-label="Their activity" className="space-y-8">
            <PersonActivity data={data} />
          </section>
          <AccountActions data={data} reload={reload} />
          <Section title="Devices">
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
          </Section>
          <Section title="Knowledge graph">
            <MemoryGraph url={`/api/admin/users/${id}/memory`} what="this person's" />
          </Section>
        </>
      ) : null}
    </AdminPanel>
  );
}
