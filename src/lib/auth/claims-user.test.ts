import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { claimsUser } from "./claims-user";

const ID = "6f1c3a52-9d4e-4b6a-8a43-2f0c9e7b1d55";

describe("claimsUser", () => {
  it("reads the account from claims whose signature getClaims checked", () => {
    assert.deepEqual(claimsUser({ claims: { sub: ID, email: "maya@users.coere.ai", role: "authenticated" } }, null), { id: ID, email: "maya@users.coere.ai" });
  });

  it("is signed out when getClaims failed or found no session", () => {
    assert.equal(claimsUser({ claims: { sub: ID, email: "maya@users.coere.ai", role: "authenticated" } }, new Error("Invalid JWT signature")), null);
    assert.equal(claimsUser(null, null), null);
  });

  it("is signed out for a token with no account in it", () => {
    assert.equal(claimsUser({ claims: { sub: "", email: "maya@users.coere.ai", role: "authenticated" } }, null), null);
    assert.equal(claimsUser({ claims: { sub: ID, role: "authenticated" } }, null), null);
    assert.equal(claimsUser({ claims: { sub: ID, email: "maya@users.coere.ai", role: "anon" } }, null), null);
  });
});
