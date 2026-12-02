import { AdminShell } from "@/admin/admin-shell";
import { EmailPanel } from "@/admin/email/email-panel";
import { requireAdmin } from "@/lib/admin/guard";

export const dynamic = "force-dynamic";

export default async function EmailPage() {
  await requireAdmin();
  return (
    <AdminShell>
      <EmailPanel />
    </AdminShell>
  );
}
