import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { referrerOnce } from "./view-referrer";

const HERE = "https://www.coere.ai";

describe("referrerOnce", () => {
  it("credits the outside site to the document's first tracked view only", () => {
    const referrer = referrerOnce();
    assert.equal(referrer("https://www.google.com/", HERE), "https://www.google.com/");
    // Pricing, then Connect, by client navigation: document.referrer still names Google.
    assert.equal(referrer("https://www.google.com/", HERE), HERE);
    assert.equal(referrer("https://www.google.com/", HERE), HERE);
  });

  it("sends no referrer for a visit that came from nowhere, then the site's own origin", () => {
    const referrer = referrerOnce();
    assert.equal(referrer("", HERE), null);
    assert.equal(referrer("https://www.google.com/", HERE), HERE);
  });
});
