"use client";

import { Select } from "@/components/ui/select";
import type { PageOption } from "@/lib/analytics/types";

/** The value the select uses for the whole site. Not a path, so it cannot
 *  collide with one. */
const ALL = "*";

/**
 * Choose which page the dashboard is about.
 *
 * The site's dropdown in the panel's compact size, beside the switches: a
 * page list can grow long, so it scrolls past its height and type ahead
 * jumps to a page by name. Each option shows its view count in the window,
 * so the busy pages are easy to spot.
 */
export function PagePicker({
  value,
  options,
  onChange,
}: {
  value: string | null;
  options: PageOption[];
  onChange: (path: string | null) => void;
}) {
  // A page picked from the URL may not be in the list yet (no traffic and not
  // in the registry). Keep it selectable instead of silently showing "All".
  const listed = value === null || options.some((o) => o.path === value);
  const all: PageOption[] = listed ? options : [{ path: value, label: value, views: 0 }, ...options];

  return (
    <Select
      tone="panel"
      size="sm"
      className="w-auto max-w-[16rem] min-w-[9rem]"
      fieldClassName="gap-1.5 rounded-md py-1 pr-2 pl-2.5 text-[11.5px]"
      aria-label="Page"
      value={value ?? ALL}
      onChange={(path) => onChange(path === ALL ? null : path)}
      options={[{ value: ALL, label: "All pages" }, ...all.map((o) => ({ value: o.path, label: `${o.label} (${o.views.toLocaleString()})` }))]}
    />
  );
}
