import { AdminShell } from "@/admin/admin-shell";
import { CustomPanel } from "@/admin/custom/custom-panel";
import { requireAdmin } from "@/lib/admin/guard";

export const dynamic = "force-dynamic";

export default async function CustomPage() {
  await requireAdmin();
  return (
    <AdminShell>
      <CustomPanel />
    </AdminShell>
  );
}
