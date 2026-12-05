"use client";

import { useMemo, useState } from "react";

import { filterRuns, type BuildFilter, type BuildsPayload } from "@/lib/admin/build-rows";
import { dollars, whole } from "@/lib/dashboard/format";
import { Kpi, Section, Segmented } from "@/stats/panel/ui";

import { BuildsList } from "./builds-list";

const FILTERS: { value: BuildFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "empty", label: "Saved nothing" },
  { value: "active", label: "Active" },
  { value: "failed", label: "Failed" },
];

/** The ranges the tab offers, as the page's switch writes them. */
export const BUILD_RANGES = [
  { value: "7", label: "7 days" },
  { value: "30", label: "30 days" },
  { value: "90", label: "90 days" },
];

/**
 * The Dev page's Builds tab (coere-v2 docs/design/v4-thin.md 8.8): thin
 * v4's memory builds on coere.ai, started in the range. Four tiles, then
 * one line a run. Saved nothing picks the runs that cost money and added
 * no memory. Picking Only this account on a run keeps that account's runs.
 */
export function BuildsTab({ data }: { data: BuildsPayload }) {
  const [filter, setFilter] = useState<BuildFilter>("all");
  const [account, setAccount] = useState<{ id: string; name: string } | null>(null);
  const runs = useMemo(() => filterRuns(data.runs, filter, account?.id ?? null), [data.runs, filter, account]);
  const s = data.summary;
  return (
    <>
      {data.needsMigration ? (
        <p role="note" className="text-[13px] text-[color:var(--color-ink)]">
          Run migration 20261213000000_thin_v4 to read builds.
        </p>
      ) : null}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Kpi label="Builds" value={whole(s.runs)} />
        <Kpi label="Build cost" value={dollars(s.costMicros)} />
        <Kpi label="Memories saved" value={whole(s.memories)} />
        <Kpi label="Cost and saved nothing" value={whole(s.costlyEmpty)} tone={s.costlyEmpty ? "down" : "flat"} change={s.costlyEmpty ? "Look at these" : undefined} />
      </div>
      <Section
        title="Runs"
        control={
          <div className="flex flex-wrap items-center gap-2">
            {account ? (
              <button
                type="button"
                onClick={() => setAccount(null)}
                className="rounded-md border px-2 py-1 text-[12px] text-[color:var(--color-ink)] transition-colors hover:bg-[color:var(--color-canvas-soft)]"
                style={{ borderColor: "var(--color-border)" }}
                aria-label={`Show every account, not only ${account.name}`}
              >
                {account.name} ×
              </button>
            ) : null}
            <Segmented value={filter} onChange={(v) => setFilter(v as BuildFilter)} options={FILTERS} />
          </div>
        }
      >
        <BuildsList runs={runs} anyAtAll={data.runs.length > 0} onAccount={(id, name) => setAccount({ id, name })} />
      </Section>
    </>
  );
}
