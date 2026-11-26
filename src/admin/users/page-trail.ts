/**
 * The Users table's pages as a trail of cursors, the first page's null
 * first, so Back needs no reverse sort. Pure.
 *
 * The answer on screen stays while the next one loads, with its own next
 * cursor. So Next adds a cursor only when the answer is for the page asked
 * last (`current`), and never the cursor already at the end: a quick second
 * click, or one on an answer for a sort since changed, adds nothing.
 */
export type Trail = readonly (string | null)[];

export function nextTrail(trail: Trail, next: string | null | undefined, current: boolean): (string | null)[] {
  if (!next || !current || trail.at(-1) === next) return [...trail];
  return [...trail, next];
}

export function backTrail(trail: Trail): (string | null)[] {
  return trail.length > 1 ? trail.slice(0, -1) : [...trail];
}
