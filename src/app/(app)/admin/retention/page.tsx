import { AdminShell } from "@/admin/admin-shell";
import { RetentionPanel } from "@/admin/retention/retention-panel";
import { requireAdmin } from "@/lib/admin/guard";

export const dynamic = "force-dynamic";

export default async function RetentionPage() {
  await requireAdmin();
  return (
    <AdminShell>
      <RetentionPanel />
    </AdminShell>
  );
}
