import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { cleanAvatarUrl, googleAvatar, initialsOf } from "./avatar";

describe("cleanAvatarUrl", () => {
  it("keeps a Google picture address", () => {
    assert.equal(cleanAvatarUrl("https://lh3.googleusercontent.com/a/ACg8oc=s96-c"), "https://lh3.googleusercontent.com/a/ACg8oc=s96-c");
  });
  it("refuses other hosts, plain http and odd values", () => {
    for (const raw of ["http://lh3.googleusercontent.com/a/x", "https://evil.example/a.png", "https://lh3.googleusercontent.com.evil.example/a", "javascript:alert(1)", "", null, 42, `https://lh3.googleusercontent.com/${"a".repeat(1000)}`]) {
      assert.equal(cleanAvatarUrl(raw), null, String(raw).slice(0, 40));
    }
  });
  it("reads avatar_url, else picture", () => {
    assert.equal(googleAvatar({ picture: "https://lh3.googleusercontent.com/a/p" }), "https://lh3.googleusercontent.com/a/p");
    assert.equal(googleAvatar({ avatar_url: "https://x.example/a", picture: "https://lh3.googleusercontent.com/a/p" }), "https://lh3.googleusercontent.com/a/p");
    assert.equal(googleAvatar(null), null);
  });
});

describe("initialsOf", () => {
  it("takes two letters", () => {
    assert.equal(initialsOf("Maya Collins"), "MC");
    assert.equal(initialsOf("maya_collins"), "MC");
    assert.equal(initialsOf("maya"), "MA");
    assert.equal(initialsOf(""), "?");
    assert.equal(initialsOf(null), "?");
  });
});
