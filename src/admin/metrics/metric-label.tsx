"use client";

import { usePathname } from "next/navigation";
import { useId } from "react";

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
 * same words. With no definition it is plain text.
 */
export function MetricLabel({ label, def }: { label: string; def?: string }) {
  const id = useId();
  if (!def) return <>{label}</>;
  return (
    <span className="group/def relative inline-block max-w-full">
      <span
        tabIndex={0}
        aria-describedby={id}
        className="cursor-help underline decoration-[color:var(--color-muted-soft)] decoration-dotted underline-offset-[5px] outline-none focus-visible:text-[color:var(--color-ink)] focus-visible:decoration-[color:var(--color-ink)]"
      >
        {label}
      </span>
      <span
        role="tooltip"
        id={id}
        className="pointer-events-none invisible absolute top-full left-0 z-30 mt-2 w-[min(18rem,80vw)] rounded-lg border px-3 py-2 text-left text-[12px] leading-[1.45] font-normal text-[color:var(--color-ink)] opacity-0 shadow-lg transition-opacity group-focus-within/def:visible group-focus-within/def:opacity-100 group-hover/def:visible group-hover/def:opacity-100"
        style={{ borderColor: "var(--color-border)", background: "var(--color-raised)" }}
      >
        {def}
      </span>
    </span>
  );
}
