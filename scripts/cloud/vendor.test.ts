import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

/**
 * The vendored apps/cloud (vendor/coere-cloud, npm run sync:cloud) is whole:
 * built from a commit with no uncommitted changes, its manifest the web
 * build VERSION names, that build's folder in public/, and the engine's
 * files beside the module. The launch guide prints the commit.
 */

const root = process.cwd();
const vendor = join(root, "vendor/coere-cloud");

test("the vendored apps/cloud names a clean coere-v2 commit and carries what it loads", () => {
  const version = JSON.parse(readFileSync(join(vendor, "VERSION"), "utf8")) as { commit: string; dirty: boolean; web: string };
  assert.match(version.commit, /^[0-9a-f]{40}$/);
  assert.equal(version.dirty, false, "built from a coere-v2 tree with uncommitted changes");
  const manifest = JSON.parse(readFileSync(join(vendor, "app-manifest.json"), "utf8")) as { hash: string };
  assert.equal(manifest.hash, version.web);
  assert.ok(existsSync(join(root, "public/app-assets", version.web)), "the web build's folder is in public/app-assets");
  assert.ok(existsSync(join(vendor, "cloud.mjs")));
  assert.ok(existsSync(join(vendor, "assets/models")) && existsSync(join(vendor, "assets/ort/ort-wasm-simd-threaded.wasm")));
});
