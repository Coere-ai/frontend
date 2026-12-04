"use client";

import type { InvitesPayload } from "@/lib/admin/invites";

import { AdminPanel } from "../admin-panel";
import { useAdminData } from "../use-admin-data";
import { InviteForm } from "./invite-form";
import { InviteLockCard } from "./invite-lock-card";
import { InviteTable } from "./invite-table";

/** /admin/custom: personal invite links for the exclusive early user program. */
export function CustomPanel() {
  const { data, error, reload } = useAdminData<InvitesPayload>("/api/admin/custom");
  return (
    <AdminPanel title="Custom" ready={!!data} error={error} reload={reload}>
      <p className="-mt-4 text-[14px] text-[color:var(--color-muted)]">Personal invite links for the exclusive early user program.</p>
      <InviteLockCard />
      {data?.needsMigration ? (
        <p role="note" className="text-[13px] text-[color:var(--color-ink)]">
          Run migration 14 to make invites.
        </p>
      ) : null}
      <InviteForm onMade={reload} disabled={Boolean(data?.needsMigration)} />
      {data && !data.needsMigration ? <InviteTable invites={data.invites} reload={reload} /> : null}
    </AdminPanel>
  );
}
