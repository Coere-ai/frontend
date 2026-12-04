"use client";

import type { PageStat } from "@/lib/analytics/types";

import { formatDuration } from "../charts/format";

import { useShowMore } from "./parts";
import { PREVIEW_ROWS } from "./place-block";
import { EmptyCard, Table } from "./ui";

/**
 * Every page as the way into one of them: where people landed, how long
 * they stayed, how far they scrolled and which part held them longest. Each
 * row opens that page's own dashboard. The first rows show; the rest are
 * one click away.
 */
export function PagesOverview({
  pages,
  onPick,
}: {
  pages: PageStat[];
  onPick: (path: string) => void;
}) {
  const { shown, more } = useShowMore(pages, PREVIEW_ROWS + 2);
  if (pages.length === 0) return <EmptyCard>No page views yet.</EmptyCard>;

  return (
    <div className="space-y-6">
      <div>
        <Table
          left={2}
          head={["Page", "Most read section", "Views", "Avg time", "Scroll"]}
          empty="No page views yet."
          onRowClick={(i) => onPick(shown[i]!.path)}
          rows={shown.map((p) => [
            <button
              key="p"
              type="button"
              onClick={(e) => {
                // The row handles the click; this keeps the keyboard path.
                e.stopPropagation();
                onPick(p.path);
              }}
              title={p.path}
              className="text-left underline-offset-2 hover:underline"
            >
              {p.label}
            </button>,
            p.topSection ? (
              <span key="s" title={`${formatDuration(p.topSection.totalSeconds)} read in total`}>
                {p.topSection.label}
              </span>
            ) : (
              <span key="s" className="text-[color:var(--color-muted-soft)]">
                Not yet
              </span>
            ),
            p.views.toLocaleString(),
            formatDuration(p.avgSeconds),
            `${p.avgScroll}%`,
          ])}
        />
        {more}
      </div>
    </div>
  );
}
