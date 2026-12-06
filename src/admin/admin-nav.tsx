"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { Icon } from "./nav-icons";
import { ADMIN_GROUPS, isActive, sectionFor } from "./nav-sections";

export { ADMIN_SECTIONS, isActive } from "./nav-sections";

/**
 * The sections, grouped under small capital labels, each row with its icon
 * and its name. The row for the page you are on is tinted with the brand
 * blue. A client
 * component only because a server component cannot read the path; the links
 * themselves are plain anchors.
 */
export function AdminNav({ onPick }: { onPick?: () => void }) {
  const pathname = usePathname();
  const nav = useRef<HTMLElement>(null);
  // The frame stays mounted across admin pages, so the sidebar keeps its own
  // scroll. On a fresh load only, the page's row is brought into view when
  // it sits outside the scrolled part, without moving anything else.
  useEffect(() => {
    const row = nav.current?.querySelector<HTMLElement>('[aria-current="page"]');
    const box = nav.current?.parentElement;
    if (!row || !box || box.scrollHeight <= box.clientHeight) return;
    const r = row.getBoundingClientRect();
    const b = box.getBoundingClientRect();
    if (r.top < b.top || r.bottom > b.bottom) box.scrollTop += r.top - b.top - (b.height - r.height) / 2;
    // Once per mount: a navigation keeps the scroll the admin left.
  }, []);
  return (
    <nav ref={nav} aria-label="Admin sections">
      {ADMIN_GROUPS.map((g, gi) => (
        <div key={g.label} className={gi === 0 ? "" : "mt-5"}>
          <p className="mb-1.5 px-2.5 text-[11px] font-semibold tracking-wider text-[color:var(--color-muted)] uppercase">{g.label}</p>
          <ul className="space-y-0.5">
            {g.sections.map((s) => {
              const on = isActive(s.href, pathname);
              return (
                <li key={s.href}>
                  <Link
                    href={s.href}
                    onClick={onPick}
                    aria-current={on ? "page" : undefined}
                    className={`flex h-8 items-center gap-2.5 rounded-lg px-2.5 text-[13px] font-medium tracking-tight transition-colors ${
                      on ? "" : "text-[color:var(--color-ink)]/80 hover:bg-[color:var(--color-canvas-soft)] hover:text-[color:var(--color-ink)]"
                    }`}
                    style={on ? { background: "color-mix(in srgb, var(--color-chart) 16%, transparent)", color: "var(--color-chart-deep)" } : undefined}
                  >
                    <Icon name={s.id} />
                    <span className="min-w-0 flex-1 truncate">{s.label}</span>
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
export function AdminMenu() {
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
          <AdminNav onPick={() => setOpen(false)} />
        </div>
      ) : null}
    </div>
  );
}
