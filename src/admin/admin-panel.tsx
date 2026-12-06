"use client";

import Link from "next/link";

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
 * the range a page shows ("All time"). `back` puts the way up ("Users")
 * above the title of a page one level down, in the same place on every
 * page; `line` is the one short line a page may have under its title;
 * `leading` sits before the title, such as an account's picture.
 */
export function AdminPanel({
  title,
  period,
  heading,
  ready,
  error,
  reload,
  control,
  back,
  line,
  leading,
  children,
}: {
  title: string;
  back?: { href: string; label: string };
  line?: React.ReactNode;
  leading?: React.ReactNode;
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
    <div className="space-y-7">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          {back ? (
            <Link href={back.href} className="mb-2 inline-flex items-center gap-1 text-[13px] text-[color:var(--color-muted)] transition-colors hover:text-[color:var(--color-ink)]">
              <svg aria-hidden width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
                <path d="m15 18-6-6 6-6" />
              </svg>
              {back.label}
            </Link>
          ) : month ? (
            <p className="mb-2 text-[14px] text-[color:var(--color-muted)]">{title}</p>
          ) : null}
          <h1 className="text-[24px] leading-[1.2] font-semibold tracking-tight text-[color:var(--color-ink)] sm:text-[26px]">
            {month ? (
              <>
                {month.month}
                {month.year ? <span className="text-[color:var(--color-muted-soft)]"> {month.year}</span> : null}
              </>
            ) : (
              <>
                {leading ? <span className="mr-3 inline-flex align-middle">{leading}</span> : null}
                {title}
              </>
            )}
          </h1>
          {line ? <p className="mt-2 truncate text-[14px] text-[color:var(--color-muted)]">{line}</p> : null}
        </div>
        <div className="flex max-w-full min-w-0 flex-wrap items-center gap-2">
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
