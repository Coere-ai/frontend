"use client";

import { useEffect, useMemo, useState } from "react";

import { setDevErrorStatus } from "@/app/(app)/admin/dev/actions";
import type { BuildsPayload } from "@/lib/admin/build-rows";
import { filterEvents, filterGroups, shownJson, shownText, devFileName, type DevPayload, type DevStatus, type KindFilter } from "@/lib/admin/dev-rows";
import { ago, whole } from "@/lib/dashboard/format";
import { MoreMenu } from "@/stats/panel/parts";
import { Kpi, Section, Segmented, TabCapsules } from "@/stats/panel/ui";

import { AdminPanel } from "../admin-panel";
import { Button, fieldClass, fieldStyle, Status, Toggle } from "../controls";
import { useAction } from "../use-action";
import { JUMP_WANTED_EVENT, wantedAnchor } from "../metrics/jump";
import { useRememberedRange } from "../metrics/range-memory";
import { useAdminData } from "../use-admin-data";
import { BUILD_RANGES, BuildsTab } from "./builds-tab";
import { DevList } from "./dev-list";
import { RulesSection } from "./rules-section";

const TABS = [
  { id: "errors", label: "Errors" },
  { id: "builds", label: "Builds" },
] as const;
type DevTab = (typeof TABS)[number]["id"];

/** The anchors on the Builds tab, so a jump to one (from Spotlight or the assistant) opens it. */
const BUILDS_ANCHORS = ["section-runs", "tile-builds", "tile-build-cost", "tile-memories-saved", "tile-cost-and-saved-nothing"];

/** The tab that holds an anchor, or null for an anchor this page does not tab. */
function tabOfAnchor(anchor: string | null): DevTab | null {
  if (!anchor) return null;
  if (anchor === "dev-tab-builds" || BUILDS_ANCHORS.includes(anchor)) return "builds";
  return anchor === "dev-tab-errors" || anchor.startsWith("tile-") || anchor.startsWith("section-") ? "errors" : null;
}

function tabFromLocation(): DevTab | null {
  if (typeof window === "undefined") return null;
  const t = new URLSearchParams(window.location.search).get("tab");
  if (TABS.some((x) => x.id === t)) return t as DevTab;
  return tabOfAnchor(wantedAnchor()) ?? tabOfAnchor(window.location.hash.slice(1) || null);
}

/** The tab bar under the title; the tab is kept in the address (?tab=builds). */
function DevTabs({ tab, onPick }: { tab: DevTab; onPick: (t: DevTab) => void }) {
  return <TabCapsules id="dev" label="Dev" tabs={TABS} value={tab} onPick={onPick} />;
}

const KINDS: { value: KindFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "errors", label: "Errors" },
  { value: "warnings", label: "Warnings" },
  { value: "server", label: "Server" },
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
 * /admin/dev (docs/admin.md, Dev), in two tabs: Errors, what browsers on
 * coere.ai and in Coere's own extension pages reported, with the Rules
 * section, and Builds, thin v4's memory builds on coere.ai (builds-tab.tsx).
 */
export function DevPanel({ extensionIds = [] }: { extensionIds?: string[] }) {
  const [tab, setTab] = useState<DevTab>("errors");

  // The address or a jump picks the tab when the page opens, and again when Spotlight or the assistant jumps to an anchor on the other tab.
  useEffect(() => {
    const open = (t: DevTab | null) => {
      if (t) setTab(t);
    };
    const follow = () => open(tabFromLocation());
    const wanted = (e: Event) => open(tabOfAnchor(String((e as CustomEvent<string>).detail ?? "")));
    follow();
    window.addEventListener("hashchange", follow);
    window.addEventListener(JUMP_WANTED_EVENT, wanted);
    return () => {
      window.removeEventListener("hashchange", follow);
      window.removeEventListener(JUMP_WANTED_EVENT, wanted);
    };
  }, []);

  const pick = (t: DevTab) => {
    setTab(t);
    const url = new URL(window.location.href);
    if (t === "errors") url.searchParams.delete("tab");
    else url.searchParams.set("tab", t);
    url.hash = "";
    window.history.replaceState(null, "", url);
  };

  const tabs = <DevTabs tab={tab} onPick={pick} />;
  return tab === "builds" ? <BuildsPanel tabs={tabs} /> : <ErrorsPanel tabs={tabs} extensionIds={extensionIds} />;
}

