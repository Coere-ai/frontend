import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";

import { THIRD_PARTY_SCRIPTS, scriptSrc } from "./registry";

// Public pages carry no script-src policy (a policy on static pages would need
// unsafe-inline or hashes), so this test is the rule instead: a script from
// another host may load only through the consent registry, and only once its
// purpose is granted.

const ROOT = process.cwd();
const REGISTRY = path.join("src", "lib", "consent", "registry.ts");

function walk(dir: string, keep: (file: string) => boolean, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name.startsWith(".")) continue;
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) walk(full, keep, out);
    else if (keep(full)) out.push(full);
  }
  return out;
}

const code = [...walk(path.join(ROOT, "src"), (f) => /\.(ts|tsx|mjs|js)$/.test(f) && !/\.test\.ts$/.test(f)), ...walk(path.join(ROOT, "demos"), (f) => /\.(ts|tsx)$/.test(f))];
const rel = (f: string) => path.relative(ROOT, f);
const EXTERNAL_SCRIPT = /["'`](?:https?:)?\/\/[^"'`\s]+\.m?js(?:\?[^"'`\s]*)?["'`]/;

test("no page uses next/script", () => {
  const found = code.filter((f) => /from\s+["']next\/script["']/.test(readFileSync(f, "utf8"))).map(rel);
  assert.deepEqual(found, []);
});

test("no external script address outside the registry", () => {
  const found = code.filter((f) => rel(f) !== REGISTRY && EXTERNAL_SCRIPT.test(readFileSync(f, "utf8"))).map(rel);
  assert.deepEqual(found, []);
});

test("no script tag in a page with a src from another host", () => {
  const found = code.filter((f) => /<script\b[^>]*\bsrc=\{?["'`]?(?:https?:)?\/\//.test(readFileSync(f, "utf8"))).map(rel);
  assert.deepEqual(found, []);
});

test("a script element made in code takes a same site file or a registry address", () => {
  const bad: string[] = [];
  for (const f of code) {
    const text = readFileSync(f, "utf8");
    if (!/createElement\(\s*["']script["']\s*\)/.test(text)) continue;
    for (const m of text.matchAll(/\.src\s*=\s*([^;\n]+)/g)) {
      const value = m[1].trim();
      const literal = /^["'`]([^"'`]*)["'`]$/.exec(value);
      if (literal) {
        if (/^(?:https?:)?\/\//.test(literal[1])) bad.push(`${rel(f)}: ${value}`);
      } else if (!/from\s+["']@\/lib\/consent\/registry["']/.test(text)) {
        bad.push(`${rel(f)}: ${value} (not from the registry)`);
      }
    }
  }
  assert.deepEqual(bad, []);
});

test("the built previews and static pages load no script from another host", () => {
  const files = walk(path.join(ROOT, "public"), (f) => /\.html?$/.test(f));
  const found = files.filter((f) => /<script\b[^>]*\bsrc=["']?(?:https?:)?\/\//i.test(readFileSync(f, "utf8"))).map(rel);
  assert.deepEqual(found, []);
});

test("each registry script names its purpose and loads only when that purpose is granted", () => {
  for (const [id, entry] of Object.entries(THIRD_PARTY_SCRIPTS) as [string, { purpose: string; src: string; origin: string }][]) {
    assert.ok(entry.purpose === "analytics" || entry.purpose === "booking", id);
    assert.match(entry.src, /^https:\/\//, id);
    assert.equal(new URL(entry.src).origin, entry.origin, id);
  }
  assert.equal(scriptSrc("cal", { analytics: true, booking: false }), null);
  assert.equal(scriptSrc("cal", { analytics: false, booking: true }), THIRD_PARTY_SCRIPTS.cal.src);
});
