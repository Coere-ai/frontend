import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { referrerOnce } from "./view-referrer";

describe("referrerOnce", () => {
  it("credits the outside site to the document's first tracked view only", () => {
    const referrer = referrerOnce();
    assert.equal(referrer("https://www.google.com/"), "https://www.google.com/");
    // Pricing, then Connect, by client navigation: document.referrer still names Google.
    assert.equal(referrer("https://www.google.com/"), null);
    assert.equal(referrer("https://www.google.com/"), null);
  });

  it("sends no referrer for a visit that came from nowhere", () => {
    const referrer = referrerOnce();
    assert.equal(referrer(""), null);
    assert.equal(referrer("https://www.google.com/"), null);
  });
});
