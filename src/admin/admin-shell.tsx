import { headers } from "next/headers";

import { signOut } from "@/app/(app)/admin/actions";

import { BrandLockup } from "@/site/nav/brand-lockup";

import { AdminMenu, AdminNav } from "./admin-nav";
import { AssistantSpace } from "./assistant/assistant-space";
import { Icon } from "./nav-icons";
import { ResizeHandle } from "./resize-handle";
import { FRAME_ID, NAV_SIZE, SIDEBAR_WIDTH_SCRIPT } from "./sidebar-size";
import { AdminTools, TOOL_TILE_CLASS, TOOL_TILE_STYLE, ToolButtons } from "./tools/admin-tools";

/** The site navbar's text logo, white since the panel is always dark. */
function Brand() {
  return (
    <div role="img" aria-label="Coere">
      <BrandLockup white />
    </div>
  );
}

function SignOut({ tile = false }: { tile?: boolean }) {
  return (
    <form action={signOut}>
      <button type="submit" title="Sign out of the admin panel" className={tile ? TOOL_TILE_CLASS : "flex h-9 w-full items-center gap-2.5 rounded-lg px-3 text-[14px] text-[color:var(--color-muted)] transition-colors hover:bg-[color:var(--color-canvas-soft)] hover:text-[color:var(--color-ink)]"} style={tile ? TOOL_TILE_STYLE : undefined}>
        <Icon name="signOut" />
        <span className="truncate">Sign out</span>
      </button>
    </form>
  );
}

/**
 * The frame of every signed in admin page: a sidebar with the product name,
 * the grouped sections, the tools and the way out, and the page beside it. On
 * a phone the sidebar folds into a top bar with one menu button. It is
 * rendered once by the admin layout (app/(app)/admin/layout.tsx), so moving
 * between admin pages keeps the sidebar, its scroll and the assistant as
 * they are; each page still checks the admin session itself.
 */
export async function AdminFrame({ children }: { children: React.ReactNode }) {
  // The admin pages run under the proxy's nonce policy, so the inline script carries its nonce.
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  return (
    <div id={FRAME_ID} className="lg:flex" suppressHydrationWarning>
      {/* Sets the saved sidebar widths before the first paint. */}
      <script nonce={nonce} dangerouslySetInnerHTML={{ __html: SIDEBAR_WIDTH_SCRIPT }} />
      {/* The column runs the page's full height; the sidebar inside it stays in view as the page scrolls. */}
      <div className="hidden w-[var(--admin-nav-w,260px)] shrink-0 border-r lg:block" style={{ background: "var(--color-sidebar)", borderColor: "var(--color-border)" }}>
        <aside className="sticky top-0 flex h-dvh flex-col">
          <div className="flex h-16 items-center px-6">
            <Brand />
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-3 pt-4 pb-6">
            <AdminNav />
          </div>
          <div className="grid grid-cols-2 gap-1.5 px-3 pt-2 pb-3">
            <ToolButtons />
            <SignOut tile />
          </div>
          <ResizeHandle size={NAV_SIZE} edge="right" label="Resize the sidebar" />
        </aside>
      </div>

      <header className="border-b px-4 py-3 lg:hidden" style={{ background: "var(--color-sidebar)", borderColor: "var(--color-border)" }}>
        <div className="flex h-10 items-center justify-between gap-3">
          <Brand />
          <div className="flex w-auto items-center gap-1">
            <SignOut />
          </div>
        </div>
        {/* The menu and the tools share the second row, so the first keeps room for Sign out on a phone. */}
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 [&>div:first-child:has(#admin-menu)]:basis-full">
          <AdminMenu />
          <ToolButtons compact />
        </div>
      </header>

      <AssistantSpace>
        <div className="mx-auto max-w-[1440px] px-4 pt-6 pb-16 sm:px-6 lg:px-8 lg:pt-8">{children}</div>
      </AssistantSpace>
      <AdminTools />
    </div>
  );
}

/**
 * What the pages wrap themselves in. The frame now comes from the admin
 * layout, so this only passes the page through: a page that still wraps
 * itself, including one added on another branch, never draws a second frame.
 */
export function AdminShell({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
