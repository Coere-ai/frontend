"use client";

import { useMemo, useState } from "react";

import { INTEREST_LIST_NAMES, INTEREST_LISTS, type InterestList } from "@/lib/admin/interest-lists";
import type { InterestedPayload } from "@/lib/admin/types";
import { ago, day, whole } from "@/lib/dashboard/format";
import { MoreMenu, useShowMore } from "@/stats/panel/parts";
import { Kpi, Section, Table } from "@/stats/panel/ui";

import { AdminPanel } from "../admin-panel";
import { DayChart } from "../day-chart";
import { useAdminData } from "../use-admin-data";

/** The table holds the newest this many, 25 in view; the CSV holds every one. */
const SHOWN = 500;

/** The panel's segmented switch, with each list's count beside its name. */
function ListSwitch({ value, counts, onChange }: { value: InterestList; counts: Record<InterestList, number> | null; onChange: (l: InterestList) => void }) {
  return (
    <div role="tablist" aria-label="Lists" className="inline-flex max-w-full overflow-x-auto rounded-lg border p-0.5" style={{ borderColor: "var(--color-border)", background: "var(--color-surface)" }}>
      {INTEREST_LISTS.map((l) => {
        const on = l === value;
        return (
          <button
            key={l}
            type="button"
            role="tab"
            aria-selected={on}
            onClick={() => onChange(l)}
            className="flex shrink-0 items-center gap-1.5 rounded-md px-2.5 py-1 text-[12px] whitespace-nowrap transition-colors"
            style={on ? { background: "var(--color-raised)", color: "var(--color-ink)", boxShadow: "inset 0 1px 0 var(--color-highlight), 0 0 0 1px var(--color-border)" } : { color: "var(--color-muted)" }}
          >
            {INTEREST_LIST_NAMES[l]}
            {counts ? (
              <span className="text-[12px] tabular-nums" style={{ color: "var(--color-muted-soft)" }}>
                {whole(counts[l])}
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

/**
 * Who is interested: developers on the waitlist, and people waiting for
 * Coere Connect or Coere for Teams. Each list has its count, its count by
 * day, the newest entries and its CSV; Export all is every list in one file
 * with a product column.
 */
export function InterestedPanel({ initial }: { initial: InterestList }) {
  const [list, setList] = useState<InterestList>(initial);
  const { data, error, reload } = useAdminData<InterestedPayload>(`/api/admin/interested?list=${list}`);
  // The last answer stays on screen while the next loads; it is drawn only for its own list.
  const shown = data && data.list === list ? data : null;
  const lines = useMemo(() => (shown ? [{ id: "joined", label: "Joined", points: shown.byDay }] : []), [shown]);
  const newest = useShowMore(shown?.rows.slice(0, SHOWN) ?? [], 25);
  const sum = (days: number) => (shown ? shown.byDay.slice(-days).reduce((s, d) => s + d.count, 0) : 0);

  const pick = (l: InterestList) => {
    setList(l);
    window.history.replaceState(null, "", `?list=${l}`);
  };

  const control = (
    <>
      <ListSwitch value={list} counts={data?.counts ?? null} onChange={pick} />
      <MoreMenu
        label="Download"
        text="Download"
        items={[
          { label: "Download CSV", href: `/api/admin/interested/csv?list=${list}`, download: true },
          { label: "Export all lists", href: "/api/admin/interested/csv?list=all", download: true },
        ]}
      />
    </>
  );

  return (
    <AdminPanel title="Interested" ready={!!shown} error={error} reload={reload} control={control}>
      {shown ? (
        <>
          <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Kpi label={list === "developers" ? "On the waitlist" : "Interested"} value={whole(shown.total)} />
            <Kpi label="Last 7 days" value={whole(sum(7))} />
            <Kpi label="Last 30 days" value={whole(sum(30))} />
            <Kpi label="Newest" value={shown.rows[0] ? ago(shown.rows[0].createdAt) : "None yet"} />
          </section>
          <DayChart title="Joined by day" lines={lines} />
          <Section title="Newest">
            <Table
              left={2}
              nowrap
              head={["Email", "From", "Joined"]}
              empty={list === "developers" ? "Nobody has joined yet." : "Nobody has said they are interested yet."}
              rows={newest.shown.map((r) => [r.email, <span key="from" className="text-[color:var(--color-muted)]">{r.source ?? ""}</span>, day(r.createdAt)])}
            />
            {newest.more}
          </Section>
        </>
      ) : null}
    </AdminPanel>
  );
}
