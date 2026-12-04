import { AdminShell } from "@/admin/admin-shell";
import { AccessPanel } from "@/admin/requests/access-panel";
import { requireAdmin } from "@/lib/admin/guard";

export const dynamic = "force-dynamic";

export default async function AccessPage() {
  await requireAdmin();
  return (
    <AdminShell>
      <AccessPanel />
    </AdminShell>
  );
}
