"use client";

import { useEffect, useRef, useState } from "react";
import type { NavTabId } from "@/site/content/navigation";

/** Wait before the first panel opens, so a cursor passing over the tabs doesn't flash one open. */
const OPEN_DELAY_MS = 90;
/** Wait before closing, so moving from a tab down into its panel never drops it. */
const CLOSE_DELAY_MS = 160;

/** What a keyboard can stop on inside a panel. */
export const FOCUSABLE = "a[href], button:not([disabled]), [tabindex]:not([tabindex='-1'])";

/**
 * Where Tab goes from the stop at `index` of an open panel's `count`
 * stops: past the last one, on to whatever follows the tab's button in the
 * bar ("after"); before the first one, back to that button ("opener"); in
 * between, the next stop in the panel, as the browser has it (null). The
 * panel sits after every tab in the page, so without this Tab would leave
 * the header from its last link.
 */
export function panelTabExit(count: number, index: number, back: boolean): "after" | "opener" | null {
  if (back) return index <= 0 ? "opener" : null;
  return index < 0 || index >= count - 1 ? "after" : null;
}

/**
 * Which navbar menu is open. A pointer opens one by hovering its tab, and
 * once a menu is open, moving to another tab switches at once, the way a
 * menu bar should feel. A keyboard opens one from the tab's menu button
 * (Enter, Space or ArrowDown), and `focusInto` then names the menu whose
 * first link should take focus. Focus alone never opens a menu, so Tab walks the bar
 * without each tab replacing the last one's panel. Escape closes the menu
 * and calls `onEscape` with the one that was open.
 */
export function useMenu({ onEscape }: { onEscape?: (id: NavTabId) => void } = {}) {
  const [open, setOpen] = useState<NavTabId | null>(null);
  const [focusInto, setFocusInto] = useState<NavTabId | null>(null);
  const timer = useRef<number | null>(null);
  const escape = useRef(onEscape);
  useEffect(() => {
    escape.current = onEscape;
  });

  function cancel() {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
  }

  function show(id: NavTabId, immediate = false) {
    cancel();
    if (open !== null || immediate) {
      setOpen(id);
      return;
    }
    timer.current = window.setTimeout(() => setOpen(id), OPEN_DELAY_MS);
  }

  /** Opens a menu from the keyboard and asks for focus to move into it. */
  function openInto(id: NavTabId) {
    cancel();
    setOpen(id);
    setFocusInto(id);
  }

  /** The menu button toggles its menu: a second press closes it. */
  function toggle(id: NavTabId) {
    if (open === id) close();
    else openInto(id);
  }

  function hide(delay = CLOSE_DELAY_MS) {
    cancel();
    timer.current = window.setTimeout(() => setOpen(null), delay);
  }

  function close() {
    cancel();
    setOpen(null);
    setFocusInto(null);
  }

  // Escape closes whatever is open.
  useEffect(() => {
    if (open === null) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(null);
      setFocusInto(null);
      escape.current?.(open);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  // A timer left running after unmount would set state on nothing.
  useEffect(() => () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
  }, []);

  return { open, focusInto, focused: () => setFocusInto(null), show, openInto, toggle, hide, close, cancel };
}
