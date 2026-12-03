"use client";

import { useState } from "react";

import { AdminPanel } from "../admin-panel";
import { ReferralsReview } from "./referrals-review";

/**
 * /admin/growth. The figures arrive in the next step, from the readers in
 * src/lib/admin/growth.ts; the referral review works now.
 */
export function GrowthPanel() {
  const [tick, setTick] = useState(0);
  return (
    <AdminPanel title="Growth" ready error={null} reload={() => setTick((t) => t + 1)}>
      <p className="rounded-2xl border p-5 text-[13px] text-[color:var(--color-muted)]" style={{ borderColor: "var(--color-border)", background: "var(--color-surface)" }}>
        Coming next: sign ups, sources, the funnel, active people, usage, tokens and time saved, and timings.
      </p>
      <ReferralsReview refresh={tick} />
    </AdminPanel>
  );
}
