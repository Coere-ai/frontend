// The dropdown's logic with no React and no DOM: its options, which key
// does what, type ahead and where the list opens. src/components/ui/select.tsx
// draws it; this file is what the unit tests pin.

/** One choice. `label` is what shows and what type ahead matches. */
export interface SelectOption {
  value: string;
  label: string;
  /** A second, quieter line under the label. */
  description?: string;
  disabled?: boolean;
}

/** Options under a small section label. */
export interface SelectGroup {
  label: string;
  options: SelectOption[];
}

export type SelectItem = SelectOption | SelectGroup;

export function isGroup(item: SelectItem): item is SelectGroup {
  return Array.isArray((item as SelectGroup).options);
}

/** Every option in the order it shows, groups opened up. */
export function flatten(items: readonly SelectItem[]): SelectOption[] {
  return items.flatMap((item) => (isGroup(item) ? item.options : [item]));
}

/** The first option that can be picked, from `from` in the direction of `step`, or -1. */
export function enabledFrom(options: readonly SelectOption[], from: number, step: 1 | -1): number {
  for (let i = from; i >= 0 && i < options.length; i += step) if (!options[i].disabled) return i;
  return -1;
}

export const firstEnabled = (options: readonly SelectOption[]) => enabledFrom(options, 0, 1);
export const lastEnabled = (options: readonly SelectOption[]) => enabledFrom(options, options.length - 1, -1);

/**
 * Moves `by` options from `active`, over disabled ones, stopping at the ends
 * rather than wrapping, as a native select does. A move past the last
 * enabled option stays on it.
 */
export function move(options: readonly SelectOption[], active: number, by: number): number {
  if (active < 0) return by > 0 ? firstEnabled(options) : lastEnabled(options);
  const step: 1 | -1 = by > 0 ? 1 : -1;
  const target = Math.max(0, Math.min(options.length - 1, active + by));
  // Past disabled ones in the direction of travel, else back toward where we were.
  let found = enabledFrom(options, target, step);
  if (found === -1) found = enabledFrom(options, target, step === 1 ? -1 : 1);
  if (found === -1 || (step === 1 ? found < active : found > active)) return active;
  return found;
}

/** Where the list starts when it opens: the picked option, else the first that can be picked. */
export function startIndex(options: readonly SelectOption[], value: string | undefined): number {
  const picked = options.findIndex((o) => o.value === value && !o.disabled);
  return picked !== -1 ? picked : firstEnabled(options);
}

/**
 * Type ahead. `query` is what was typed in the last moment. A run of one
 * letter ("ccc") steps through the options that start with it, as a native
 * select does; anything else finds the next option whose label starts with
 * the whole query, searching on from the active one.
 */
export function typeahead(options: readonly SelectOption[], query: string, active: number): number {
  const q = query.toLocaleLowerCase();
  if (!q) return -1;
  const sameLetter = [...q].every((c) => c === q[0]);
  const needle = sameLetter ? q[0] : q;
  // A fresh single letter or a repeat moves on past the active one; a longer query may stay on it.
  const offset = sameLetter ? 1 : 0;
  const n = options.length;
  for (let k = 0; k < n; k++) {
    const i = (Math.max(active, 0) + offset + k) % n;
    const o = options[i];
    if (!o.disabled && o.label.toLocaleLowerCase().startsWith(needle)) return i;
  }
  return -1;
}

/** What a key press asks for. */
export type KeyIntent =
  | { kind: "open"; to: number }
  | { kind: "move"; to: number }
  | { kind: "pick"; index: number }
  | { kind: "close" }
  | { kind: "type"; char: string }
  | { kind: "leave" }
  | { kind: "none" };

/** Modifier keys and whether a type ahead is under way, which turns Space into a letter. */
export interface KeyState {
  open: boolean;
  active: number;
  value: string | undefined;
  altKey?: boolean;
  ctrlKey?: boolean;
  metaKey?: boolean;
  typing?: boolean;
}

