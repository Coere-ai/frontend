// `npm run sync:cloud [-- --coere-v2 <dir>] [--allow-changes]`: brings
// coere-v2's apps/cloud into this site (coere-v2 docs/design/v4-thin.md
// 13.11). It runs `pnpm --filter @coere/cloud run inproc` in the coere-v2
// checkout at its current commit, then copies the result in:
//
// - vendor/coere-cloud/cloud.mjs, its assets/ (MiniLM and onnxruntime's
//   wasm) and app-manifest.json, which the front door loads in process;
// - public/app-assets/<hash>/, the Console's web build, served by this site;
//   the build before it stays, so a page open across a deploy keeps loading;
// - vendor/coere-cloud/VERSION, the coere-v2 commit it came from.
//
// Commit the result: a Vercel build of this site then needs no coere-v2.
// It refuses a coere-v2 tree with changes unless --allow-changes.

import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const { values } = parseArgs({ options: { "coere-v2": { type: "string", default: process.env.COERE_V2 ?? "../coere-v2" }, "allow-changes": { type: "boolean", default: false } } });
const coereV2 = resolve(ROOT, values["coere-v2"]);
execFileSync("pnpm", ["--filter", "@coere/cloud", "run", "inproc"], { cwd: coereV2, stdio: "inherit" });
const built = join(coereV2, "apps/cloud/dist-inproc");
const version = JSON.parse(readFileSync(join(built, "VERSION"), "utf8"));
if (version.dirty && !values["allow-changes"]) throw new Error(`coere-v2 has uncommitted changes at ${version.commit}; commit them first, or pass --allow-changes for a local try.`);

const vendor = join(ROOT, "vendor/coere-cloud");
rmSync(join(vendor, "assets"), { recursive: true, force: true });
mkdirSync(vendor, { recursive: true });
cpSync(join(built, "cloud.mjs"), join(vendor, "cloud.mjs"));
cpSync(join(built, "assets"), join(vendor, "assets"), { recursive: true });
cpSync(join(built, "app-assets", "manifest.json"), join(vendor, "app-manifest.json"));
cpSync(join(built, "VERSION"), join(vendor, "VERSION"));

const pub = join(ROOT, "public/app-assets");
mkdirSync(pub, { recursive: true });
const before = existsSync(join(vendor, "previous-web")) ? readFileSync(join(vendor, "previous-web"), "utf8").trim() : null;
cpSync(join(built, "app-assets", version.web), join(pub, version.web), { recursive: true });
// Keep this build and the one before it; older folders go.
for (const name of readdirSync(pub)) if (name !== version.web && name !== before) rmSync(join(pub, name), { recursive: true, force: true });
writeFileSync(join(vendor, "previous-web"), `${version.web}\n`);
console.log(`sync:cloud: coere-v2 ${version.commit.slice(0, 12)}${version.dirty ? " (with changes)" : ""}, web build ${version.web}`);
