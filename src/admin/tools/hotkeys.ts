/**
 * The admin panel's single key shortcuts: t opens the terminal, s the quick
 * security panel and ? the list of keys. A key only counts when the person
 * is not typing: never in a text field, a text area, a select or anything
 * editable, never with Ctrl, Cmd or Alt held, and never while a dialog is
 * open. Pure, so the tests pin it.
 */

export type AdminTool = "terminal" | "security" | "keys";

/** The event, as these rules read it. */
export interface KeyLike {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  repeat?: boolean;
  isComposing?: boolean;
  defaultPrevented?: boolean;
}

/** An element, as these rules read it. */
export interface ElementLike {
  tagName?: string;
  type?: string;
  isContentEditable?: boolean;
  closest?: (selector: string) => unknown;
}

/** Inputs that take no typing, so a shortcut still works from one. */
const NOT_TEXT = new Set(["checkbox", "radio", "button", "submit", "reset", "range", "color", "file", "image"]);

export function isTypingTarget(el: ElementLike | null | undefined): boolean {
  if (!el || typeof el !== "object") return false;
  const tag = (el.tagName ?? "").toUpperCase();
  if (tag === "TEXTAREA" || tag === "SELECT") return true;
  if (tag === "INPUT") return !NOT_TEXT.has((el.type ?? "text").toLowerCase());
  if (el.isContentEditable) return true;
  return typeof el.closest === "function" && !!el.closest('[contenteditable=""], [contenteditable="true"], [contenteditable="plaintext-only"]');
}

export const TOOL_KEYS: Readonly<Record<string, AdminTool>> = { t: "terminal", s: "security", "?": "keys" };

/** The tool a key press opens, or null when it is not a shortcut here. */
export function toolForKey(e: KeyLike, target: ElementLike | null | undefined, dialogOpen: boolean): AdminTool | null {
  if (dialogOpen || e.defaultPrevented || e.repeat || e.isComposing) return null;
  if (e.ctrlKey || e.metaKey || e.altKey) return null;
  if (isTypingTarget(target)) return null;
  return TOOL_KEYS[e.key.length === 1 && e.key !== "?" ? e.key.toLowerCase() : e.key] ?? null;
}

/** The custom event a mouse entry (the sidebar's buttons) sends to open a tool. */
export const OPEN_TOOL_EVENT = "coere-admin-tool";
