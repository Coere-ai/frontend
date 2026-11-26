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

/** Tailwind's lg: from this width the bar shows its tabs, and the phone menu and its button are hidden. */
export const WIDE_LAYOUT = "(min-width: 64rem)";

/**
 * Calls `close` once the window is in the wide layout, now or when it
 * widens to it (an iPad turned to landscape, a desktop window dragged
 * wider). The phone menu leaves the page behind it inert, and in the wide
 * layout it and its button are hidden, so left open there it would lock
 * the page with nothing on screen to close it. Returns the cleanup.
 */
export function closeWhenWide(media: Pick<MediaQueryList, "matches" | "addEventListener" | "removeEventListener">, close: () => void): () => void {
  if (media.matches) close();
  const onChange = (event: { matches: boolean }) => {
    if (event.matches) close();
  };
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}

/**
 * What a press on a tab's menu button does. From a keyboard (Enter or
 * Space) it toggles the menu and an opening press moves focus into it. A
 * pointer is on the button already, so the menu its hover just opened
 * stays open on the click that usually follows; a click on a closed menu
 * opens it without moving focus, and a click on one a click opened closes it.
 */
export function menuPress(open: NavTabId | null, id: NavTabId, openedByHover: boolean, pointer: boolean): "close" | "keep" | "open" | "open-into" {
  if (open === id) return pointer && openedByHover ? "keep" : "close";
  return pointer ? "open" : "open-into";
}

/**
 * Which navbar menu is open. A pointer opens one by hovering its tab, and
 * once a menu is open, moving to another tab switches at once, the way a
 * menu bar should feel. A keyboard opens one from the tab's menu button
 * (Enter, Space or ArrowDown), and `focusInto` then names the menu whose
 * first link should take focus. A click on that button never shuts a menu
 * its own hover has just opened (menuPress). Focus alone never opens a menu, so Tab
 * walks the bar without each tab replacing the last one's panel. Escape
 * closes the menu and calls `onEscape` with the one that was open.
 */
export function useMenu({ onEscape }: { onEscape?: (id: NavTabId) => void } = {}) {
  const [open, setOpen] = useState<NavTabId | null>(null);
  const [focusInto, setFocusInto] = useState<NavTabId | null>(null);
  const timer = useRef<number | null>(null);
  /** Whether hover, not a press, opened the menu that is open. */
  const hovered = useRef(false);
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
    const openOnHover = () => {
      hovered.current = true;
      setOpen(id);
    };
    if (open !== null || immediate) return openOnHover();
    timer.current = window.setTimeout(openOnHover, OPEN_DELAY_MS);
  }

  /** Opens a menu from the keyboard and asks for focus to move into it. */
  function openInto(id: NavTabId) {
    cancel();
    hovered.current = false;
    setOpen(id);
    setFocusInto(id);
  }

  /** A press on the menu button, from a pointer or a keyboard (see menuPress). */
  function press(id: NavTabId, pointer: boolean) {
    const outcome = menuPress(open, id, hovered.current, pointer);
    if (outcome === "close") return close();
    cancel();
    hovered.current = false;
    if (outcome === "open-into") return openInto(id);
    if (outcome === "open") setOpen(id);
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

  return { open, focusInto, focused: () => setFocusInto(null), show, openInto, press, hide, close, cancel };
}
