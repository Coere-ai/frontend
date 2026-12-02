import { signOut } from "@/app/(app)/admin/actions";
import { readNavCounts } from "@/lib/admin/nav-counts";

import { AdminMenu, AdminNav } from "./admin-nav";
import { CoereMark, Icon } from "./nav-icons";

function Brand() {
  return (
    <div className="flex items-center gap-2.5">
      <CoereMark />
      <span className="text-[16px] font-medium text-[color:var(--color-ink)]">Coere</span>
      <span className="text-[14px] text-[color:var(--color-muted-soft)]">Admin</span>
    </div>
  );
}

function SignOut() {
  return (
    <form action={signOut}>
      <button
        type="submit"
        className="flex h-9 w-full items-center gap-2.5 rounded-lg px-3 text-[14px] text-[color:var(--color-muted)] transition-colors hover:bg-[color:var(--color-canvas-soft)] hover:text-[color:var(--color-ink)]"
      >
        <Icon name="signOut" />
        Sign out
      </button>
    </form>
  );
}

/**
 * The frame of every signed in admin page: a sidebar with the product name,
 * the grouped sections and the way out, and the page beside it. On a phone
 * the sidebar folds into a top bar with one menu button. Server rendered;
 * each page checks the admin session itself before it renders this.
 */
export async function AdminShell({ children }: { children: React.ReactNode }) {
  const counts = await readNavCounts();
  return (
    <div className="lg:flex">
      {/* The column runs the page's full height; the sidebar inside it stays in view as the page scrolls. */}
      <div className="hidden w-[260px] shrink-0 border-r lg:block" style={{ background: "var(--color-sidebar)", borderColor: "var(--color-border)" }}>
        <aside className="sticky top-0 flex h-dvh flex-col">
          <div className="flex h-16 items-center px-6">
            <Brand />
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-3 pt-4 pb-6">
            <AdminNav counts={counts} />
          </div>
          <div className="border-t p-3" style={{ borderColor: "var(--color-border)" }}>
            <SignOut />
          </div>
        </aside>
      </div>

      <header className="border-b px-4 py-3 lg:hidden" style={{ background: "var(--color-sidebar)", borderColor: "var(--color-border)" }}>
        <div className="flex h-10 items-center justify-between gap-3">
          <Brand />
          <div className="w-auto">
            <SignOut />
          </div>
        </div>
        <div className="mt-2">
          <AdminMenu counts={counts} />
        </div>
      </header>

      <main className="min-w-0 flex-1">
        <div className="mx-auto max-w-[1440px] px-4 pt-6 pb-16 sm:px-6 lg:px-8 lg:pt-8">{children}</div>
      </main>
    </div>
  );
}
