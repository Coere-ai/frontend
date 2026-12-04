"use client";

import { RefreshButton } from "@/stats/charts/refresh-button";

import { monthParts } from "./period";
import { ADMIN_POLL_MS } from "./use-admin-data";

/**
 * The top of every admin section: its name, its title, anything the page
 * puts beside it, and the refresh button, then the body once the data is
 * in. Until then it says it is loading, or shows the route's own error.
 *
 * `period` titles the page with the current UTC month, "December 2026",
 * with the section's name above it, for the pages that count a month.
 * `heading` titles it with the page's own words in the same way, such as
 * the range a page shows ("All time").
 */
export function AdminPanel({
  title,
  period,
  heading,
  ready,
  error,
  reload,
  control,
  children,
}: {
  title: string;
  period?: boolean;
  heading?: { main: string; soft?: string };
  ready: boolean;
  error: string | null;
  reload: () => void;
  control?: React.ReactNode;
  children: React.ReactNode;
}) {
  const month = heading ? { month: heading.main, year: heading.soft } : period ? monthParts() : null;
  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          {month ? <p className="mb-2 text-[14px] text-[color:var(--color-muted)]">{title}</p> : null}
          <h1 className="text-[28px] leading-[1.15] font-normal text-[color:var(--color-ink)] sm:text-[32px]">
            {month ? (
              <>
                {month.month}
                {month.year ? <span className="text-[color:var(--color-muted-soft)]"> {month.year}</span> : null}
              </>
            ) : (
              title
            )}
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {control}
          <RefreshButton onRefresh={reload} intervalSec={ADMIN_POLL_MS / 1000} />
        </div>
      </header>
      {error ? (
        <p role="alert" className="text-[13px] font-medium text-[color:var(--color-ink)]">
          {error}
        </p>
      ) : null}
      {ready ? children : error ? null : <p className="text-[13px] text-[color:var(--color-muted)]">Loading…</p>}
    </div>
  );
}
