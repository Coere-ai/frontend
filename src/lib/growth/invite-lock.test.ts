import assert from "node:assert/strict";
import { test } from "node:test";

import { INVITE_LOCK_OFF, inviteLockAnswer, inviteOnlyCopy, readInviteLock, typedInvite } from "./invite-lock";

const REF = "abcd2345";

test("lock off: every sign up may make an account, invite or not", () => {
  for (const invite of [null, "live", "expired", "revoked", "used_up", "unknown", "missing"] as const) {
    assert.deepEqual(inviteLockAnswer({ locked: false, invite, referral: null }), { ok: true }, String(invite));
    assert.deepEqual(inviteLockAnswer({ locked: false, invite, referral: REF }), { ok: true }, String(invite));
  }
});

test("lock on with a live invite: allowed, with or without a referral beside it", () => {
  assert.deepEqual(inviteLockAnswer({ locked: true, invite: "live", referral: null }), { ok: true });
  assert.deepEqual(inviteLockAnswer({ locked: true, invite: "live", referral: REF }), { ok: true });
});

test("lock on with an expired, revoked or used up invite: refused", () => {
  for (const invite of ["expired", "revoked", "used_up", "unknown"] as const) {
    assert.deepEqual(inviteLockAnswer({ locked: true, invite, referral: null }), { ok: false, why: "invite_ended" }, invite);
    assert.deepEqual(inviteLockAnswer({ locked: true, invite, referral: REF }), { ok: false, why: "invite_ended" }, `${invite} with a referral`);
  }
});

test("lock on with a referral only: refused", () => {
  assert.deepEqual(inviteLockAnswer({ locked: true, invite: null, referral: REF }), { ok: false, why: "no_invite" });
});

test("lock on with no code at all: refused", () => {
  assert.deepEqual(inviteLockAnswer({ locked: true, invite: null }), { ok: false, why: "no_invite" });
});

test("lock on and the database cannot check the invite: refused, never waved through", () => {
  assert.deepEqual(inviteLockAnswer({ locked: true, invite: "missing", referral: null }), { ok: false, why: "unchecked" });
});

test("the stored setting: only a true on is on, and a missing or odd row is off", () => {
  assert.deepEqual(readInviteLock({ on: true, changedAt: "2026-12-04T10:00:00.000Z" }), { on: true, changedAt: "2026-12-04T10:00:00.000Z" });
  assert.deepEqual(readInviteLock({ on: "true" }), { on: false, changedAt: null });
  assert.deepEqual(readInviteLock({ on: false, changedAt: "never" }), { on: false, changedAt: null });
  for (const v of [null, undefined, 1, "on", []]) assert.deepEqual(readInviteLock(v), INVITE_LOCK_OFF);
});

test("the page's words say invite only, plainly", () => {
  assert.deepEqual(inviteOnlyCopy("no_invite"), { title: "Coere is invite only for now", lede: "Ask for an invite." });
  assert.match(inviteOnlyCopy("invite_ended").lede, /no longer works/);
});

test("a typed invite: the bare code, spaced or dashed, or the code inside a pasted link", () => {
  const code = "Abcdefghijklmnopqrstu9";
  assert.equal(typedInvite(code), code);
  assert.equal(typedInvite(" Abcdefg-hijklmn opqrstu9 "), code);
  assert.equal(typedInvite(`https://www.coere.ai/welcome/${code}`), code);
  assert.equal(typedInvite(`https://www.coere.ai/es/welcome/${code}?stay=1`), code);
  assert.equal(typedInvite(REF), null, "a referral code is not an invite");
  assert.equal(typedInvite("https://www.coere.ai/r/abcd2345"), null);
  assert.equal(typedInvite(""), null);
  assert.equal(typedInvite(42), null);
});
