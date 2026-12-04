import { AdminShell } from "@/admin/admin-shell";
import { DevPanel } from "@/admin/dev/dev-panel";
import { requireAdmin } from "@/lib/admin/guard";

export const dynamic = "force-dynamic";

export default async function DevPage() {
  await requireAdmin();
  return (
    <AdminShell>
      <DevPanel />
    </AdminShell>
  );
}
