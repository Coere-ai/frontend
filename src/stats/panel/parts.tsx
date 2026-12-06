"use client";

// The quiet parts every admin page shares so each reads the same: a status
// dot with its word, a disclosure for details, a "..." menu for the actions
// a row or a card does not need in view, and a list that shows its first
// rows with a way to see the rest. Colours come only from the panel's tokens.

import Link from "next/link";

export { PlusMinus } from "./plus-minus";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";

/** What a status dot means; the colour follows the meaning, never the page. */
export type DotTone = "positive" | "negative" | "warning" | "accent" | "muted";

const DOT: Record<DotTone, string> = {
  positive: "var(--color-positive)",
  negative: "var(--color-negative)",
  warning: "var(--color-series-4)",
  accent: "var(--color-chart)",
  muted: "var(--color-muted-soft)",
};

/** A status as a small coloured dot and one word. */
export function StatusDot({ tone, children }: { tone: DotTone; children: React.ReactNode }) {
  return (
    <span className="inline-flex items-start gap-2">
      <span aria-hidden className="mt-[calc(0.5lh-3px)] h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: DOT[tone] }} />
      {children}
    </span>
  );
}

/** The plus that turns to a minus as its details element opens, by CSS alone. */
function DiscMark() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true" className="shrink-0">
      <line x1="2.5" y1="7" x2="11.5" y2="7" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
      <line x1="7" y1="2.5" x2="7" y2="11.5" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" className="origin-center [transform-box:view-box] group-open/disc:rotate-90 motion-safe:transition-transform motion-safe:duration-300" />
    </svg>
  );
}

/**
 * Details behind one header line: "More figures", "More options". A framed
 * fold with its name in small capitals and a plus at its end that turns to
 * a minus once open. `summary` adds a few quiet words on the right while it
 * is closed. A native details element, so what it holds stays in the page
 * (Spotlight's jump opens it, src/admin/metrics/jump.ts) and works without
 * script.
 */
export function Disclosure({ summary, children, open, id, hint }: { summary: string; children: React.ReactNode; open?: boolean; id?: string; hint?: string }) {
  return (
    <details id={id} className="group/disc overflow-hidden rounded-xl border" open={open} style={{ borderColor: "var(--color-border)", background: "var(--color-surface)" }}>
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-[color:var(--color-ink)] transition-colors select-none hover:bg-[color:var(--color-canvas-soft)] [&::-webkit-details-marker]:hidden">
        <span className="truncate text-[11px] font-semibold tracking-widest uppercase">{summary}</span>
        <span className="flex shrink-0 items-center gap-2.5">
          {hint ? <span className="text-[12px] text-[color:var(--color-muted)] group-open/disc:hidden">{hint}</span> : null}
          <DiscMark />
        </span>
      </summary>
      <div className="border-t px-4 pt-4 pb-4" style={{ borderColor: "var(--color-rule-subtle)" }}>
        {children}
      </div>
    </details>
  );
}

export interface MenuItem {
  label: string;
  /** A button item runs this; a link item has `href` instead. */
  onSelect?: () => void;
  href?: string;
  /** A file to save, for a link. */
  download?: boolean;
  /** The item undoes or removes something; drawn in the negative tone. */
  danger?: boolean;
  disabled?: boolean;
}

function Dots() {
  return (
    <svg aria-hidden width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
      <circle cx="5" cy="12" r="1.6" />
      <circle cx="12" cy="12" r="1.6" />
      <circle cx="19" cy="12" r="1.6" />
    </svg>
  );
}

/**
 * The "..." menu: one small button that opens the actions not worth a
 * button of their own. The list is placed fixed under the button, so a
 * table that scrolls sideways never clips it. Esc or a click away closes
 * it; the arrow keys move between items.
 */
