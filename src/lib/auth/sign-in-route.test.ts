import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { signInRoute } from "./sign-in-route";

describe("which step a right password leads to", () => {
  it("is the password alone while email is not set up", () => {
    for (const legacy of [true, false]) {
      for (const trust of [true, false, "missing"] as const) {
        assert.equal(signInRoute({ deviceId: null, trust, legacy }), "password");
      }
    }
  });

  it("is the password alone before the email migration runs, also for an older account", () => {
    assert.equal(signInRoute({ deviceId: "d1", trust: "missing", legacy: false }), "password");
    assert.equal(signInRoute({ deviceId: "d1", trust: "missing", legacy: true }), "password");
  });

  it("is the password alone on a trusted device", () => {
    assert.equal(signInRoute({ deviceId: "d1", trust: true, legacy: false }), "password");
  });

  it("is a code on a device the account has not used lately", () => {
    assert.equal(signInRoute({ deviceId: "d1", trust: false, legacy: false }), "code");
  });

  it("is adding an email for an older account, trusted device or not", () => {
    assert.equal(signInRoute({ deviceId: "d1", trust: false, legacy: true }), "add_email");
    assert.equal(signInRoute({ deviceId: "d1", trust: true, legacy: true }), "add_email");
  });
});
