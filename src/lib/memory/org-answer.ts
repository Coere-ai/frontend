import { factOrder } from "./build-index";
import type { IndexFact, MemoryIndex } from "./index-types";

/**
 * The organization graph as one API answer (docs/accounts.md 8.11). A
 * function's answer on Vercel is at most 4.5 MB, and a merged graph may hold
 * 50,000 facts, so the answer keeps the most important facts that fit,
 * shared fairly among the members who brought them (fairTop), then sets
 * `truncated`. Sources and entities are cut too when facts alone are not
 * enough, and relations whose ends are gone go with them.
 */

/** Bytes of JSON an answer may hold, well under the 4.5 MB ceiling. */
export const ANSWER_BYTES = 4_000_000;
/** Facts an answer starts from, before any byte check. */
export const ANSWER_FACTS = 5_000;

/**
 * The `max` facts to keep, shared fairly among the members who brought them
 * (`contributor`): each gets the same number of their own most important,
 * a member with fewer keeps all of theirs, and what they leave goes to the
 * rest. So no member fills the answer or the stored graph, whatever
 * importance or dates their file gives. Facts with no contributor (a
 * person's own index) are one group, so that is the plain top `max`.
 * Ordered by factOrder.
 */
export function fairTop(facts: readonly IndexFact[], max: number): IndexFact[] {
  if (facts.length <= max) return [...facts].sort(factOrder);
  const groups = new Map<string, IndexFact[]>();
  for (const f of facts) {
    const key = f.contributor ?? "";
    const list = groups.get(key);
    if (list) list.push(f);
    else groups.set(key, [f]);
  }
  let lists = [...groups.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([, list]) => list.sort(factOrder));
  const out: IndexFact[] = [];
  for (let round = 0; out.length < max && lists.length > 0; round++) {
    for (const list of lists) {
      if (out.length >= max) break;
      out.push(list[round]!);
    }
    lists = lists.filter((list) => list.length > round + 1);
  }
  return out.sort(factOrder);
}

const sizeOf = (index: MemoryIndex) => new TextEncoder().encode(JSON.stringify(index)).byteLength;

export function capForAnswer(index: MemoryIndex, maxBytes = ANSWER_BYTES, maxFacts = ANSWER_FACTS): MemoryIndex {
  let out: MemoryIndex = index;
  if (out.facts.length > maxFacts) out = { ...out, facts: fairTop(out.facts, maxFacts), truncated: true };
  if (sizeOf(out) <= maxBytes) return out;
  out = { ...out, facts: [...out.facts].sort(factOrder), truncated: true };
  // Halve the biggest lists in turn until the answer fits.
  while (sizeOf(out) > maxBytes) {
    if (out.facts.length > 0) out = { ...out, facts: fairTop(out.facts, Math.floor(out.facts.length / 2)) };
    else if (out.sources.length > 0) out = { ...out, sources: out.sources.slice(0, Math.floor(out.sources.length / 2)) };
    else if (out.entities.length > 0) {
      const entities = out.entities.slice(0, Math.floor(out.entities.length / 2));
      const kept = new Set(entities.map((e) => e.id));
      out = { ...out, entities, relations: out.relations.filter((r) => kept.has(r.from) && kept.has(r.to)) };
    } else break;
  }
  return out;
}
