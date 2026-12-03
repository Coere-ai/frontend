import { AdminShell } from "@/admin/admin-shell";
import { requireAdmin } from "@/lib/admin/guard";

export const dynamic = "force-dynamic";

/** /admin/retention. The figures arrive in the next step, from the readers in src/lib/admin/retention.ts. */
export default async function RetentionPage() {
  await requireAdmin();
  return (
    <AdminShell>
      <div className="space-y-8">
        <h1 className="text-[28px] leading-[1.15] font-normal text-[color:var(--color-ink)] sm:text-[32px]">Retention</h1>
        <p className="rounded-2xl border p-5 text-[13px] text-[color:var(--color-muted)]" style={{ borderColor: "var(--color-border)", background: "var(--color-surface)" }}>
          Coming next: cohorts, D1, D7 and D30, installs kept, joins against leaves, and why people remove Coere.
        </p>
      </div>
    </AdminShell>
  );
}
