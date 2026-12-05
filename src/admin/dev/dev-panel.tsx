"use client";

import { useMemo, useState } from "react";

import { setDevErrorStatus } from "@/app/(app)/admin/dev/actions";
import { filterEvents, filterGroups, shownJson, shownText, devFileName, type DevPayload, type DevStatus, type KindFilter } from "@/lib/admin/dev-rows";
import { whole } from "@/lib/dashboard/format";
import { MoreMenu } from "@/stats/panel/parts";
import { Kpi, Section, Segmented } from "@/stats/panel/ui";

import { AdminPanel } from "../admin-panel";
import { Button, Status, Toggle } from "../controls";
import { useAction } from "../use-action";
import { useAdminData } from "../use-admin-data";
import { DevList } from "./dev-list";
import { RulesSection } from "./rules-section";

const KINDS: { value: KindFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "errors", label: "Errors" },
  { value: "warnings", label: "Warnings" },
];

const STATUSES: { value: DevStatus; label: string }[] = [
  { value: "open", label: "Open" },
  { value: "resolved", label: "Resolved" },
];

/** Saves text as a file the browser downloads. */
function download(text: string, name: string, type: string): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * /admin/dev: what browsers on coere.ai and in Coere's own extension pages
 * reported (docs/admin.md, Dev). Four tiles, then one line a fault,
 * grouped by fingerprint unless Group same errors is off. Copy all,
 * Download .txt and Export .json take exactly what the list shows. The
 * Rules section sits between the tiles and the list.
 */
export function DevPanel({ extensionIds = [] }: { extensionIds?: string[] }) {
  const { data, error, reload } = useAdminData<DevPayload>("/api/admin/dev");
  const action = useAction(reload);
  const [kind, setKind] = useState<KindFilter>("all");
  const [status, setStatus] = useState<DevStatus>("open");
  const [grouped, setGrouped] = useState(true);
  const [copied, setCopied] = useState(false);

  const groups = useMemo(() => filterGroups(data?.groups ?? [], kind, status), [data, kind, status]);
  const events = useMemo(() => filterEvents(data?.events ?? [], kind, status), [data, kind, status]);
  const view = () => ({ grouped, groups, events, kind, status, now: new Date().toISOString() });
  const empty = grouped ? groups.length === 0 : events.length === 0;

  const copyAll = () =>
    navigator.clipboard.writeText(shownText(view())).then(
      () => {
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1500);
      },
      () => setCopied(false),
    );

  const control = (
    <>
      <Button type="button" onClick={copyAll} disabled={!data || empty}>
        {copied ? "Copied" : "Copy all"}
      </Button>
      <MoreMenu
        label="Export"
        text="Export"
        items={[
          { label: "Download .txt", disabled: !data || empty, onSelect: () => download(shownText(view()), devFileName(view().now, "txt"), "text/plain;charset=utf-8") },
          { label: "Download .json", disabled: !data || empty, onSelect: () => download(shownJson(view()), devFileName(view().now, "json"), "application/json") },
        ]}
      />
    </>
  );

  const t = data?.today;
  return (
    <AdminPanel title="Dev" ready={!!data} error={error} reload={reload} control={control}>
      {data?.needsMigration ? (
        <p role="note" className="text-[13px] text-[color:var(--color-ink)]">
          Run migration 20261212000000_dev_round to collect browser errors.
        </p>
      ) : null}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Kpi label="Errors today" value={whole(t?.errors ?? 0)} />
        <Kpi label="Warnings today" value={whole(t?.warnings ?? 0)} />
        <Kpi label="Signed in / anonymous" value={`${whole(t?.signedIn ?? 0)} / ${whole(t?.anonymous ?? 0)}`} />
        <Kpi label="Open groups" value={whole(data?.openGroups ?? 0)} />
      </div>
      <RulesSection extensionIds={extensionIds} />
      <Section
        title="Errors and warnings"
        control={
          <div className="flex flex-wrap items-center gap-2">
            <Segmented value={kind} onChange={(v) => setKind(v as KindFilter)} options={KINDS} />
            <Segmented value={status} onChange={(v) => setStatus(v as DevStatus)} options={STATUSES} />
            <span className="ml-1 inline-flex items-center gap-2">
              <span id="dev-group-label" className="text-[12px] whitespace-nowrap text-[color:var(--color-muted)]">
                Group same errors
              </span>
              <Toggle id="dev-group" on={grouped} onChange={setGrouped} labelledBy="dev-group-label" />
            </span>
          </div>
        }
      >
        <DevList
          grouped={grouped}
          groups={groups}
          events={events}
          anyAtAll={(data?.groups.length ?? 0) > 0}
          pending={action.pending}
          onStatus={(fingerprint, next) => action.run(() => setDevErrorStatus(fingerprint, next))}
        />
        <div className="mt-3">
          <Status text={action.message} />
        </div>
      </Section>
    </AdminPanel>
  );
}
