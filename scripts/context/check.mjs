// npm run check:context [-- folder...]
//
// Every folder in the repo holds a context.md: a heading with the folder's
// path, a sentence or two on what it is for, and a table with one row per
// file and subfolder in it. This check walks the folders git tracks (plus
// the root, and new files git does not ignore) and fails when a folder has no context.md, when a file or
// subfolder has no row, or when a row names something that is gone.
//
// A row's first cell holds the name in backticks: `file.ts`, `sub/` for a
// folder, or a glob such as `*.png` that matches files only. The folders in
// exclusions.json get no context.md (a build, a copy step or a script would
// pick it up); their parent's table describes them instead.
//
// With folder arguments, only those folders and the ones below them are
// checked. Exits non zero when anything is missing.

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const root = execFileSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8" }).trim();
const NAME = "context.md";

const exclusions = JSON.parse(readFileSync(new URL("./exclusions.json", import.meta.url), "utf8"));
for (const e of exclusions) if (!e.path || !e.reason) throw new Error(`exclusions.json: every entry needs a path and a reason (${JSON.stringify(e)})`);

/** True when the folder gets no context.md: `dir` excludes that folder alone, `dir/**` the folder and all below it. */
function excluded(dir) {
  return exclusions.some(({ path }) => (path.endsWith("/**") ? dir === path.slice(0, -3) || dir.startsWith(path.slice(0, -2)) : dir === path));
}

// Tracked files still on disk, plus new files git does not ignore, so a change is checked before it is committed.
const git = (args) => execFileSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 }).split("\0").filter(Boolean);
const files = [...new Set([...git(["ls-files", "-z"]), ...git(["ls-files", "-z", "--others", "--exclude-standard"])])].filter((f) => existsSync(join(root, f)) && statSync(join(root, f)).isFile());

/** Each folder ("" is the root) with its direct files and subfolders. */
const folders = new Map([["", { files: new Set(), dirs: new Set() }]]);
for (const file of files) {
  const parts = file.split("/");
  for (let i = 0; i < parts.length; i++) {
    const dir = parts.slice(0, i).join("/");
    if (!folders.has(dir)) folders.set(dir, { files: new Set(), dirs: new Set() });
    if (i === parts.length - 1) folders.get(dir).files.add(parts[i]);
    else folders.get(dir).dirs.add(parts[i]);
  }
}

/** A glob row as a regular expression: `*`, `?`, `[...]` and `{a,b}`, within one folder. */
function globToRegExp(glob) {
  let out = "";
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === "*") out += "[^/]*";
    else if (c === "?") out += "[^/]";
    else if (c === "[") {
      const end = glob.indexOf("]", i + 1);
      if (end < 0) out += "\\[";
      else {
        out += `[${glob.slice(i + 1, end).replace(/^!/, "^")}]`;
        i = end;
      }
    } else if (c === "{") {
      const end = glob.indexOf("}", i + 1);
      if (end < 0) out += "\\{";
      else {
        out += `(?:${glob.slice(i + 1, end).split(",").map((s) => s.replace(/[.+^$()|\\]/g, "\\$&").replace(/\*/g, "[^/]*")).join("|")})`;
        i = end;
      }
    } else out += c.replace(/[.+^$()|\\/]/g, "\\$&");
  }
  return new RegExp(`^${out}$`);
}

/** The backticked names in the first cell of each table row, skipping the header and divider rows. */
function rowNames(text) {
  const names = [];
  for (const line of text.split("\n")) {
    if (!line.trimStart().startsWith("|")) continue;
    const cell = line.trim().replace(/^\|/, "").split("|")[0];
    if (/^\s*:?-+:?\s*$/.test(cell) || /^\s*Name\s*$/.test(cell)) continue;
    names.push(...[...cell.matchAll(/`([^`]+)`/g)].map((m) => m[1].trim()));
  }
  return names;
}

const only = process.argv.slice(2).map((a) => a.replace(/^\.\/?/, "").replace(/\/+$/, ""));
const inScope = (dir) => !only.length || only.some((o) => o === "" || dir === o || dir.startsWith(`${o}/`));

const folderCount = (n) => `${n} folder${n === 1 ? "" : "s"}`;
const problems = [];
let checked = 0;
for (const [dir, { files: own, dirs }] of [...folders].sort(([a], [b]) => a.localeCompare(b))) {
  if (!inScope(dir)) continue;
  if (excluded(dir)) {
    if (own.has(NAME)) problems.push(`${dir}/${NAME}: must not exist, the folder is in exclusions.json`);
    continue;
  }
  checked++;
  const label = dir || "(root)";
  if (!own.has(NAME)) {
    problems.push(`${label}: no ${NAME}`);
    continue;
  }
  const text = readFileSync(join(root, dir, NAME), "utf8");
  const heading = text.match(/^# (.+)$/m)?.[1].trim();
  if (dir && heading !== dir) problems.push(`${label}/${NAME}: heading should be "# ${dir}"`);
  if (!dir && !heading) problems.push(`${NAME}: no "# " heading`);

  const covered = new Set([NAME]);
  for (const name of rowNames(text)) {
    if (name === NAME) continue;
    if (name.endsWith("/")) {
      const sub = name.slice(0, -1);
      if (dirs.has(sub)) covered.add(`${sub}/`);
      else problems.push(`${label}/${NAME}: row \`${name}\` names no folder here`);
    } else if (/[*?[{]/.test(name)) {
      const re = globToRegExp(name);
      const hits = [...own].filter((f) => f !== NAME && re.test(f));
      if (hits.length) hits.forEach((f) => covered.add(f));
      else problems.push(`${label}/${NAME}: glob row \`${name}\` matches no file here`);
    } else if (own.has(name)) covered.add(name);
    else if (dirs.has(name)) problems.push(`${label}/${NAME}: row \`${name}\` is a folder; write \`${name}/\``);
    else problems.push(`${label}/${NAME}: row \`${name}\` names nothing here`);
  }
  for (const f of own) if (!covered.has(f)) problems.push(`${label}/${NAME}: no row for \`${f}\``);
  for (const d of dirs) if (!covered.has(`${d}/`)) problems.push(`${label}/${NAME}: no row for \`${d}/\``);
}

for (const { path } of exclusions) {
  const dir = path.replace(/\/\*\*$/, "");
  if (!folders.has(dir)) problems.push(`exclusions.json: ${path} is not a folder in the repo`);
}

if (problems.length) {
  console.error(`check:context: ${problems.length} problem${problems.length === 1 ? "" : "s"} in ${folderCount(checked)}\n`);
  for (const p of problems) console.error(`  ${p}`);
  console.error(`\nEach folder needs a ${NAME} with one row per file and subfolder; see CONTRIBUTING.md.`);
  process.exit(1);
}
console.log(`check:context: ${folderCount(checked)}, every file and subfolder described`);
