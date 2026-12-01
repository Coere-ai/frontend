import { AdminShell } from "@/admin/admin-shell";
import { SpendingPanel } from "@/admin/spending/spending-panel";
import { requireAdmin } from "@/lib/admin/guard";

export const dynamic = "force-dynamic";

export default async function SpendingPage() {
  await requireAdmin();
  return (
    <AdminShell>
      <SpendingPanel />
    </AdminShell>
  );
}
