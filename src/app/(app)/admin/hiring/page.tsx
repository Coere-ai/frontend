import { AdminShell } from "@/admin/admin-shell";
import { HiringPanel } from "@/admin/requests/hiring-panel";
import { requireAdmin } from "@/lib/admin/guard";

export const dynamic = "force-dynamic";

export default async function HiringPage() {
  await requireAdmin();
  return (
    <AdminShell>
      <HiringPanel />
    </AdminShell>
  );
}
