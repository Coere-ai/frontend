import { AdminShell } from "@/admin/admin-shell";
import { GrowthPanel } from "@/admin/growth/growth-panel";
import { requireAdmin } from "@/lib/admin/guard";

export const dynamic = "force-dynamic";

export default async function GrowthPage() {
  await requireAdmin();
  return (
    <AdminShell>
      <GrowthPanel />
    </AdminShell>
  );
}
