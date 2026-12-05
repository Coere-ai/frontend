import { cookies } from "next/headers";

import { AdminShell } from "@/admin/admin-shell";
import { DevPanel } from "@/admin/dev/dev-panel";
import { requireAdmin } from "@/lib/admin/guard";
import { helloCandidates } from "@/lib/dashboard/host/frame-id";
import { EXTENSION_COOKIE } from "@/lib/supabase/cookie-options";

export const dynamic = "force-dynamic";

export default async function DevPage() {
  await requireAdmin();
  // The ids this browser's Coere may have, for the Rules section's Publish rules button.
  const cookie = (await cookies()).get(EXTENSION_COOKIE)?.value;
  const extensionIds = helloCandidates(cookie, { ids: process.env.COERE_EXTENSION_IDS, production: process.env.NODE_ENV === "production" });
  return (
    <AdminShell>
      <DevPanel extensionIds={extensionIds} />
    </AdminShell>
  );
}
