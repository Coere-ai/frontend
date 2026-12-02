import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { currentPasswordRefusal, newPasswordProblem, passwordRefusal, SIGN_IN_AGAIN, UNAVAILABLE } from "./password-change";

describe("newPasswordProblem", () => {
  it("asks for 10 characters", () => {
    assert.equal(newPasswordProblem("123456789", "123456789"), "Use at least 10 characters.");
  });

  it("asks for the same password twice", () => {
    assert.equal(newPasswordProblem("1234567890", "1234567891"), "The two passwords are not the same.");
  });

  it("passes a long enough pair that matches", () => {
    assert.equal(newPasswordProblem("1234567890", "1234567890"), null);
  });
});

describe("passwordRefusal", () => {
  it("says to sign in again when Supabase wants a recent sign in", () => {
    for (const code of ["reauthentication_needed", "reauth_nonce_missing", "reauthentication_not_valid"]) {
      assert.equal(passwordRefusal(code), SIGN_IN_AGAIN);
    }
  });

  it("never offers an emailed code", () => {
    for (const code of ["reauthentication_needed", "otp_expired", undefined]) assert.doesNotMatch(passwordRefusal(code), /email|code/i);
  });

  it("names the password problems Supabase finds", () => {
    assert.equal(passwordRefusal("same_password"), "That is already your password.");
    assert.equal(passwordRefusal("weak_password"), "Choose a password that is harder to guess.");
  });

  it("falls back to try again for anything else", () => {
    assert.equal(passwordRefusal(undefined), UNAVAILABLE);
    assert.equal(passwordRefusal("unexpected_failure"), UNAVAILABLE);
  });
});

describe("currentPasswordRefusal", () => {
  it("lets a right current password through", () => {
    assert.equal(currentPasswordRefusal("ok"), null);
  });

  it("says the current password is wrong, too many tries, or try later", () => {
    assert.equal(currentPasswordRefusal("wrong"), "Your current password is wrong.");
    assert.match(currentPasswordRefusal("limited") ?? "", /^Too many tries/);
    assert.equal(currentPasswordRefusal("unavailable"), UNAVAILABLE);
  });
});

describe("after a password change", () => {
  it("revokes every device token, so one issued before the change is refused afterwards", async () => {
    const { signOutDevices } = await import("./password-change");
    // Two device tokens of the account, as device_auth reads them: refused once revoked_at is set.
    const devices = [{ token: "t1", revokedAt: null as string | null }, { token: "t2", revokedAt: null as string | null }];
    const deviceAuth = (token: string) => devices.some((d) => d.token === token && d.revokedAt === null);
    assert.equal(deviceAuth("t1"), true);
    let logged = 0;
    const notice = await signOutDevices("u1", {
      async revokeAll(userId) {
        assert.equal(userId, "u1");
        const live = devices.filter((d) => d.revokedAt === null);
        for (const d of live) d.revokedAt = "now";
        return live.length;
      },
      async logRevoked() {
        logged += 1;
      },
    });
    assert.equal(deviceAuth("t1"), false);
    assert.equal(deviceAuth("t2"), false);
    assert.equal(logged, 1);
    assert.match(notice, /signed out/i);
  });

  it("says so when the devices could not be revoked", async () => {
    const { signOutDevices } = await import("./password-change");
    const notice = await signOutDevices("u1", { revokeAll: () => Promise.reject(new Error("down")), logRevoked: async () => {} });
    assert.match(notice, /Sign out every browser/);
  });

  it("is what /account's password change does once the new password is set", async () => {
    const { readFileSync } = await import("node:fs");
    const { join } = await import("node:path");
    const action = readFileSync(join(process.cwd(), "src/app/[lang]/(site)/account/sign-in-actions.ts"), "utf8");
    const set = action.indexOf("auth.updateUser({ password })");
    assert.ok(set > 0);
    assert.ok(action.indexOf("signOutDevices(", set) > set);
  });
});
