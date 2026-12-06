import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { ADMIN_SECTIONS } from "../nav-sections";

import { anchorId, slug } from "./anchor";
import { entryByHref, formatValue, hrefFor, readPath, REGISTRY } from "./registry";

const ROOT = join(import.meta.dirname, "..", "..");

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return files(path);
    return /\.tsx$/.test(name) && !name.endsWith(".test.tsx") ? [path] : [];
  });
}

/** Every string the admin pages and the shared panel parts could build an anchor from. */
const SOURCE = [...files(join(ROOT, "admin")), ...files(join(ROOT, "stats", "panel"))].map((f) => readFileSync(f, "utf8")).join("\n");
const QUOTED = new Set([...SOURCE.matchAll(/"([^"\n]{1,120})"/g)].map((m) => m[1]!));
/** Templates given as a label, a title or an id (a prop, or a field of a StatList item), the only places an anchor is built from. */
const TEMPLATES = [
  ...[...SOURCE.matchAll(/\b(?:label|title|id)(?:=\{|: )`([^`\n]{1,160})`/g)].map((m) => m[1]!).filter((t) => t.includes("${")),
  // A tab row names each tab `${id}-tab-${tab}` (TabCapsules in stats/panel/ui.tsx).
  ...[...SOURCE.matchAll(/<TabCapsules id="([a-z-]+)"/g)].map((m) => `${m[1]}-tab-\${tab}`),
];

/** A template as a pattern: its fixed words slugged, each ${...} anything. */
function templatePattern(t: string, prefix: string): RegExp | null {
  const marked = t.replace(/\$\{[^}]*\}/g, "\u0000");
  // A label's anchor stops at its first comma or bracket (anchor.ts); an id is taken whole.
  const head = prefix ? (marked.split(/[,(]/)[0] ?? "") : marked;
  const parts = head.split("\u0000").map((p) => (prefix ? slug(p) : p.replace(/[^a-z0-9-]/gi, "").toLowerCase()));
  // A template must start with fixed words, or it would match anything.
  if ((parts[0] ?? "").replace(/-/g, "").length < 1) return null;
  const body = parts.map((p) => p.replace(/[-]/g, "\\-")).join("[a-z0-9-]*");
  return new RegExp(`^${prefix}${body}[a-z0-9-]*$`);
}

function anchorInSource(anchor: string): boolean {
  if (QUOTED.has(anchor)) return true;
  const kind = anchor.startsWith("tile-") ? "tile" : "section";
  for (const q of QUOTED) if (anchorId(kind, q) === anchor) return true;
  return TEMPLATES.some((t) => templatePattern(t, `${kind}-`)?.test(anchor) || templatePattern(t, "")?.test(anchor));
}

test("every entry has a unique id, a known page and its page's path", () => {
  const ids = REGISTRY.map((e) => e.id);
  assert.equal(new Set(ids).size, ids.length, `duplicate ids: ${ids.filter((id, i) => ids.indexOf(id) !== i).join(", ")}`);
  const pages = new Map(ADMIN_SECTIONS.map((s) => [s.id, s.href]));
  for (const e of REGISTRY) {
    assert.equal(e.path, pages.get(e.page), e.id);
    assert.ok(e.label.trim() && e.definition.trim(), e.id);
    assert.doesNotMatch(e.definition, /[—–]/, `${e.id} uses a dash as punctuation`);
  }
});

test("every admin page has a page entry", () => {
  for (const s of ADMIN_SECTIONS) assert.ok(REGISTRY.some((e) => e.page === s.id && e.kind === "page"), s.id);
});

test("anchors are unique on their page", () => {
  const seen = new Map<string, string>();
  for (const e of REGISTRY) {
    if (!e.anchor || e.kind === "action") continue;
    const key = `${e.page} ${e.anchor}`;
    assert.ok(!seen.has(key), `${e.id} and ${seen.get(key)} share ${key}`);
    seen.set(key, e.id);
  }
});

test("every anchor is set by the pages' source", () => {
  const missing = REGISTRY.filter((e) => e.anchor && !anchorInSource(e.anchor)).map((e) => `${e.id} (${e.anchor})`);
  assert.deepEqual(missing, []);
  assert.equal(anchorInSource("tile-no-such-figure-anywhere"), false);
});

test("an action's anchor is a section the registry knows on the same page", () => {
  for (const e of REGISTRY.filter((x) => x.kind === "action" && x.anchor)) {
    assert.ok(
      REGISTRY.some((o) => o.kind !== "action" && o.page === e.page && o.anchor === e.anchor),
      e.id,
    );
  }
});

test("anchors take the words before a comma or a bracket", () => {
  assert.equal(anchorId("section", "Cost per model, this month"), "section-cost-per-model");
  assert.equal(anchorId("section", "Blocked addresses (3 live)"), "section-blocked-addresses");
  assert.equal(anchorId("tile", "DAU/MAU"), "tile-dau-mau");
});

test("hrefs carry the anchor as the hash and find their entry again", () => {
  const e = REGISTRY.find((x) => x.id === "growth.tile-new-users")!;
  assert.equal(hrefFor(e), "/admin/growth#tile-new-users");
  assert.equal(entryByHref("/admin/growth#tile-new-users")?.id, e.id);
  assert.equal(entryByHref("/admin/growth")?.kind, "page");
});

test("live values read dotted paths and write figures as the pages do", () => {
  assert.equal(readPath({ a: { b: 3 } }, "a.b"), 3);
  assert.equal(readPath({ rows: [1, 2] }, "rows.length"), 2);
  assert.equal(readPath(null, "a"), undefined);
  assert.equal(formatValue(1234, "count"), "1.2K");
  assert.equal(formatValue(12_500_000, "money"), "$12.50");
  assert.equal(formatValue(0.125, "percent"), "12.5%");
  assert.equal(formatValue(0.1, "signed"), "+10%");
  assert.equal(formatValue(null, "count"), null);
  assert.equal(formatValue(2048, "bytes"), "2 KB");
  assert.equal(formatValue(7200, "seconds"), "2 h");
  assert.equal(formatValue(0.5, "hours"), "30 min");
});
