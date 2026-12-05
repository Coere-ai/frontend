import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { shellFrameAncestors } from "./frame-ancestors";

const ID1 = "a".repeat(32);
const ID2 = "b".repeat(32);
const prod = { ids: `${ID1},${ID2}`, production: true };
const at = (path: string) => {
  const url = new URL(`https://www.coere.ai${path}`);
  return shellFrameAncestors(url.pathname, url.searchParams, prod);
};

describe("who may frame a page", () => {
  it("names each listed extension on a shell page of /dashboard and /welcome", () => {
    const want = ["'self'", `chrome-extension://${ID1}`, `chrome-extension://${ID2}`];
    assert.deepEqual(at("/dashboard?shell=ext"), want);
    assert.deepEqual(at("/dashboard/library?shell=ext"), want);
    assert.deepEqual(at("/dashboard/popup?shell=popup"), want);
    assert.deepEqual(at("/welcome?shell=ext"), want);
  });

  it("leaves every other page to its own policy", () => {
    for (const path of ["/dashboard", "/dashboard/memory", "/welcome", "/dashboard?shell=other", "/dashboard?shell=ext&shell=popup", "/account?shell=ext", "/connect?shell=ext", "/dashboardx?shell=ext", "/admin?shell=ext"]) {
      assert.equal(at(path), null, path);
    }
  });

  it("lets no extension frame in production with the list unset, and any outside it", () => {
    const params = new URLSearchParams("shell=ext");
    assert.deepEqual(shellFrameAncestors("/dashboard", params, { ids: undefined, production: true }), ["'self'"]);
    assert.deepEqual(shellFrameAncestors("/dashboard", params, { ids: "", production: false }), ["'self'", "chrome-extension:"]);
  });

  it("drops a listed id that is not an extension id", () => {
    const params = new URLSearchParams("shell=ext");
    assert.deepEqual(shellFrameAncestors("/dashboard", params, { ids: `${ID1}, https://evil.fake`, production: true }), ["'self'", `chrome-extension://${ID1}`]);
  });
});
