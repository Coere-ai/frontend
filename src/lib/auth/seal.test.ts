import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { mintDevice, readDevice } from "./device-id";
import { seal, unseal } from "./seal";

const SECRET = "s".repeat(40);
const LATER = Date.now() + 60_000;

describe("sealed cookies", () => {
  it("open with the same secret and label before they expire", () => {
    const sealed = seal(SECRET, "pending", { username: "maya", password: "a long password" }, LATER);
    assert.deepEqual(unseal(SECRET, "pending", sealed), { username: "maya", password: "a long password" });
  });

  it("do not show what they hold", () => {
    const sealed = seal(SECRET, "pending", { password: "a long password" }, LATER);
    assert.ok(!sealed.includes("password"));
    assert.ok(!Buffer.from(sealed.split(".")[2], "base64url").toString("utf8").includes("long"));
  });

  it("are refused once expired", () => {
    const sealed = seal(SECRET, "pending", { a: 1 }, Date.now() + 10);
    assert.equal(unseal(SECRET, "pending", sealed, Date.now() + 20), null);
  });

  it("are refused with another secret or another label", () => {
    const sealed = seal(SECRET, "pending", { a: 1 }, LATER);
    assert.equal(unseal("t".repeat(40), "pending", sealed), null);
    assert.equal(unseal(SECRET, "other", sealed), null);
  });

  it("are refused when any byte changes", () => {
    const sealed = seal(SECRET, "pending", { userId: "a" }, LATER);
    const [iv, tag, body] = sealed.split(".");
    const flipped = Buffer.from(body, "base64url");
    flipped[0] ^= 1;
    assert.equal(unseal(SECRET, "pending", `${iv}.${tag}.${flipped.toString("base64url")}`), null);
    assert.equal(unseal(SECRET, "pending", "junk"), null);
    assert.equal(unseal(SECRET, "pending", undefined), null);
    assert.equal(unseal(SECRET, "pending", "a".repeat(5000)), null);
  });
});

describe("device cookies", () => {
  it("read back the id this server signed", () => {
    const { id, cookie } = mintDevice(SECRET);
    assert.match(id, /^[A-Za-z0-9_-]{22}$/);
    assert.equal(readDevice(SECRET, cookie), id);
  });

  it("refuse a made up id or a signature from another secret", () => {
    const { id, cookie } = mintDevice(SECRET);
    const sig = cookie.split(".")[1];
    assert.equal(readDevice(SECRET, `${"A".repeat(22)}.${sig}`), null);
    assert.equal(readDevice("t".repeat(40), cookie), null);
    assert.equal(readDevice(SECRET, id), null);
    assert.equal(readDevice(SECRET, `${cookie}.x`), null);
    assert.equal(readDevice(SECRET, null), null);
  });

  it("give each new device its own id", () => {
    assert.notEqual(mintDevice(SECRET).id, mintDevice(SECRET).id);
  });
});
