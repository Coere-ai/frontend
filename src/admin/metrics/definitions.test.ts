import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";

import { definitionOf, definitionsFor, hrefOf, METRIC_DEFINITIONS } from "./definitions";

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(n) ? [p] : [];
  });
}

describe("the metric definitions", () => {
  test("ids are unique, stable in shape, and every field is filled", () => {
    const ids = METRIC_DEFINITIONS.map((d) => d.id);
    assert.equal(new Set(ids).size, ids.length);
    for (const d of METRIC_DEFINITIONS) {
      assert.match(d.id, /^[a-z]+\.[a-z0-9-]+$/, d.id);
      assert.ok(d.id.startsWith(`${d.page}.`), d.id);
      assert.match(d.section, /^[a-z0-9-]+$/, d.id);
      assert.ok(d.label.length > 0 && d.label.length <= 40, d.id);
    }
  });

  test("each is one to three short plain sentences, with no dashes as punctuation", () => {
    for (const d of METRIC_DEFINITIONS) {
      const sentences = d.definition.split(/(?<=[.!?])\s+/).filter(Boolean);
      assert.ok(sentences.length >= 1 && sentences.length <= 3, `${d.id}: ${sentences.length}`);
      assert.ok(d.definition.length <= 300, d.id);
      assert.doesNotMatch(d.definition, /[–—]| - /, d.id);
      assert.match(d.definition, /[.]$/, d.id);
    }
  });

  test("every id a page names exists", () => {
    const used = new Set<string>();
    for (const f of [...files(join(process.cwd(), "src/admin")), ...files(join(process.cwd(), "src/stats"))]) {
      const src = readFileSync(f, "utf8");
      for (const m of src.matchAll(/\bdef\("([a-z]+\.[a-z0-9-]+)"\)/g)) used.add(m[1]!);
      for (const m of src.matchAll(/"((?:growth|retention)\.[a-z0-9-]+)"/g)) if (/^(growth|retention)\.(funnel|d)/.test(m[1]!)) used.add(m[1]!);
    }
    assert.ok(used.size > 40, `only ${used.size} ids used`);
    for (const id of used) assert.ok(definitionOf(id), `no definition for ${id}`);
    for (const n of [1, 7, 30]) assert.ok(definitionOf(`retention.d${n}`));
  });

  test("helpers", () => {
    assert.equal(definitionOf("nope.nope"), undefined);
    assert.equal(hrefOf(METRIC_DEFINITIONS.find((d) => d.id === "growth.dau")!), "/admin/growth#active");
    assert.ok(definitionsFor("retention").every((d) => d.page === "retention"));
  });
});