const PAGE = 10;

/**
 * The WAI-ARIA select only combobox's keys. Closed: Enter, Space and the
 * arrows open it, Home and End open it at either end, a letter opens it at
 * the match. Open: the arrows, Home, End and Page keys move, a letter
 * jumps, Enter and Space pick, Escape closes and Tab closes and moves on.
 * Alt with an arrow opens, or picks and closes, as on a native select.
 */
export function keyIntent(key: string, options: readonly SelectOption[], s: KeyState): KeyIntent {
  if (s.ctrlKey || s.metaKey) return { kind: "none" };
  const printable = key.length === 1 && key !== " ";
  if (!s.open) {
    switch (key) {
      case "ArrowDown":
      case "ArrowUp":
      case "Enter":
      case " ":
        return { kind: "open", to: startIndex(options, s.value) };
      case "Home":
        return { kind: "open", to: firstEnabled(options) };
      case "End":
        return { kind: "open", to: lastEnabled(options) };
      default:
        return printable ? { kind: "type", char: key } : { kind: "none" };
    }
  }
  switch (key) {
    case "ArrowDown":
      return s.altKey ? { kind: "pick", index: s.active } : { kind: "move", to: move(options, s.active, 1) };
    case "ArrowUp":
      return s.altKey ? { kind: "pick", index: s.active } : { kind: "move", to: move(options, s.active, -1) };
    case "Home":
      return { kind: "move", to: firstEnabled(options) };
    case "End":
      return { kind: "move", to: lastEnabled(options) };
    case "PageDown":
      return { kind: "move", to: move(options, s.active, PAGE) };
    case "PageUp":
      return { kind: "move", to: move(options, s.active, -PAGE) };
    case "Enter":
      return { kind: "pick", index: s.active };
    case " ":
      return s.typing ? { kind: "type", char: " " } : { kind: "pick", index: s.active };
    case "Escape":
      return { kind: "close" };
    case "Tab":
      return { kind: "leave" };
    default:
      return printable ? { kind: "type", char: key } : { kind: "none" };
  }
}

/** Where the open list goes, in viewport pixels. */
export interface Placement {
  side: "below" | "above";
  /** From the viewport's top when below, from its bottom when above. */
  offset: number;
  left: number;
  minWidth: number;
  maxWidth: number;
  maxHeight: number;
}

export interface Box {
  top: number;
  bottom: number;
  left: number;
  width: number;
}

/** The gap between the field and the list, and the margin kept from the screen's edges. */
const GAP = 6;
const EDGE = 8;
/** The tallest the list grows before it scrolls, and the widest it grows past a narrow field. */
const MAX_HEIGHT = 320;
const MAX_WIDTH = 420;

/**
 * Below the field when the list fits there, or when there is more room
 * below than above; above otherwise. At least as wide as the field, never
 * taller than the room on its side nor wider than the screen, and pulled in
 * from the screen's edges.
 */
export function place(field: Box, viewport: { width: number; height: number }, wanted: number): Placement {
  const below = viewport.height - field.bottom - GAP - EDGE;
  const above = field.top - GAP - EDGE;
  const need = Math.min(wanted, MAX_HEIGHT);
  const side = below >= need || below >= above ? "below" : "above";
  const room = side === "below" ? below : above;
  const maxWidth = Math.max(0, Math.min(viewport.width - EDGE * 2, Math.max(field.width, MAX_WIDTH)));
  const minWidth = Math.min(field.width, maxWidth);
  const left = Math.max(EDGE, Math.min(field.left, viewport.width - EDGE - minWidth));
  return {
    side,
    offset: side === "below" ? field.bottom + GAP : viewport.height - field.top + GAP,
    left,
    minWidth,
    maxWidth,
    maxHeight: Math.max(120, Math.min(MAX_HEIGHT, room)),
  };
}
