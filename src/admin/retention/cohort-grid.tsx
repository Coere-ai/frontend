"use client";

import { bucketLabel, cohortWidth, pct } from "@/lib/admin/growth-view";
import type { Cohort } from "@/lib/admin/retention-rows";
import { whole } from "@/lib/dashboard/format";
import { EmptyCard, headCellClass } from "@/stats/panel/ui";

import { HeatLegend } from "../activity/year-graph";
import { heatColor, heatLevel, heatThresholds } from "../activity/heat-scale";

/**
 * The weekly cohorts as a table: a row per sign up week with its size,
 * then the share active in each week N after it. Every cell prints its
 * share in the text colour, over a bar in the heat ramp's step for it, so
 * the words always read at full contrast and the colour only adds the
 * pattern. Weeks that have not come yet are blank.
 */
export function CohortGrid({ cohorts }: { cohorts: Cohort[] }) {
  const width = cohortWidth(cohorts);
  const thresholds = heatThresholds(cohorts.flatMap((c) => c.shares.map((s) => (s === null ? 0 : s * 100))));
  if (!cohorts.length || width === 0) return <EmptyCard>No cohorts in this range.</EmptyCard>;
  const weeks = Array.from({ length: width }, (_, i) => i);
  return (
    <div>
      <div className="overflow-x-auto rounded-2xl border" style={{ borderColor: "var(--color-border)", background: "var(--color-surface)" }}>
        <table className="w-full text-[12px]">
          <caption className="sr-only">Weekly sign up cohorts: the share of each week&apos;s accounts active in each week after it</caption>
          <thead>
            <tr>
              <th scope="col" className={`${headCellClass} sticky left-0 text-left`} style={{ background: "var(--color-surface)" }}>
                Signed up
              </th>
              <th scope="col" className={`${headCellClass} text-right`}>
                Accounts
              </th>
              {weeks.map((n) => (
                <th key={n} scope="col" className={`${headCellClass} min-w-[3.25rem] text-right`}>
                  Week {n}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {cohorts.map((c) => (
              <tr key={c.cohort} className="border-t" style={{ borderColor: "var(--color-rule-subtle)" }}>
                <th scope="row" className="sticky left-0 px-3 py-2 text-left font-normal whitespace-nowrap text-[color:var(--color-ink)]" style={{ background: "var(--color-surface)" }}>
                  {bucketLabel(c.cohort, "week").replace("Week of ", "")}
                </th>
                <td className="px-3 py-2 text-right tabular-nums text-[color:var(--color-ink)]">{whole(c.size)}</td>
                {weeks.map((n) => {
                  const share = n < c.shares.length ? c.shares[n] : undefined;
                  if (share === undefined) return <td key={n} className="px-1.5 py-2" aria-label="Not yet" />;
                  const level = heatLevel(share === null ? 0 : share * 100, thresholds);
                  return (
                    <td key={n} className="px-1.5 py-2 text-right tabular-nums text-[color:var(--color-ink)]" title={`${whole(c.active[n] ?? 0)} of ${whole(c.size)} active`}>
                      {pct(share, "")}
                      <span aria-hidden="true" className="mt-1 block h-1.5 rounded-[2px]" style={{ background: heatColor(level), boxShadow: level === 0 ? "inset 0 0 0 1px var(--color-heat-edge)" : undefined }} />
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <HeatLegend thresholds={thresholds} format={(v) => `${Math.round(v)}%`} />
    </div>
  );
}
