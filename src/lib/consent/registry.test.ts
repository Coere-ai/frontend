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

/** An address on another host: http(s) or protocol relative. */
const ABSOLUTE = /^(?:https?:)?\/\//i;
/** A string literal that holds an address on another host which looks like a script or a tag loader. */
const EXTERNAL_SCRIPT =
  /["'`](?:https?:)?\/\/[^"'`\s]+?(?:\.m?js|\/(?:js|gtag|gtm|tag|tags|embed|loader|sdk|pixel|analytics|script|scripts))(?:[/?.#][^"'`\s]*)?["'`]/i;
const IMPORTS_REGISTRY = /from\s+["']@\/lib\/consent\/registry["']/;

/** The text a source value stands for: a literal's own text, a constant declared in the same file, or null when it cannot be told. */
function resolve(text: string, value: string): string | null {
  const v = value.trim().replace(/^\{|\}$/g, "").trim();
  const literal = /^["'`]([^"'`]*)["'`]$/.exec(v);
  if (literal) return literal[1];
  if (/^[A-Za-z_$][\w$]*$/.test(v)) {
    const decl = new RegExp(`\\b(?:const|let|var)\\s+${v.replace(/\$/g, "\\$")}\\s*(?::[^=]+)?=\\s*["'\`]([^"'\`]*)["'\`]`).exec(text);
    if (decl) return decl[1];
  }
  return null;
}

/**
 * Every way this file could load a script or a frame from another host
 * outside the consent registry. The registry itself is the one place such an
 * address may live, and a file that takes its address from scriptSrc() is
 * gated by the purpose that address needs.
 */
function scriptProblems(file: string, text: string): string[] {
  if (file === REGISTRY) return [];
  const out: string[] = [];
  const gated = IMPORTS_REGISTRY.test(text);
  if (/from\s+["']next\/script["']/.test(text)) out.push(`${file}: next/script`);
  const address = EXTERNAL_SCRIPT.exec(text);
  if (address) out.push(`${file}: script address ${address[0]}`);

  // <script src=...> in JSX or markup: an address on another host, or one that cannot be told and is not the registry's.
  for (const m of text.matchAll(/<script\b[^>]*?\bsrc=(\{[^}]*\}|"[^"]*"|'[^']*')/g)) {
    const value = resolve(text, m[1]);
    if (value === null ? !(gated && /scriptSrc\(/.test(m[1])) : ABSOLUTE.test(value)) out.push(`${file}: <script src=${m[1]}>`);
  }
  // <link rel="preload" as="script"> and <link rel="modulepreload"> fetch a script too.
  for (const m of text.matchAll(/<link\b[^>]*>/g)) {
    if (!/\bas=["']script["']|\brel=["']modulepreload["']/.test(m[0])) continue;
    const href = /\bhref=(\{[^}]*\}|"[^"]*"|'[^']*')/.exec(m[0]);
    const value = href ? resolve(text, href[1]) : null;
    if (value === null || ABSOLUTE.test(value)) out.push(`${file}: ${m[0].slice(0, 80)}`);
  }
  // A frame from another host is a third party too. Frames whose address comes from a prop cannot be told here.
  for (const m of text.matchAll(/<iframe\b[^>]*?\bsrc=(\{[^}]*\}|"[^"]*"|'[^']*')/g)) {
    const value = resolve(text, m[1]);
    if (value !== null && ABSOLUTE.test(value)) out.push(`${file}: <iframe src=${m[1]}>`);
  }
  // A script or frame element made in code: .src = or setAttribute("src", ...).
  // A script's address must be told or come from the registry. A frame's only
  // fails when it is told and on another host, as a page's own frames take
  // their address from a variable.
  const makesScript = /createElement\(\s*["']script["']\s*\)/.test(text);
  if (makesScript || /createElement\(\s*["']iframe["']\s*\)/.test(text)) {
    const sinks = [...text.matchAll(/\.src\s*=\s*([^;\n]+)/g), ...text.matchAll(/setAttribute\(\s*["']src["']\s*,\s*([^)\n]+)\)/g)];
    for (const m of sinks) {
      const value = resolve(text, m[1]);
      if (value === null ? makesScript && !gated : ABSOLUTE.test(value)) out.push(`${file}: src ${m[1].trim()}${value === null ? " (not from the registry)" : ""}`);
    }
  }
  return out;
}

test("no page uses next/script", () => {
  const found = code.filter((f) => /from\s+["']next\/script["']/.test(readFileSync(f, "utf8"))).map(rel);
  assert.deepEqual(found, []);
});

test("no script or frame from another host outside the registry", () => {
  const found = code.flatMap((f) => scriptProblems(rel(f), readFileSync(f, "utf8")));
  assert.deepEqual(found, []);
});

test("the guard catches the usual ways a tag is added", () => {
  const caught = (text: string) => scriptProblems("src/app/layout.tsx", text).length > 0;
  // Google's tag: no .js, and the address sits in a constant.
  assert.ok(caught(`const GTAG = "https://www.googletagmanager.com/gtag/js?id=G-ABC";\nexport const L = () => <script async src={GTAG} />;`));
  assert.ok(caught(`<script async src="https://plausible.io/js/script.js" />`));
  assert.ok(caught(`<script src={props.tag} />`), "a src that cannot be told");
  assert.ok(caught(`const s = document.createElement("script");\ns.setAttribute("src", url);`));
  assert.ok(caught(`const s = document.createElement("script");\ns.src = "//cdn.other.net/x";`));
  assert.ok(caught(`<link rel="preload" as="script" href="https://cdn.other.net/a" />`));
  assert.ok(caught(`<link rel="modulepreload" href={MOD} />`));
  assert.ok(caught(`const VIDEO = "https://www.youtube.com/embed/abc";\n<iframe src={VIDEO} />`));
  assert.ok(caught(`const f = document.createElement("iframe");\nf.src = "https://widget.other.net/";`));
  assert.ok(caught(`import Script from "next/script";`));
  // What the site does today passes.
  assert.ok(!caught(`const PAGE = "/preview/live/compare/index.html";\n<iframe src={PAGE} />`));
  assert.ok(!caught(`<iframe src={src} title="Coere" />`));
  assert.ok(!caught(`const f = document.createElement("iframe");\nf.src = path;`));
  assert.ok(!caught(`const s = document.createElement("script");\ns.src = "console.js";`));
  assert.ok(!caught(`import { scriptSrc } from "@/lib/consent/registry";\nconst s = document.createElement("script");\ns.src = src;`));
  assert.ok(!caught(`<a href="https://cal.com/coere/demo">Book</a>`));
  assert.ok(!caught(`<script type="application/ld+json" dangerouslySetInnerHTML={{ __html: data }} />`));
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
