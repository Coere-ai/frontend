import { AdminShell } from "@/admin/admin-shell";
import { InboxPanel } from "@/admin/requests/inbox-panel";
import { requireAdmin } from "@/lib/admin/guard";

export const dynamic = "force-dynamic";

export default async function InboxPage() {
  await requireAdmin();
  return (
    <AdminShell>
      <InboxPanel />
    </AdminShell>
  );
}