/** The Builds tab with its range, read from /api/admin/builds. */
function BuildsPanel({ tabs }: { tabs: React.ReactNode }) {
  const [days, setDays] = useRememberedRange<string>("dev-builds", "30");
  const { data, error, reload } = useAdminData<BuildsPayload>(`/api/admin/builds?days=${days}`);
  return (
    <AdminPanel title="Dev" ready={!!data} error={error} reload={reload} control={<Segmented value={days} onChange={setDays} options={BUILD_RANGES} />}>
      {tabs}
      {data ? (
        <div id="dev-panel-builds" role="tabpanel" aria-labelledby="dev-tab-builds" className="space-y-8">
          <BuildsTab data={data} />
        </div>
      ) : null}
    </AdminPanel>
  );
}

/**
 * The Errors tab: four tiles, the Rules section, then one line a fault,
 * grouped by fingerprint unless Group same errors is off. Copy all,
 * Download .txt and Export .json take exactly what the list shows.
 */
function ErrorsPanel({ tabs, extensionIds }: { tabs: React.ReactNode; extensionIds: string[] }) {
  const { data, error, reload } = useAdminData<DevPayload>("/api/admin/dev");
  const action = useAction(reload);
  const [kind, setKind] = useState<KindFilter>("all");
  const [status, setStatus] = useState<DevStatus>("open");
  const [grouped, setGrouped] = useState(true);
  const [copied, setCopied] = useState(false);

  const [q, setQ] = useState("");
  const needle = q.trim().toLowerCase();
  const groups = useMemo(() => filterGroups(data?.groups ?? [], kind, status).filter((g) => !needle || g.message.toLowerCase().includes(needle)), [data, kind, status, needle]);
  const events = useMemo(() => filterEvents(data?.events ?? [], kind, status).filter((e) => !needle || e.message.toLowerCase().includes(needle)), [data, kind, status, needle]);
  const all = data?.groups ?? [];
  const open = all.filter((g) => g.status === "open");
  const lastSeen = all.reduce<string | null>((m, g) => (!m || g.lastSeen > m ? g.lastSeen : m), null);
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
      {tabs}
      <div id="dev-panel-errors" role="tabpanel" aria-labelledby="dev-tab-errors" className="space-y-8">
        {data?.needsMigration ? (
          <p role="note" className="text-[13px] text-[color:var(--color-ink)]">
            Run migration 20261212000000_dev_round to collect browser errors.
          </p>
        ) : null}
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Kpi label="Errors today" value={whole(t?.errors ?? 0)} />
            <Kpi label="Warnings today" value={whole(t?.warnings ?? 0)} />
            <Kpi label="Open groups" value={whole(data?.openGroups ?? 0)} />
            <Kpi label="Users affected" value={whole(open.reduce((n, g) => n + g.users, 0))} />
          </div>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Kpi label="Signed in / anonymous" value={`${whole(t?.signedIn ?? 0)} / ${whole(t?.anonymous ?? 0)}`} />
            <Kpi label="Resolved groups" value={whole(all.length - open.length)} />
            <Kpi label="Came back" value={whole(open.filter((g) => g.cameBackAt).length)} />
            <Kpi label="Last seen" value={lastSeen ? ago(lastSeen) : "Never"} />
          </div>
        </div>
        <Section title="Errors and warnings">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <input type="search" aria-label="Search messages" placeholder="Search messages" value={q} onChange={(e) => setQ(e.target.value)} className={`${fieldClass} max-w-[280px] min-w-[180px] flex-1 rounded-full px-3.5`} style={fieldStyle} />
            <Segmented value={kind} onChange={(v) => setKind(v as KindFilter)} options={KINDS} />
            <Segmented value={status} onChange={(v) => setStatus(v as DevStatus)} options={STATUSES} />
            <span className="ml-1 inline-flex items-center gap-2">
              <span id="dev-group-label" className="text-[12px] whitespace-nowrap text-[color:var(--color-muted)]">
                Group same errors
              </span>
              <Toggle id="dev-group" on={grouped} onChange={setGrouped} labelledBy="dev-group-label" />
            </span>
          </div>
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
        <RulesSection extensionIds={extensionIds} />
      </div>
    </AdminPanel>
  );
}
