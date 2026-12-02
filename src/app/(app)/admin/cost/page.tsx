import { redirect } from "next/navigation";

import { requireAdmin } from "@/lib/admin/guard";

export const dynamic = "force-dynamic";

/** Cost is now the Spending page. */
export default async function CostPage() {
  await requireAdmin();
  redirect("/admin/spending");
}
