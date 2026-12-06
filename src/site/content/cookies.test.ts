import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import Module from "node:module";
import path from "node:path";
import { test } from "node:test";

import { cookieRows, rowFor, type StorageKind } from "./cookies";

// The cookie and storage list on /privacy#cookies must name everything the
// site and its previews write. This reads the code for every cookie set,
// every storage write and every IndexedDB open, and fails on one the list
// leaves out.

const loader = Module as unknown as { _resolveFilename: (request: string, ...rest: unknown[]) => string };
const resolve = loader._resolveFilename;
const empty = path.join(process.cwd(), "node_modules/server-only/empty.js");
loader._resolveFilename = function (request: string, ...rest: unknown[]) {
  return request === "server-only" ? empty : resolve.call(this, request, ...rest);
};

const ROOT = process.cwd();

function walk(dir: string, keep: (file: string) => boolean, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name.startsWith(".")) continue;
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) walk(full, keep, out);
    else if (keep(full)) out.push(full);
  }
  return out;
}

const source = [...walk(path.join(ROOT, "src"), (f) => /\.(ts|tsx)$/.test(f) && !/\.test\.ts$/.test(f)), ...walk(path.join(ROOT, "demos"), (f) => /\.(ts|tsx)$/.test(f))];
const texts = new Map(source.map((f) => [f, readFileSync(f, "utf8")]));
const all = [...texts.values()].join("\n");

/** A constant's string value, from its declaration anywhere in the code. */
function constant(name: string): string | null {
  const m = new RegExp(`\\b(?:const|let)\\s+${name}\\s*(?::[^=]+)?=\\s*["'\`]([^"'\`]+)["'\`]`).exec(all);
  return m ? m[1] : null;
}

/** A call's first argument as a name: a literal, or a constant it names. */
function argName(arg: string): string | null {
  const literal = /^["'`]([^"'`]+)["'`]$/.exec(arg.trim());
  if (literal) return literal[1];
  return /^[A-Za-z_$][\w$]*$/.test(arg.trim()) ? constant(arg.trim()) : null;
}

/** The saved keys of every sidebar size: `key: "..."` in a constant typed SidebarSize. */
function sidebarKeys(): string[] {
  return [...all.matchAll(/:\s*SidebarSize\s*=\s*\{[^}]*\bkey:\s*"([^"]+)"/g)].map((m) => m[1]);
}

type Found = { kind: StorageKind; name: string; where: string };

function found(): Found[] {
  const out: Found[] = [];
  for (const [file, text] of texts) {
    const where = path.relative(ROOT, file);
    for (const m of text.matchAll(/(?:cookies\(\)\)|\bjar|\.cookies)\.set\(\s*([^,)]+)/g)) {
      const arg = m[1].trim();
      // Supabase's setAll hands over its own cookie names.
      if (arg === "name") out.push({ kind: "cookie", name: "sb-project-auth-token", where });
      else out.push({ kind: "cookie", name: argName(arg) ?? `unresolved ${arg}`, where });
    }
    for (const m of text.matchAll(/document\.cookie\s*=\s*([^;\n]+)/g)) {
      const call = /^([A-Za-z_$][\w$]*)\(/.exec(m[1].trim());
      // A helper builds the string; its body names the cookie.
      const helper = call ? new RegExp(`function\\s+${call[1]}\\b[\\s\\S]*?return\\s+\`\\$\\{([A-Z_]+)\\}=`).exec(all) : null;
      out.push({ kind: "cookie", name: helper ? (constant(helper[1]) ?? helper[1]) : `unresolved ${m[1]}`, where });
    }
    for (const [kind, re] of [
      ["localStorage", /localStorage\.setItem\(\s*([^,)]+)/g],
      ["sessionStorage", /sessionStorage\.setItem\(\s*([^,)]+)/g],
      ["indexedDB", /indexedDB\.open\(\s*([^,)]+)/g],
    ] as const) {
      for (const m of text.matchAll(re)) {
        // A sized sidebar saves under its own key (src/admin/sidebar-size.ts): each size's key is one write.
        const sized = /^\w+\.key$/.test(m[1].trim()) ? sidebarKeys() : [];
        if (sized.length) for (const name of sized) out.push({ kind, name, where });
        else out.push({ kind, name: argName(m[1]) ?? `unresolved ${m[1]}`, where });
      }
    }
  }
  return out;
}

test("every cookie and storage key the code writes has a row", () => {
  const writes = found();
  assert.ok(writes.length >= 6, "the scan finds the site's writes");
  const missing = writes.filter((w) => !rowFor(w.name, w.kind)).map((w) => `${w.kind} ${w.name} (${w.where})`);
  assert.deepEqual(missing, []);
});

