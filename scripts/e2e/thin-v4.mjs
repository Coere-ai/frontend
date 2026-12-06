// Thin v4 end to end on this computer (coere-v2 docs/design/v4-thin.md,
// Phase 3): the fake thin build of the extension, coere-v2's apps/cloud
// built and on next start, this site on next dev with its front door, the
// fake Supabase with every migration (file 17 and file 18 included), the
// fake AI sites and the fake Claude behind the site's own proxy. It walks
// the person's journey and prints one line a step. Run under tsx, since it
// loads coere-v2's TypeScript fakes:
//
//   npx tsx scripts/e2e/thin-v4.mjs --user owner --password 'a long password'
//
// Options: --coere-v2 <dir> (default ../coere-v2 or COERE_V2), --only 1,2,3
// (steps to run; later steps need the earlier ones), --in-process (the one
// Vercel project: no apps/cloud process, the site from npm run build on
// next start runs vendor/coere-cloud in its front door), --out <file> (the
// report as Markdown), --keep (leave the stack up at the end until Ctrl+C).
// Before it: in coere-v2, the fake thin build
// (`COERE_VERSION=4 COERE_THIN=1 pnpm --filter @coere/extension build:fake`)
// and apps/cloud's build (`pnpm --filter @coere/cloud run build`).

import { existsSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { loadPlaywright } from "../screenshots/lib/playwright.mjs";
import { startThinStack } from "./thin/stack.mjs";
import { launchThin } from "./thin/browser.mjs";
import { STEPS } from "./thin/journey.mjs";

const { values } = parseArgs({
  options: {
    "coere-v2": { type: "string", default: process.env.COERE_V2 ?? "../coere-v2" },
    user: { type: "string" },
    password: { type: "string" },
    only: { type: "string" },
    out: { type: "string" },
    keep: { type: "boolean", default: false },
    debug: { type: "string" },
    "in-process": { type: "boolean", default: false },
  },
});
if (!values.user || !values.password) throw new Error("--user and --password are required: the admin sign in for this run.");
const coereV2 = resolve(values["coere-v2"]);
const extensionDir = join(coereV2, "apps/extension/.output/chrome-mv3-fake-v4-thin");
if (!existsSync(join(extensionDir, "manifest.json"))) throw new Error(`No fake thin build at ${extensionDir}.`);

const { unpackedExtensionId } = await import(join(coereV2, "tests/e2e/helpers/raw/extension-id.ts"));
// The memory specs' corpus: chats on ChatGPT, Claude and Gemini the fake Claude reads into memory.
const { memorySites } = await import(join(coereV2, "tests/e2e/helpers/memory/corpus.ts"));
const PLATFORMS = ["chatgpt", "claude", "gemini"];
const data = memorySites();
const extensionId = unpackedExtensionId(extensionDir);
const only = values.only ? new Set(values.only.split(",").map((s) => Number(s.trim()))) : null;

const started = Date.now();
console.log(`thin v4 walkthrough: starting the stack (extension ${extensionId})`);
const stack = await startThinStack({ coereV2, user: values.user, password: values.password, extensionId, platforms: PLATFORMS, data, inProcess: values["in-process"] });
const playwright = loadPlaywright(coereV2);
const browser = await launchThin(playwright, { extensionDir, proxy: stack.proxy, gate: stack.gate, sites: stack.sites, supabaseSpki: stack.fake.tls.spki });
// A stopped run still stops the stack: next dev and apps/cloud run in groups of their own.
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.once(signal, () => {
    if (values.keep && signal === "SIGINT") return;
    void browser.close().catch(() => undefined).finally(() => stack.stop().finally(() => process.exit(130)));
  });
}
const run = { coereV2, extensionId, extensionDir, stack, browser, playwright, data, platforms: PLATFORMS, admin: { user: values.user, password: values.password }, debugDir: values.debug ?? null, since: new Date().toISOString(), console: [], state: {} };
// Every page's console errors and warnings, for a failed step's notes (--debug keeps them with a picture).
const listen = (page) => {
  page.on("console", (m) => (m.type() === "error" || m.type() === "warning") && run.console.push(`${page.url().slice(0, 80)} ${m.type()}: ${m.text().slice(0, 300)}`));
  page.on("response", (r) => r.status() >= 400 && run.console.push(`${page.url().slice(0, 60)} ${r.request().method()} ${r.url().slice(0, 120)} -> ${r.status()}`));
};
browser.context.pages().forEach(listen);
browser.context.on("page", listen);
// The worker's own console too: Extract all and the uploads run there.
const listenWorker = (w) => w.on("console", (m) => (m.type() === "error" || m.type() === "warning") && run.console.push(`worker ${m.type()}: ${m.text().slice(0, 300)}`));
browser.context.serviceWorkers().forEach(listenWorker);
browser.context.on("serviceworker", listenWorker);
console.log(`stack up in ${Math.round((Date.now() - started) / 1000)} s`);

const rows = [];
for (const step of STEPS) {
  if (only ? !only.has(step.n) : step.debugOnly) continue;
  const t0 = Date.now();
  let result = "pass";
  let notes = "";
  try {
    notes = (await step.run(run)) ?? "";
  } catch (e) {
    result = "fail";
    notes = e instanceof Error ? e.message.split("\n")[0].slice(0, 400) : String(e);
    if (process.env.THIN_VERBOSE) console.error(e);
    if (run.debugDir) await keepDebug(run, step.n).catch(() => undefined);
  }
  if (typeof notes === "object" && notes !== null) ({ result = result, notes = "" } = notes);
  const secs = Math.round((Date.now() - t0) / 1000);
  rows.push({ n: step.n, name: step.name, result, secs, notes });
  console.log(`${step.n}. ${step.name}: ${result} (${secs} s) ${notes}`);
}

async function keepDebug(run, n) {
  const { mkdirSync } = await import("node:fs");
  mkdirSync(run.debugDir, { recursive: true });
  const pages = run.browser.context.pages();
  const lines = [`step ${n}`, ...pages.map((p) => `tab ${p.url()}`)];
  for (const [i, p] of pages.entries()) {
    if (p.isClosed()) continue;
    await p.screenshot({ path: join(run.debugDir, `step${n}-tab${i}.png`) }).catch(() => undefined);
    lines.push(`--- tab ${i} text`, (await p.locator("body").innerText({ timeout: 5000 }).catch(() => "")).slice(0, 2000));
    for (const f of p.frames().slice(1)) lines.push(`--- frame ${f.url()}`, (await f.locator("body").innerText({ timeout: 5000 }).catch(() => "")).slice(0, 2000));
  }
  lines.push("--- console", ...run.console.slice(-80));
  writeFileSync(join(run.debugDir, `step${n}.txt`), lines.join("\n"));
}

const table = ["| # | Step | Result | Time | Notes |", "|---|---|---|---|---|", ...rows.map((r) => `| ${r.n} | ${r.name} | ${r.result} | ${r.secs} s | ${String(r.notes).replaceAll("|", "/")} |`)].join("\n");
console.log(`\n${table}`);
if (values.out) writeFileSync(values.out, `${table}\n`);

if (values.keep) {
  console.log("The stack stays up. Ctrl+C stops it.");
  await new Promise((r) => process.once("SIGINT", r));
}
await browser.close();
await stack.stop();
process.exit(rows.some((r) => r.result === "fail") ? 1 : 0);
