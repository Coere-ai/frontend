"use client";

import { useEffect, useId, useRef, useState } from "react";

export interface RowMenuItem {
  key: string;
  text: string;
  disabled?: boolean;
  onSelect: () => void;
}

/**
 * A row's quiet ... button and the short menu it opens, for the actions a
 * row keeps out of sight. The row carries Tailwind's `group`, so the button
 * shows as the row is hovered or focused. Esc or a click away closes it, the arrow keys
 * move, and a press inside never reaches the row under it.
 */
export function RowMenu({ label, items }: { label: string; items: RowMenuItem[] }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const menu = useId();

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", away);
    box.current?.querySelector<HTMLButtonElement>("[role=menuitem]:not([disabled])")?.focus();
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);

  const onKey = (e: React.KeyboardEvent) => {
    if (!open) return;
    const all = [...(box.current?.querySelectorAll<HTMLButtonElement>("[role=menuitem]:not([disabled])") ?? [])];
    const at = all.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
      button.current?.focus();
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      all[(at + (e.key === "ArrowDown" ? 1 : all.length - 1)) % all.length]?.focus();
    } else if (e.key === "Tab") setOpen(false);
  };

  return (
    // The wrapper only stops a press from also opening the row; the buttons inside take the keys.
    <div ref={box} className="relative shrink-0" onKeyDown={onKey} onClick={(e) => e.stopPropagation()} role="presentation">
      <button
        ref={button}
        type="button"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menu : undefined}
        onClick={() => setOpen((v) => !v)}
        // Shown while its row is hovered or holds the focus, while open, and always on a phone width or where nothing hovers.
        className="flex h-8 w-8 items-center justify-center rounded-lg text-[color:var(--color-muted)] opacity-0 transition hover:bg-[color:var(--color-raised)] hover:text-[color:var(--color-ink)] group-focus-within:opacity-100 group-hover:opacity-100 aria-expanded:opacity-100 max-sm:opacity-100 [@media(hover:none)]:opacity-100"
      >
        <svg aria-hidden width="16" height="16" viewBox="0 0 16 16" fill="currentColor">
          <circle cx="3.5" cy="8" r="1.25" />
          <circle cx="8" cy="8" r="1.25" />
          <circle cx="12.5" cy="8" r="1.25" />
        </svg>
      </button>
      {open ? (
        <div
          id={menu}
          role="menu"
          aria-label={label}
          className="absolute top-full right-0 z-40 mt-1 w-52 rounded-xl border p-1 shadow-lg"
          style={{ borderColor: "var(--color-border)", background: "var(--color-surface)" }}
        >
          {items.map((i) => (
            <button
              key={i.key}
              type="button"
              role="menuitem"
              disabled={i.disabled}
              onClick={() => {
                setOpen(false);
                button.current?.focus();
                i.onSelect();
              }}
              className="block w-full rounded-lg px-3 py-2 text-left text-[13px] text-[color:var(--color-ink)] outline-none hover:bg-[color:var(--color-raised)] focus:bg-[color:var(--color-raised)] disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent"
            >
              {i.text}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