test("the scan reads the writes made through helpers and constants", () => {
  const names = new Set(found().map((w) => `${w.kind} ${w.name}`));
  for (const n of ["cookie coere_signed_in", "cookie coere_ext", "cookie coere_stats", "cookie coere_consent", "cookie sb-project-auth-token", "sessionStorage coere.dashboard.reloaded", "localStorage site.vid"]) {
    assert.ok(names.has(n), n);
  }
});

test("the storage the live previews write has rows", () => {
  const bundles = walk(path.join(ROOT, "public", "preview"), (f) => f.endsWith(".js"));
  const keys = new Set<string>();
  for (const f of bundles) {
    const text = readFileSync(f, "utf8");
    const values = (v: string) => [...text.matchAll(new RegExp(`\\b${v.replace(/\$/g, "\\$")}="([^"]+)"`, "g"))].map((m) => m[1]);
    for (const m of text.matchAll(/indexedDB\.open\(([\w$]+|"[^"]+")/g)) {
      for (const v of m[1].startsWith('"') ? [m[1].slice(1, -1)] : values(m[1])) if (/^coere/.test(v)) keys.add(`indexedDB ${v}`);
    }
    for (const m of text.matchAll(/localStorage\.setItem\("([^"]+)"/g)) keys.add(`localStorage ${m[1]}`);
    for (const m of text.matchAll(/getItem\(([\w$]+)\)/g)) for (const v of values(m[1])) if (/^coere\.[a-z.]+$/.test(v)) keys.add(`localStorage ${v}`);
  }
  assert.ok(keys.has("indexedDB coere-console"));
  const missing = [...keys].filter((k) => {
    const [kind, name] = k.split(" ") as [StorageKind, string];
    return !rowFor(name, kind);
  });
  assert.deepEqual(missing, []);
});

test("each row says what it is for, who sets it, how long it lasts and whether it is needed", () => {
  const names = new Set<string>();
  for (const row of cookieRows) {
    assert.ok(!names.has(`${row.kind} ${row.name}`), `${row.name} twice`);
    names.add(`${row.kind} ${row.name}`);
    for (const field of ["purpose", "setBy", "lasts"] as const) assert.ok(row[field].trim().length >= 5, `${row.name} ${field}`);
    assert.ok(["necessary", "analytics", "booking"].includes(row.category), row.name);
    assert.doesNotMatch(`${row.purpose} ${row.lasts}`, /\u2014|\u2013| - /, `${row.name}: no dashes`);
  }
  assert.equal(rowFor("site.vid", "localStorage")?.category, "analytics");
  assert.equal(rowFor("coere_consent", "cookie")?.category, "necessary");
  assert.ok(cookieRows.some((r) => r.category === "booking" && /Cal\.com/.test(r.setBy)), "Cal.com is named");
  assert.ok(rowFor("sb-abcdefghijklmnop-auth-token.1", "cookie"), "Supabase's chunked session cookie");
});

test("signing out clears the extension cookie with the signed in hint", async () => {
  const { clearHints } = await import("@/lib/auth/hint-cookie");
  const set: { name: string; value: string; maxAge?: number }[] = [];
  clearHints({ set: (name: string, value: string, options: { maxAge?: number }) => set.push({ name, value, maxAge: options.maxAge }) });
  assert.deepEqual(
    set.map((s) => [s.name, s.value, s.maxAge]).sort(),
    [
      ["coere_ext", "", 0],
      ["coere_signed_in", "", 0],
    ],
  );
});

test("the site statistics switch names what a yes lets the site keep, in every language", async () => {
  // What /api/site/track stores on a yes (src/lib/analytics/record.ts): the
  // pages and time, scroll and sections, the links clicked, the referrer,
  // the device, browser and system, and the country and city.
  const words: Record<string, RegExp[]> = {
    en: [/pages/, /how long/, /links clicked/, /came from/, /device/, /browser/, /system/, /country/, /city/],
    es: [/páginas/, /tiempo/, /enlaces/, /vienes/, /dispositivo/, /navegador/, /sistema/, /país/, /ciudad/],
    fr: [/pages/, /temps/, /liens/, /venez/, /appareil/, /navigateur/, /système/, /pays/, /ville/],
    ja: [/ページ/, /時間/, /リンク/, /来訪元/, /端末/, /ブラウザ/, /OS/, /国/, /都市/],
    nl: [/pagina/, /hoe lang/, /links/, /vandaan/, /apparaat/, /browser/, /systeem/, /land/, /stad/],
  };
  for (const [lang, list] of Object.entries(words)) {
    const { chrome } = (await import(`../i18n/messages/${lang}/chrome`)) as { chrome: { consent: { analyticsLine: string } } };
    for (const word of list) assert.match(chrome.consent.analyticsLine, word, `${lang} names ${word}`);
  }
});
