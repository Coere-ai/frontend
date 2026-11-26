"use client";

import { useSyncExternalStore } from "react";

import { RANGE_LABEL, RANGES, type RangeKey } from "@/lib/admin/activity";
import { Segmented } from "@/stats/panel/ui";

/**
 * The one row of controls above the activity: the range every number reads
 * over, and the time zone the peak times are grouped in. The zone switch is
 * UTC or the viewer's own zone, named, so the operator always knows which
 * clock a peak is on.
 */

const noop = () => () => {};

/** The viewer's time zone by name; UTC on the server and before hydration. */
export function useViewerZone(): string {
  return useSyncExternalStore(
    noop,
    () => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
    () => "UTC",
  );
}

export function RangeControl({ value, onChange }: { value: RangeKey; onChange: (v: RangeKey) => void }) {
  return (
    <div role="group" aria-label="Range">
      <Segmented value={value} onChange={(v) => onChange(v as RangeKey)} options={RANGES.map((r) => ({ value: r, label: RANGE_LABEL[r] }))} />
    </div>
  );
}

/** "utc" or "local": what the switch holds. The zone itself is `useViewerZone()`. */
export type ZoneChoice = "utc" | "local";

export function ZoneControl({ value, onChange }: { value: ZoneChoice; onChange: (v: ZoneChoice) => void }) {
  const zone = useViewerZone();
  if (zone === "UTC") return null;
  return (
    <div role="group" aria-label="Time zone">
      <Segmented
        value={value}
        onChange={(v) => onChange(v as ZoneChoice)}
        options={[
          { value: "utc", label: "UTC" },
          { value: "local", label: zone.replace(/_/g, " ") },
        ]}
      />
    </div>
  );
}

/** A metric switch over a chart: the choices and which is on. */
export function MetricControl<K extends string>({ label, value, onChange, options }: { label: string; value: K; onChange: (v: K) => void; options: { value: K; label: string }[] }) {
  return (
    <div role="group" aria-label={label}>
      <Segmented value={value} onChange={(v) => onChange(v as K)} options={options} />
    </div>
  );
}
