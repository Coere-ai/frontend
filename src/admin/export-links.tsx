"use client";

import { useEffect, useId, useRef, useState } from "react";

/**
 * Export on a page's header: one button that opens a short menu, this page
 * or everything, as a PDF or a spreadsheet, for the page's range, then any
 * CSV files of the page's own (`extra`). Each item is a link that answers
 * the file as a download (docs/admin.md 7). Esc or a click away closes it; the arrow keys move.
 */
export function ExportLinks({ page, range, extra = [] }: { page: "growth" | "retention" | "statistics"; range: string; extra?: { key: string; text: string; href: string }[] }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const menu = useId();
  const href = (scope: string, format: "pdf" | "xlsx") => `/api/admin/export?format=${format}&page=${scope}&range=${encodeURIComponent(range)}`;
  const label = page[0]!.toUpperCase() + page.slice(1);
  const items = [
    { key: "page-pdf", text: `${label} as PDF`, href: href(page, "pdf") },
    { key: "page-xlsx", text: `${label} as a spreadsheet`, href: href(page, "xlsx") },
    { key: "all-pdf", text: "Export everything as PDF", href: href("all", "pdf") },
    { key: "all-xlsx", text: "Export everything as a spreadsheet", href: href("all", "xlsx") },
    ...extra,
  ];

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", away);
    box.current?.querySelector<HTMLAnchorElement>("[role=menuitem]")?.focus();
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);

  const onKey = (e: React.KeyboardEvent) => {
    if (!open) return;
    const links = [...(box.current?.querySelectorAll<HTMLAnchorElement>("[role=menuitem]") ?? [])];
    const at = links.indexOf(document.activeElement as HTMLAnchorElement);
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
      button.current?.focus();
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      links[(at + (e.key === "ArrowDown" ? 1 : links.length - 1)) % links.length]?.focus();
    } else if (e.key === "Tab") setOpen(false);
  };

  return (
    <div ref={box} id="export-menu" className="admin-anchor relative" onKeyDown={onKey}>
      <button
        ref={button}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menu}
        onClick={() => setOpen((v) => !v)}
        className="rounded-lg border px-3 py-1.5 text-[13px] whitespace-nowrap transition-colors hover:bg-[color:var(--color-raised)]"
        style={{ borderColor: "var(--color-border)", background: "var(--color-canvas-soft)", color: "var(--color-ink)" }}
      >
        Export
      </button>
      {open ? (
        <div
          id={menu}
          role="menu"
          aria-label="Export"
          className="absolute top-full right-0 z-40 mt-1.5 w-64 rounded-xl border p-1 shadow-lg"
          style={{ borderColor: "var(--color-border)", background: "var(--color-surface)" }}
        >
          {items.map((i, n) => (
            <a
              key={i.key}
              role="menuitem"
              href={i.href}
              download
              onClick={() => setOpen(false)}
              className={`block rounded-lg px-3 py-2 text-[13px] text-[color:var(--color-ink)] outline-none hover:bg-[color:var(--color-raised)] focus:bg-[color:var(--color-raised)] ${n === 2 || n === 4 ? "mt-1 border-t pt-2.5" : ""}`}
              style={n === 2 || n === 4 ? { borderColor: "var(--color-border)" } : undefined}
            >
              {i.text}
            </a>
          ))}
        </div>
      ) : null}
    </div>
  );
}