export function MoreMenu({ items, label, text }: { items: MenuItem[]; label: string; text?: string }) {
  const [open, setOpen] = useState(false);
  const [place, setPlace] = useState<{ top: number; right: number } | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const menuId = useId();

  useLayoutEffect(() => {
    if (!open || !button.current) return;
    const r = button.current.getBoundingClientRect();
    setPlace({ top: r.bottom + 6, right: Math.max(8, window.innerWidth - r.right) });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!list.current?.contains(t) && !button.current?.contains(t)) setOpen(false);
    };
    const close = () => setOpen(false);
    document.addEventListener("pointerdown", away);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("pointerdown", away);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [open]);

  useEffect(() => {
    if (open && place) list.current?.querySelector<HTMLElement>("[role=menuitem]:not([aria-disabled=true])")?.focus();
  }, [open, place]);

  const onKey = (e: React.KeyboardEvent) => {
    const all = [...(list.current?.querySelectorAll<HTMLElement>("[role=menuitem]:not([aria-disabled=true])") ?? [])];
    const at = all.indexOf(document.activeElement as HTMLElement);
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

  const itemClass = "block w-full rounded-md px-2.5 py-1.5 text-left text-[13px] outline-none hover:bg-[color:var(--color-raised)] focus:bg-[color:var(--color-raised)] aria-disabled:cursor-not-allowed aria-disabled:opacity-50";

  return (
    <>
      <button
        ref={button}
        type="button"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        className={`inline-flex h-8 items-center justify-center gap-1.5 rounded-md text-[13px] text-[color:var(--color-muted)] transition-colors hover:bg-[color:var(--color-raised)] hover:text-[color:var(--color-ink)] ${text ? "border px-3 text-[color:var(--color-ink)]" : "w-8"}`}
        style={text ? { borderColor: "var(--color-border)", background: "var(--color-canvas-soft)" } : undefined}
      >
        {text ?? <Dots />}
      </button>
      {open && place ? (
        <div
          ref={list}
          id={menuId}
          role="menu"
          aria-label={label}
          onKeyDown={onKey}
          onClick={(e) => e.stopPropagation()}
          className="fixed z-50 min-w-[11rem] rounded-lg border p-1 shadow-lg"
          style={{ top: place.top, right: place.right, borderColor: "var(--color-border)", background: "var(--color-surface)" }}
        >
          {items.map((it) =>
            it.href ? (
              it.download || /^\/api\//.test(it.href) ? (
                <a key={it.label} role="menuitem" href={it.href} download={it.download || undefined} onClick={() => setOpen(false)} className={itemClass} style={{ color: "var(--color-ink)" }}>
                  {it.label}
                </a>
              ) : (
                <Link key={it.label} role="menuitem" href={it.href} onClick={() => setOpen(false)} className={itemClass} style={{ color: "var(--color-ink)" }}>
                  {it.label}
                </Link>
              )
            ) : (
              <button
                key={it.label}
                type="button"
                role="menuitem"
                aria-disabled={it.disabled || undefined}
                onClick={() => {
                  if (it.disabled) return;
                  setOpen(false);
                  it.onSelect?.();
                }}
                className={itemClass}
                style={{ color: it.danger ? "var(--color-negative)" : "var(--color-ink)" }}
              >
                {it.label}
              </button>
            ),
          )}
        </div>
      ) : null}
    </>
  );
}

/** The first `size` of a long list, and a quiet button for the rest. */
export function useShowMore<T>(rows: readonly T[], size: number): { shown: readonly T[]; more: React.ReactNode } {
  const [all, setAll] = useState(false);
  const shown = all ? rows : rows.slice(0, size);
  const more =
    rows.length > size ? (
      <button type="button" onClick={() => setAll((v) => !v)} className="mt-3 text-[13px] text-[color:var(--color-muted)] transition-colors hover:text-[color:var(--color-ink)]">
        {all ? "Show fewer" : `Show all ${rows.length.toLocaleString("en-US")}`}
      </button>
    ) : null;
  return { shown, more };
}
