import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { cleanCode, codeHash, codeMatches, makeCode } from "./code";

const SECRET = "s".repeat(40);
const ID = "10000000-0000-4000-8000-000000000001";

describe("email codes", () => {
  it("are six digits with leading zeros kept", () => {
    for (let i = 0; i < 200; i += 1) assert.match(makeCode(), /^\d{6}$/);
  });

  it("are spread over the whole range", () => {
    const seen = new Set(Array.from({ length: 500 }, () => makeCode()));
    assert.ok(seen.size > 490, "500 codes should almost never repeat");
  });

  it("read a pasted code with spaces or a dash", () => {
    assert.equal(cleanCode(" 123 456 "), "123456");
    assert.equal(cleanCode("123-456"), "123456");
    assert.equal(cleanCode("12345"), null);
    assert.equal(cleanCode("1234567"), null);
    assert.equal(cleanCode("12a456"), null);
    assert.equal(cleanCode(123456), null);
  });

  it("are stored as a keyed hash, never as the code", () => {
    const hash = codeHash(SECRET, ID, "123456");
    assert.match(hash, /^[0-9a-f]{64}$/);
    assert.ok(!hash.includes("123456"));
  });

  it("hash apart for another id or another secret", () => {
    const a = codeHash(SECRET, ID, "123456");
    assert.notEqual(a, codeHash(SECRET, "10000000-0000-4000-8000-000000000002", "123456"));
    assert.notEqual(a, codeHash("t".repeat(40), ID, "123456"));
  });

  it("match only the right code", () => {
    const stored = codeHash(SECRET, ID, "042117");
    assert.equal(codeMatches(SECRET, ID, stored, "042117"), true);
    assert.equal(codeMatches(SECRET, ID, stored, "042 117"), true);
    assert.equal(codeMatches(SECRET, ID, stored, "042118"), false);
    assert.equal(codeMatches(SECRET, ID, stored, ""), false);
    assert.equal(codeMatches(SECRET, ID, stored, null), false);
    assert.equal(codeMatches(SECRET, "10000000-0000-4000-8000-000000000002", stored, "042117"), false);
  });

  it("never match a stored value that is not a hash", () => {
    assert.equal(codeMatches(SECRET, ID, "", "123456"), false);
    assert.equal(codeMatches(SECRET, ID, "0".repeat(64), "123456"), false);
  });
});
