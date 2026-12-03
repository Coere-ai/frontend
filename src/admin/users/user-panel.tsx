"use client";

import Link from "next/link";
import { useState } from "react";

import { RANGE_LABEL, type RangeKey } from "@/lib/admin/activity";
import type { UserDetailPayload } from "@/lib/admin/types";
import { ago, bytes, compact, day, dollars, whole } from "@/lib/dashboard/format";
import { Kpi, Section, Table } from "@/stats/panel/ui";

import { RangeControl, useViewerZone, ZoneControl, type ZoneChoice } from "../activity/activity-controls";
import { AiBreakdown } from "../activity/ai-breakdown";
import { PeakGrid, type PeakMetric } from "../activity/peak-grid";
import { YearGraph, type DayMetric } from "../activity/year-graph";
import { AdminPanel } from "../admin-panel";
import { Card } from "../controls";
import { MemoryGraph } from "../memory-graph";
import { useAdminData } from "../use-admin-data";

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
        They do not share usage statistics, so there is no activity to show. Their AI spend above is billing and is always kept.
      </p>
    );
  const range = RANGE_LABEL[a.range.key];
  return (
    <>
      <YearGraph title="Their last year" days={a.year} today={a.range.to} metrics={PERSON_YEAR} note="Each square is a UTC day." />
      <PeakGrid
        title="When they are busy"
        cells={a.peak}
        metrics={PERSON_PEAK}
        zone={a.tz}
        average={false}
        note={`All of the last ${range} in ${a.tz}, by month as kept in UTC hours and moved by whole hours, so it is close but not exact across a change of clocks or in a zone half an hour off UTC.`}
      />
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

  return (
    <AdminPanel title={u ? (u.username ?? "Account") : "Account"} ready={!!data} error={error} reload={reload} control={<BackLink />}>
      {data && u ? (
        <>
          <p className="text-[12.5px] text-[color:var(--color-ink)]">
            {[u.displayName, `${u.plan} plan`, u.status, u.org ? `${u.org.role} of ${u.org.name}` : "no organization", `joined ${day(u.createdAt)}`, u.lastSeenAt ? `last seen ${ago(u.lastSeenAt)}` : "never seen"]
              .filter(Boolean)
              .join(", ")}
          </p>
          <section className="grid grid-cols-2 gap-3 lg:grid-cols-5">
            <Kpi label="Cost this month" value={dollars(data.month.costMicros)} />
            <Kpi label="Lifetime cost" value={dollars(data.totals.costMicros)} />
            <Kpi label="Tokens saved" value={feature(data.totals.tokensSaved)} />
            <Kpi label="Memories" value={compact(data.totals.memories)} />
            <Kpi label="Chats" value={compact(data.totals.chats)} />
            <Kpi label="Requests" value={compact(data.totals.requests)} />
            <Kpi label="Tokens used" value={compact(data.totals.tokensUsed)} />
            <Kpi label="Context imports" value={feature(data.totals.contextImports)} />
            <Kpi label="Transfers" value={feature(data.totals.transfers)} />
            <Kpi label="Extractions" value={feature(data.totals.extractions)} />
            <Kpi label="Cori chats" value={feature(data.totals.coriChats)} />
            <Kpi label="Actions" value={feature(data.totals.actionRuns)} />
            <Kpi label="Memory file" value={data.memory ? bytes(data.memory.bytes) : "None"} />
          </section>
          <p className="text-[12px] text-[color:var(--color-muted)]">
            This month: {whole(data.month.requests)} requests, {compact(data.month.inputTokens)} input and {compact(data.month.outputTokens)} output tokens.
            {data.memory?.uploadedAt ? ` Memory last backed up ${ago(data.memory.uploadedAt)}.` : ""} Backup {u.memorySync ? "on" : "off"}, sensitive memories{" "}
            {u.includeSensitive ? "included" : "left out"}, usage statistics {data.activity.shareUsage ? "shared" : "off"}.
          </p>
          {data.growth ? (
            <p className="text-[12px] text-[color:var(--color-muted)]">
              {data.growth.grant
                ? `Free ${data.growth.grant.planId} plan from ${data.growth.grant.source === "invite" ? "an invite" : "an admin"}, ${data.growth.grant.forever || !data.growth.grant.endsAt ? "for good" : `until ${day(new Date(Date.parse(data.growth.grant.endsAt) - 1).toISOString())}`}. `
                : "No free plan. "}
              Credit {dollars(data.growth.creditMicros)}. Referred {whole(data.growth.joined)}, {whole(data.growth.qualified)} qualified.
            </p>
          ) : null}
          <section aria-label="Their activity" className="space-y-8">
            <div className="flex flex-wrap items-center gap-2">
              <RangeControl value={range} onChange={setRange} />
              <ZoneControl value={zoneChoice} onChange={setZoneChoice} />
            </div>
            <PersonActivity data={data} />
          </section>
          <AccountActions data={data} reload={reload} />
          <Section title="Devices">
            <div className="overflow-x-auto whitespace-nowrap">
              <Table
                head={["Name", "Token", "Version", "Connected", "Last used", "Revoked"]}
                empty="No device has connected."
                rows={data.devices.map((d) => [
                  d.name,
                  `…${d.hint}`,
                  d.version ?? "",
                  day(d.createdAt),
                  d.lastUsedAt ? ago(d.lastUsedAt) : "Never",
                  d.revokedAt ? `${day(d.revokedAt)}${d.revokedReason ? ` (${d.revokedReason.replace("_", " ")})` : ""}` : "",
                ])}
              />
            </div>
          </Section>
          <Card title="Knowledge graph">
            <MemoryGraph url={`/api/admin/users/${id}/memory`} what="this person's" />
          </Card>
        </>
      ) : null}
    </AdminPanel>
  );
}

function BackLink() {
  return (
    <Link href="/admin/users" className="text-[12px] text-[color:var(--color-ink)] underline-offset-2 hover:underline">
      All accounts
    </Link>
  );
}
