import type { CoereManifest } from "./coere-zip";
import type { IndexEntity, IndexFact, IndexRelation, IndexSection, IndexSource, MemoryIndex } from "./index-types";
import { readRecords, type Raw } from "./records";

/**
 * Builds the memory index (docs/accounts.md 8.7) from a `.coere` file's
 * records, so the dashboard reads one small JSON file instead of unzipping.
 * Quotes, values and evidence stay in the file. A fact's `sources` is the
 * number of chats its evidence points into. With sensitive memories off,
 * facts with a sensitivity are left out, and so is everything in a
 * sensitive section: its folders, the facts filed there, its documents and
 * the chats only they came from. Past `maxFacts` the most important are
 * kept and `truncated` is set.
 *
 * `includesSensitive` counts both, so commit refuses (412) a file an older
 * extension exported with a Health folder or a letter kept there, and the
 * extension exports again.
 *
 * Each entity's `section` is the section's key (`work`), which is what an
 * organization's shared sections name. A fact's `under` stays the raw id
 * (`sec_work` or an entity id), as in the file.
 */

export const MAX_INDEX_FACTS = 50_000;

const str = (v: unknown): string | null => (typeof v === "string" ? v : null);
const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);
/** Importance in the extension's range, 1 to 5 (0 when missing), whatever a crafted file says, so no record outranks every other. */
const importanceOf = (v: unknown): number => Math.min(5, Math.max(0, num(v)));
const isRecord = (v: unknown): v is Raw => typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * The top levels that are sensitive as a whole, as coere-v2's
 * resolve/section-sensitivity.ts names them: whatever is filed there is.
 */
export const SENSITIVE_SECTIONS: ReadonlySet<string> = new Set(["health", "money", "beliefs"]);

/** Whether a document's path in the file sits under a sensitive section. */
export const sensitivePath = (path: string): boolean => [...SENSITIVE_SECTIONS].some((k) => path.startsWith(`sections/${k}/`));

/** The section key for a section id: `sec_work` is `work`. */
export const sectionKeyOf = (id: string): string => (id.startsWith("sec_") ? id.slice(4) : id);

/** The chats a record's evidence points into: `claude:abc#m3` is chat `claude:abc`. */
export function chatsOf(r: Raw): string[] {
  if (!Array.isArray(r.evidence)) return [];
  const out = new Set<string>();
  for (const e of r.evidence) {
    const src = isRecord(e) ? str(e.src) : null;
    if (src && src.includes("#m")) out.add(src.slice(0, src.lastIndexOf("#m")));
  }
  return [...out];
}

/**
 * The folders sensitive by their catalog kind, as the extension's
 * cloudLeftOut counts them (coere-v2 packages/memory/src/format/cloud-copy.ts):
 * a folder whose section is Health, Money or Beliefs, or whose catalogId
 * stands for one (`health.allergies`), whatever section it was moved to, and
 * every folder below one of those, whatever section it names. A broken chain
 * stops at six levels, as there. The person's own folder (kind `self`) never
 * counts.
 */
export function catalogLeftOut(raw: readonly Raw[], keyOf: (sectionId: string) => string): Set<string> {
  const folders = raw.filter((e) => str(e.id) && str(e.kind) !== "self");
  const top = (e: Raw): string => (str(e.catalogId) ?? str(e.catalog_id) ?? "").split(".")[0] ?? "";
  const out = new Set<string>();
  for (const e of folders) {
    const section = str(e.section);
    if ((section !== null && SENSITIVE_SECTIONS.has(keyOf(section))) || SENSITIVE_SECTIONS.has(top(e))) out.add(String(e.id));
  }
  for (let grew = true, n = 0; grew && n < 6; n++) {
    grew = false;
    for (const e of folders) {
      const parent = str(e.parent);
      if (out.has(String(e.id)) || parent === null || !out.has(parent)) continue;
      out.add(String(e.id));
      grew = true;
    }
  }
  return out;
}

/** Most important first, then the most recently seen, then by id, so a cut is stable. */
export function factOrder(a: IndexFact, b: IndexFact): number {
  return b.importance - a.importance || (b.last ?? "").localeCompare(a.last ?? "") || a.id.localeCompare(b.id);
}

