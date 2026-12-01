"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";

import { Icon } from "./nav-icons";
import { ADMIN_GROUPS, isActive, navCount, sectionFor, type NavCount } from "./nav-sections";

export { ADMIN_SECTIONS, isActive } from "./nav-sections";

export type NavCounts = Partial<Record<NavCount, number | null>>;

/**
 * The sections, grouped under quiet labels, each row with its icon and,
 * where the shell read one, a count in muted mono on the right. The row for
 * the page you are on is one surface step up with a hairline. A client
 * component only because a server component cannot read the path; the links
 * themselves are plain anchors.
 */
export function AdminNav({ counts = {}, onPick }: { counts?: NavCounts; onPick?: () => void }) {
  const pathname = usePathname();
  return (
    <nav aria-label="Admin sections">
      {ADMIN_GROUPS.map((g, gi) => (
        <div key={g.label} className={gi === 0 ? "" : "mt-6"}>
          <p className="mb-2 px-3 text-[12px] text-[color:var(--color-muted-soft)]">{g.label}</p>
          <ul className="space-y-0.5">
            {g.sections.map((s) => {
              const on = isActive(s.href, pathname);
              const count = s.count ? navCount(counts[s.count]) : null;
              return (
                <li key={s.href}>
                  <Link
                    href={s.href}
                    onClick={onPick}
                    aria-current={on ? "page" : undefined}
                    className={`flex h-9 items-center gap-2.5 rounded-lg border px-3 text-[14px] transition-colors ${
                      on
                        ? "text-[color:var(--color-ink)]"
                        : "border-transparent text-[color:var(--color-muted)] hover:bg-[color:var(--color-canvas-soft)] hover:text-[color:var(--color-ink)]"
                    }`}
                    style={on ? { background: "var(--color-raised)", borderColor: "var(--color-border)", boxShadow: "inset 0 1px 0 var(--color-highlight)" } : undefined}
                  >
                    <Icon name={s.id} />
                    <span className="min-w-0 flex-1 truncate">{s.label}</span>
                    {count ? <span className="font-mono text-[12px] tabular-nums text-[color:var(--color-muted-soft)]">{count}</span> : null}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

/**
 * The same sections on a phone: one button naming the page you are on,
 * which opens the grouped list. Picking a row closes it.
 */
export function AdminMenu({ counts }: { counts?: NavCounts }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const here = sectionFor(pathname);
  return (
    <div>
      <button
        type="button"
        aria-expanded={open}
        aria-controls="admin-menu"
        onClick={() => setOpen((v) => !v)}
        className="flex h-9 items-center gap-2 rounded-lg border px-3 text-[14px] text-[color:var(--color-ink)] transition-colors hover:bg-[color:var(--color-canvas-soft)]"
        style={{ borderColor: "var(--color-border)", background: "var(--color-surface)" }}
      >
        <Icon name="menu" />
        {here?.label ?? "Sections"}
      </button>
      {open ? (
        <div id="admin-menu" className="mt-3 rounded-xl border p-2" style={{ borderColor: "var(--color-border)", background: "var(--color-sidebar)" }}>
          <AdminNav counts={counts} onPick={() => setOpen(false)} />
        </div>
      ) : null}
    </div>
  );
}
