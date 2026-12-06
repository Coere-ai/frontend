"use client";

import { usePathname } from "next/navigation";
import { useId, useState } from "react";

import { REGISTRY } from "./registry";

/**
 * The definition of the figure at `anchor` on this page, from the registry
 * (registry.ts): the tiles, sections and cards look theirs up by the same
 * anchor Spotlight jumps to, so a page names no definition itself. Pages
 * other than a registry page (an account's own page) get none.
 */
export function useDefinition(anchor: string | null | undefined): string | undefined {
  const path = (usePathname() ?? "").replace(/\/+$/, "") || "/";
  if (!anchor) return undefined;
  return REGISTRY.find((e) => e.kind !== "action" && e.anchor === anchor && e.path === path)?.definition;
}

/**
 * A figure's label that shows its definition on hover or focus, in a small
 * popover on the label itself. The label is focusable and names the
 * popover as its description, so a keyboard or a screen reader gets the
 * same words. Hidden, it takes no room, so it never widens the page. The
 * dotted line shows only on hover, so a page of labels never reads as a
 * page of links. With no definition it is plain text.
 */
export function MetricLabel({ label, def }: { label: string; def?: string }) {
  const id = useId();
  const [right, setRight] = useState(false);
  if (!def) return <>{label}</>;
  // Opens toward the side with room, so it never runs off the screen.
  const place = (el: HTMLElement) => setRight(el.getBoundingClientRect().left + 300 > window.innerWidth - 12);
  return (
    <span className="group/def relative inline-block max-w-full" onPointerEnter={(e) => place(e.currentTarget)} onFocus={(e) => place(e.currentTarget)}>
      <span
        tabIndex={0}
        aria-describedby={id}
        className="cursor-help underline decoration-transparent decoration-dotted underline-offset-[5px] outline-none transition-colors hover:decoration-[color:var(--color-muted-soft)] focus-visible:text-[color:var(--color-ink)] focus-visible:decoration-[color:var(--color-ink)]"
      >
        {label}
      </span>
      <span
        role="tooltip"
        id={id}
        className={`pointer-events-none absolute top-full z-30 mt-2 hidden w-[min(18rem,80vw)] rounded-lg border px-3 py-2 text-left text-[12px] leading-[1.45] font-normal tracking-normal normal-case whitespace-pre-line text-[color:var(--color-ink)] shadow-lg group-focus-within/def:block group-hover/def:block ${right ? "right-0" : "left-0"}`}
        style={{ borderColor: "var(--color-border)", background: "var(--color-raised)" }}
      >
        {def}
      </span>
    </span>
  );
}
