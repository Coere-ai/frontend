/**
 * Spotlight's search over the registry, and the assistant's search tool.
 * Local and pure: it runs on every keystroke with no network. Each word of
 * the query must match the entry somewhere; a match in the label counts
 * most, then the keywords, then the page's name, then the definition. A
 * word matches a word exactly, by its start, inside it, by its letters in
 * order, or with a typo (one edit for a short word, two for a long one).
 */

import { pageLabel, REGISTRY, type AdminPageId, type RegistryEntry } from "./registry";

export interface Hit {
  entry: RegistryEntry;
  score: number;
}

export interface HitGroup {
  /** The page the hits are on, or "tools" for the panel's tools, which work anywhere. */
  page: AdminPageId | "tools";
  label: string;
  hits: Hit[];
}

export function normalize(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9/]+/g, " ")
    .trim();
}

const words = (s: string): string[] => normalize(s).split(" ").filter(Boolean);

/** Optimal string alignment distance, stopped once it passes `max`. */
export function editDistance(a: string, b: string, max = 2): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i, ...new Array<number>(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0]![j] = j;
  for (let i = 1; i <= a.length; i++) {
    let rowMin = Infinity;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, d[i - 2]![j - 2]! + 1);
      d[i]![j] = v;
      rowMin = Math.min(rowMin, v);
    }
    if (rowMin > max) return max + 1;
  }
  return d[a.length]![b.length]!;
}

function inOrder(token: string, text: string): boolean {
  let i = 0;
  for (const ch of text) if (ch === token[i]) i++;
  return i === token.length;
}

/** How well one query word matches one field, from 0 to 1. */
export function wordScore(token: string, field: string): number {
  const fw = field.split(" ");
  if (fw.includes(token)) return 1;
  if (fw.some((w) => w.startsWith(token))) return 0.9;
  if (token.length >= 3 && field.includes(token)) return 0.7;
  if (token.length >= 3) {
    const max = token.length >= 7 ? 2 : 1;
    let best = max + 1;
    for (const w of fw) {
      if (w.length < 3) continue;
      best = Math.min(best, editDistance(token, w, max));
      if (w.length > token.length) best = Math.min(best, editDistance(token, w.slice(0, token.length), max));
    }
    // One typo is a near miss; two are a guess.
    if (best <= max) return best <= 1 ? 0.65 : 0.45;
  }
  // Letters in order only count in a short field: in a sentence nearly any word's letters appear in order.
  if (token.length >= 3 && field.length <= 40 && inOrder(token, field.replace(/ /g, ""))) return 0.3;
  return 0;
}

interface Prepared {
  entry: RegistryEntry;
  label: string;
  keywords: string;
  page: string;
  definition: string;
}

const PREPARED: Prepared[] = REGISTRY.map((entry) => ({
  entry,
  label: normalize(entry.label),
  keywords: normalize(entry.keywords.join(" ")),
  page: entry.tool ? "tools" : normalize(pageLabel(entry.page)),
  definition: normalize(entry.definition),
}));

const WEIGHTS = { label: 3, keywords: 2, page: 1.2, definition: 1 } as const;

function scoreOne(p: Prepared, tokens: string[], whole: string): number {
  let total = 0;
  for (const t of tokens) {
    const best = Math.max(
      wordScore(t, p.label) * WEIGHTS.label,
      wordScore(t, p.keywords) * WEIGHTS.keywords,
      wordScore(t, p.page) * WEIGHTS.page,
      wordScore(t, p.definition) * WEIGHTS.definition,
    );
    if (best === 0) return 0;
    total += best;
  }
  if (p.label === whole) total += 4;
  else if (p.label.startsWith(whole)) total += 2;
  // Of two labels that match as well, the one with fewer other words is the closer match.
  total -= 0.05 * Math.max(0, p.label.split(" ").length - tokens.length);
  // A page itself comes after what is on it, unless its name is what was typed.
  if (p.entry.kind === "page" && p.label !== whole) total -= 0.5;
  return total;
}

/** The best entries for a query, best first. An empty query gives nothing. */
export function searchRegistry(query: string, limit = 30): Hit[] {
  const whole = normalize(query);
  const tokens = words(query);
  if (!tokens.length) return [];
  const hits: Hit[] = [];
  for (const p of PREPARED) {
    const score = scoreOne(p, tokens, whole);
    if (score > 0) hits.push({ entry: p.entry, score });
  }
  return hits.sort((a, b) => b.score - a.score || a.entry.label.localeCompare(b.entry.label)).slice(0, limit);
}

/** Hits grouped by the page they are on, the page with the best hit first. */
export function groupByPage(hits: readonly Hit[]): HitGroup[] {
  const groups = new Map<AdminPageId | "tools", HitGroup>();
  for (const h of hits) {
    const key = h.entry.tool ? "tools" : h.entry.page;
    const g = groups.get(key) ?? { page: key, label: key === "tools" ? "Tools" : pageLabel(h.entry.page), hits: [] };
    g.hits.push(h);
    groups.set(key, g);
  }
  return [...groups.values()];
}

/** What Spotlight shows before anything is typed: every page, then the tools. */
export function suggestions(): RegistryEntry[] {
  return [...REGISTRY.filter((e) => e.kind === "page"), ...REGISTRY.filter((e) => e.kind === "action")];
}
