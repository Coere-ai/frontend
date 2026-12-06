import { notFound } from "next/navigation";

import { AdminShell } from "@/admin/admin-shell";
import { requireAdmin } from "@/lib/admin/guard";

export const dynamic = "force-dynamic";

/**
 * A section the sidebar lists whose own page this build does not have yet.
 * A page of the section's own (app/(app)/admin/email/page.tsx) takes its
 * place as soon as it exists, since a fixed path wins over this one. Any
 * other name is a plain 404.
 */
const PENDING: Readonly<Record<string, { title: string; line: string }>> = {
  email: { title: "Email", line: "Email is not set up yet" },
};

export default async function PendingPanelPage({ params }: PageProps<"/admin/[panel]">) {
  await requireAdmin();
  const { panel } = await params;
  const page = Object.hasOwn(PENDING, panel) ? PENDING[panel] : undefined;
  if (!page) notFound();
  return (
    <AdminShell>
      <div className="space-y-8">
        <h1 className="text-[24px] leading-[1.2] font-semibold tracking-tight text-[color:var(--color-ink)] sm:text-[26px]">{page.title}</h1>
        <p className="rounded-2xl border p-5 text-[13px] text-[color:var(--color-muted)]" style={{ borderColor: "var(--color-border)", background: "var(--color-surface)" }}>
          {page.line}
        </p>
      </div>
    </AdminShell>
  );
}
