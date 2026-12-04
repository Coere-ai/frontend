/**
 * Where the admin dragged each card, kept in this browser only. Storage can
 * be missing or refuse (a private window, blocked site data), so every read
 * and write is wrapped and the map simply uses its own layout then.
 */

const KEY = "coere.admin.dbmap.positions.v1";

export type Moved = Record<string, { x: number; y: number }>;

export function loadMoved(): Moved {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object") return {};
    const out: Moved = {};
    for (const [name, p] of Object.entries(parsed as Record<string, unknown>)) {
      const v = p as { x?: unknown; y?: unknown };
      if (typeof v?.x === "number" && typeof v?.y === "number" && Number.isFinite(v.x) && Number.isFinite(v.y)) out[name] = { x: v.x, y: v.y };
    }
    return out;
  } catch {
    return {};
  }
}

export function saveMoved(moved: Moved): void {
  try {
    if (Object.keys(moved).length === 0) window.localStorage.removeItem(KEY);
    else window.localStorage.setItem(KEY, JSON.stringify(moved));
  } catch {
    /* The layout still works; it just will not be remembered. */
  }
}
