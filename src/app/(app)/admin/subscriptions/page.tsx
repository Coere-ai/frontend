import { AdminShell } from "@/admin/admin-shell";
import { SubscriptionsPanel } from "@/admin/subscriptions/subscriptions-panel";
import { requireAdmin } from "@/lib/admin/guard";

export const dynamic = "force-dynamic";

export default async function SubscriptionsPage() {
  await requireAdmin();
  return (
    <AdminShell>
      <SubscriptionsPanel />
    </AdminShell>
  );
}
