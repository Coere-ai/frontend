/**
 * The admin panel's shortcuts. Single keys: t opens the terminal, s the
 * quick security panel, / Spotlight, a the assistant and ? the list of
 * keys. Two combinations, with Cmd on a Mac and Ctrl elsewhere: I opens
 * Spotlight and U the assistant. A key only counts when the person is not
 * typing: never in a text field, a text area, a select or anything
 * editable, never as a held key repeats, and never while a dialog is open.
 * A single key never counts with Ctrl, Cmd or Alt held. Pure, so the tests
 * pin it.
 */

export type AdminTool = "terminal" | "security" | "keys" | "spotlight" | "assistant";

/** The event, as these rules read it. */
export interface KeyLike {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey?: boolean;
  /** The physical key, so the combinations work on any keyboard layout. */
  code?: string;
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

export const TOOL_KEYS: Readonly<Record<string, AdminTool>> = { t: "terminal", s: "security", "/": "spotlight", a: "assistant", "?": "keys" };

/** The tool a key press opens, or null when it is not a shortcut here. */
export function toolForKey(e: KeyLike, target: ElementLike | null | undefined, dialogOpen: boolean): AdminTool | null {
  if (dialogOpen || e.defaultPrevented || e.repeat || e.isComposing) return null;
  if (e.ctrlKey || e.metaKey || e.altKey) return null;
  if (isTypingTarget(target)) return null;
  return TOOL_KEYS[e.key.length === 1 && e.key !== "?" ? e.key.toLowerCase() : e.key] ?? null;
}

/** The combinations: Cmd (Mac) or Ctrl (elsewhere) with I or U. */
export const COMBO_KEYS: Readonly<Record<string, AdminTool>> = { KeyI: "spotlight", KeyU: "assistant" };

/** Whether the platform's command key is Cmd. */
export function isMacPlatform(platform: string): boolean {
  return /Mac|iPhone|iPad|iPod/i.test(platform);
}

/**
 * The tool a Cmd or Ctrl combination opens, or null. Only the platform's
 * own command key counts (Cmd on a Mac, Ctrl elsewhere), with no Alt or
 * Shift, so Ctrl+U in the terminal and Cmd+Shift+I in a browser stay theirs.
 */
export function toolForCombo(e: KeyLike, target: ElementLike | null | undefined, dialogOpen: boolean, mac: boolean): AdminTool | null {
  if (dialogOpen || e.defaultPrevented || e.repeat || e.isComposing) return null;
  if (e.altKey || e.shiftKey) return null;
  if (mac ? !e.metaKey || e.ctrlKey : !e.ctrlKey || e.metaKey) return null;
  if (isTypingTarget(target)) return null;
  const code = e.code && COMBO_KEYS[e.code] ? e.code : `Key${e.key.toUpperCase()}`;
  return COMBO_KEYS[code] ?? null;
}

/** How a combination is written for this platform: "⌘ I" or "Ctrl I". */
export const comboLabel = (letter: string, mac: boolean): string => (mac ? `⌘ ${letter}` : `Ctrl ${letter}`);

/** The custom event a mouse entry (the sidebar's buttons) sends to open a tool. */
export const OPEN_TOOL_EVENT = "coere-admin-tool";
