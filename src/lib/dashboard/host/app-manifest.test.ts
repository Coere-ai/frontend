import assert from "node:assert/strict";
import { test } from "node:test";

import { entryScript, manifestLoader, readAppManifest } from "./app-manifest";

const HASH = "0123456789abcdef";
const good = { hash: HASH, base: `/app-assets/${HASH}/`, entries: { dashboard: "assets/dashboard-a.js", welcome: "assets/welcome-b.js", popup: "assets/popup-c.js" } };

test("only a manifest whose entries sit in the build's own folder is read", () => {
  const m = readAppManifest(good);
  assert.ok(m);
  assert.equal(entryScript(m, "welcome"), `/app-assets/${HASH}/assets/welcome-b.js`);
  assert.equal(readAppManifest({ ...good, base: "https://evil.example/" }), null);
  assert.equal(readAppManifest({ ...good, entries: { ...good.entries, popup: "../x.js" } }), null);
  assert.equal(readAppManifest({ ...good, entries: { dashboard: "assets/a.js" } }), null);
  assert.equal(readAppManifest(null), null);
});

test("the manifest is read from apps/cloud at most every 30 seconds, and a failed read keeps the last good one", async () => {
  let now = 0;
  let calls = 0;
  let answer: () => Response = () => Response.json(good);
  const loader = manifestLoader({
    origin: () => "https://cloud.fake",
    fetch: async (input) => {
      calls += 1;
      assert.equal(String(input), "https://cloud.fake/app-assets/manifest.json");
      return answer();
    },
    now: () => now,
  });
  assert.equal((await loader.get())?.hash, HASH);
  assert.equal((await loader.get())?.hash, HASH);
  assert.equal(calls, 1);
  now = 31_000;
  answer = () => new Response("down", { status: 503 });
  assert.equal((await loader.get())?.hash, HASH);
  assert.equal(calls, 2);
  assert.equal(await manifestLoader({ origin: () => null, fetch: async () => Response.json(good), now: () => 0 }).get(), null);
});