export function buildIndex(
  manifest: Pick<CoereManifest, "digest" | "created" | "timeZone" | "self">,
  files: ReadonlyMap<string, string>,
  o: { includeSensitive: boolean; maxFacts?: number },
): { index: MemoryIndex; includesQuotes: boolean; includesSensitive: boolean } {
  const rec = readRecords(files);
  const sectionOfId = new Map<string, string>();
  const sections: IndexSection[] = rec.sections
    .filter((s) => str(s.id) && str(s.key))
    .sort((a, b) => num(a.order) - num(b.order) || String(a.key).localeCompare(String(b.key)))
    .map((s) => {
      sectionOfId.set(String(s.id), String(s.key));
      return { key: String(s.key), name: str(s.name) ?? String(s.key) };
    });
  const keyOf = (id: string) => sectionOfId.get(id) ?? sectionKeyOf(id);

  // Folders sensitive by their catalog kind that sit outside a sensitive section: the ones the section rule misses.
  const rawSection = new Map(rec.entities.flatMap((e) => (str(e.id) && str(e.section) ? [[String(e.id), keyOf(String(e.section))] as const] : [])));
  const leftOut = new Set([...catalogLeftOut(rec.entities, keyOf)].filter((id) => !SENSITIVE_SECTIONS.has(rawSection.get(id) ?? "")));
  const allEntities: IndexEntity[] = rec.entities
    .filter((e) => str(e.id) && str(e.section))
    .map((e) => ({
      id: String(e.id),
      kind: str(e.kind) ?? "folder",
      name: str(e.name) ?? "",
      section: keyOf(String(e.section)),
      parent: str(e.parent),
      importance: importanceOf(e.importance),
      ...(leftOut.has(String(e.id)) ? { sensitive: true as const } : {}),
    }));
  const entitySection = new Map(allEntities.map((e) => [e.id, e.section]));
  /** A fact filed in, or about, a folder that is sensitive by its catalog kind. */
  const inLeftOut = (f: Raw): boolean => leftOut.has(str(f.under) ?? "") || leftOut.has(str(f.subject) ?? "");
  const leftOutDirs = [...leftOut].flatMap((id) => {
    const dir = rec.entityDirs.get(id);
    return dir ? [`${dir}/`] : [];
  });
  /** A document in a folder that is sensitive by its catalog kind. */
  const docLeftOut = (path: string): boolean => leftOutDirs.some((dir) => path.startsWith(dir));
  /** A fact's section: where it is filed, else its subject's. */
  const sectionOfFact = (f: Raw): string | null => {
    const home = str(f.under) ?? str(f.subject);
    if (!home) return null;
    return entitySection.get(home) ?? (home.startsWith("sec_") ? keyOf(home) : null);
  };
  const inSensitive = (section: string | null) => section !== null && SENSITIVE_SECTIONS.has(section);
  const entities = o.includeSensitive ? allEntities : allEntities.filter((e) => !inSensitive(e.section) && !e.sensitive);

  const includesSensitive =
    rec.facts.some((f) => str(f.sensitivity) !== null || inSensitive(sectionOfFact(f)) || inLeftOut(f)) ||
    allEntities.some((e) => inSensitive(e.section) || e.sensitive) ||
    rec.documents.some((d) => sensitivePath(d.path) || docLeftOut(d.path));
  const chatSections = new Map<string, Set<string>>();
  const sensitiveChatSections = new Map<string, Set<string>>();
  const noteIn = (into: Map<string, Set<string>>, r: Raw, section: string | null) => {
    if (!section) return;
    for (const chat of chatsOf(r)) into.set(chat, (into.get(chat) ?? new Set()).add(section));
  };
  // A folder sensitive by its catalog kind files its chats apart, as a sensitive fact does.
  for (const e of rec.entities) noteIn(leftOut.has(str(e.id) ?? "") ? sensitiveChatSections : chatSections, e, str(e.section) ? keyOf(String(e.section)) : null);
  // With sensitive memories off, the chats that reach a sensitive section count there only, as a sensitive fact's do.
  const noteFact = (f: Raw, sensitive: boolean) => noteIn(sensitive ? sensitiveChatSections : chatSections, f, sectionOfFact(f));

  let facts: IndexFact[] = [];
  for (const f of rec.facts) {
    const sensitivity = str(f.sensitivity);
    const byFolder = inLeftOut(f);
    const sensitive = sensitivity !== null || inSensitive(sectionOfFact(f)) || byFolder;
    if (!str(f.id) || !str(f.subject) || (sensitive && !o.includeSensitive)) continue;
    const recorded = isRecord(f.recorded) ? f.recorded : {};
    // A sensitive fact files its chats apart, so dropping the fact also drops them from a shared part.
    noteFact(f, sensitivity !== null || byFolder);
    facts.push({
      id: String(f.id),
      subject: String(f.subject),
      under: str(f.under),
      kind: str(f.kind) ?? "note",
      key: str(f.key),
      text: str(f.text) ?? "",
      importance: importanceOf(f.importance),
      status: str(f.status) ?? "active",
      sensitivity,
      first: str(recorded.first),
      last: str(recorded.last),
      sources: chatsOf(f).length,
      ...(byFolder ? { sensitive: true as const } : {}),
    });
  }
  const max = o.maxFacts ?? MAX_INDEX_FACTS;
  const truncated = facts.length > max;
  if (truncated) facts = [...facts].sort(factOrder).slice(0, max);

  for (const r of rec.relations) {
    const from = str(r.from) ?? "";
    noteIn(leftOut.has(from) || leftOut.has(str(r.to) ?? "") ? sensitiveChatSections : chatSections, r, entitySection.get(from) ?? null);
  }
  const kept = new Set(entities.map((e) => e.id));
  const relations: IndexRelation[] = rec.relations
    .filter((r) => str(r.id) && str(r.from) && str(r.to))
    .filter((r) => o.includeSensitive || (kept.has(String(r.from)) && kept.has(String(r.to))))
    .map((r) => ({ id: String(r.id), from: String(r.from), type: str(r.type) ?? "related_to", to: String(r.to) }));

  const sensitiveOnly = (id: string): { sensitiveSections?: string[] } => {
    const plain = chatSections.get(id) ?? new Set<string>();
    const only = [...(sensitiveChatSections.get(id) ?? [])].filter((k) => !plain.has(k)).sort();
    return only.length > 0 ? { sensitiveSections: only } : {};
  };
  /**
   * With sensitive memories off, a chat whose records all sit in sensitive
   * sections, or only in folders sensitive by their catalog kind, names
   * nothing the person kept.
   */
  const onlySensitive = (id: string): boolean => {
    const reached = [...(chatSections.get(id) ?? [])];
    if (reached.length === 0) return sensitiveChatSections.has(id);
    return reached.every((k) => SENSITIVE_SECTIONS.has(k));
  };
  const sources: IndexSource[] = rec.sources
    .filter((s) => str(s.id))
    .filter((s) => o.includeSensitive || !onlySensitive(String(s.id)))
    .map((s) => ({
      id: String(s.id),
      platform: str(s.platform) ?? "",
      title: str(s.title) ?? "",
      capturedAt: str(s.capturedAt),
      messages: num(s.messages),
      sections: [...(chatSections.get(String(s.id)) ?? [])].filter((k) => o.includeSensitive || !SENSITIVE_SECTIONS.has(k)).sort(),
      ...sensitiveOnly(String(s.id)),
    }));

  const index: MemoryIndex = {
    v: 1,
    digest: manifest.digest,
    created: manifest.created,
    timeZone: manifest.timeZone,
    self: manifest.self,
    sections,
    entities,
    facts,
    relations,
    sources,
    documents: o.includeSensitive
      ? rec.documents.map((d) => (docLeftOut(d.path) ? { ...d, sensitive: true as const } : d))
      : rec.documents.filter((d) => !sensitivePath(d.path) && !docLeftOut(d.path)),
    truncated,
  };
  return { index, includesQuotes: rec.includesQuotes, includesSensitive };
}
