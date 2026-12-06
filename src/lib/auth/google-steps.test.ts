import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";

import { finishGoogle, googleRefusalCopy, usernameCandidates, type GoogleDeps, type GoogleUser, type NewAccount } from "./google-steps";

// Invented people and codes. A stand in world: who exists, what the browser carries, what was done.
const PICTURE = "https://lh3.googleusercontent.com/a/maya=s96-c";
const INSTALL = "0190c3a2-1b2c-7d3e-9b1a-4f0c2d8e6a15";

let world: {
  usernames: Map<string, string>;
  install: boolean;
  invite: string | null;
  approved: Set<string>;
  inviteOnly: boolean;
  makeRefusal: "device" | null;
  removed: string[];
  ended: number;
  made: NewAccount[];
  signedIn: Array<{ id: string; avatar: string | null; made: boolean }>;
};

beforeEach(() => {
  world = { usernames: new Map(), install: false, invite: null, approved: new Set(), inviteOnly: false, makeRefusal: null, removed: [], ended: 0, made: [], signedIn: [] };
});

const deps: GoogleDeps = {
  username: async (id) => world.usernames.get(id) ?? null,
  emailHeldByOther: async (email, id) => [...world.usernames.entries()].some(([other, name]) => other !== id && `${name}@example.com` === email),
  installOk: async (installId) => world.install && installId === INSTALL,
  liveInvite: async () => world.invite,
  approved: async (email) => (world.approved.has(email) ? { invite: null } : null),
  inviteOnly: async () => world.inviteOnly,
  removeUser: async (id) => void world.removed.push(id),
  endSession: async () => void world.ended++,
  makeAccount: async (a) => {
    if (world.makeRefusal) return { ok: false, reason: world.makeRefusal };
    world.made.push(a);
    world.usernames.set(a.userId, "maya_collins");
    return { ok: true };
  },
  signedIn: async (id, avatar, made) => void world.signedIn.push({ id, avatar, made }),
};

function google(o: { id?: string; verified?: boolean; email?: string; withPassword?: boolean } = {}): GoogleUser {
  const identities = [{ provider: "google", identity_data: { email_verified: o.verified ?? true } }];
  if (o.withPassword) identities.unshift({ provider: "email", identity_data: { email_verified: true } });
  return { id: o.id ?? "u-new", email: o.email ?? "maya.collins@example.com", identities, meta: { full_name: "Maya Collins", avatar_url: PICTURE } };
}

const intent = { next: "/dashboard", installId: null as string | null };

describe("Continue with Google and the sign up rule", () => {
  it("makes no account without an installed Coere, an invite or an approval, and offers Request access filled in", async () => {
    const out = await finishGoogle(deps, google(), intent);
    assert.deepEqual(out, { kind: "request_access", name: "Maya Collins", email: "maya.collins@example.com" });
    assert.deepEqual(world.removed, ["u-new"]);
    assert.equal(world.ended, 1);
    assert.equal(world.made.length, 0);
    assert.equal(world.signedIn.length, 0);
  });

  it("makes the account with an installed Coere", async () => {
    world.install = true;
    const out = await finishGoogle(deps, google(), { ...intent, installId: INSTALL });
    assert.deepEqual(out, { kind: "signed_in", next: "/dashboard" });
    assert.equal(world.made[0].pass, "install");
    assert.equal(world.made[0].installId, INSTALL);
    assert.equal(world.made[0].avatarUrl, PICTURE);
    assert.deepEqual(world.signedIn, [{ id: "u-new", avatar: PICTURE, made: true }]);
    assert.deepEqual(world.removed, []);
  });

  it("does not take an install id the server does not know", async () => {
    world.install = false;
    const out = await finishGoogle(deps, google(), { ...intent, installId: INSTALL });
    assert.equal(out.kind, "request_access");
    assert.deepEqual(world.removed, ["u-new"]);
  });

  it("makes the account with a live invite", async () => {
    world.invite = "INV-7Q2M";
    const out = await finishGoogle(deps, google(), intent);
    assert.equal(out.kind, "signed_in");
    assert.equal(world.made[0].pass, "invite");
    assert.equal(world.made[0].invite, "INV-7Q2M");
  });

  it("makes the account with an approved access request for the email", async () => {
    world.approved.add("maya.collins@example.com");
    const out = await finishGoogle(deps, google(), intent);
    assert.equal(out.kind, "signed_in");
    assert.equal(world.made[0].pass, "approved");
  });

  it("signs in to the existing account Supabase linked by the verified email, and makes nothing", async () => {
    world.usernames.set("u-old", "maya_collins");
    const out = await finishGoogle(deps, google({ id: "u-old", withPassword: true }), intent);
    assert.deepEqual(out, { kind: "signed_in", next: "/dashboard" });
    assert.deepEqual(world.signedIn, [{ id: "u-old", avatar: PICTURE, made: false }]);
    assert.equal(world.made.length, 0);
    assert.deepEqual(world.removed, []);
  });

  it("signs a returning Google account in", async () => {
    world.usernames.set("u-g", "maya_collins");
    const out = await finishGoogle(deps, google({ id: "u-g" }), intent);
    assert.equal(out.kind, "signed_in");
    assert.deepEqual(world.removed, []);
  });

  it("refuses an email Google did not verify, deleting a new user but never an existing account", async () => {
    assert.deepEqual(await finishGoogle(deps, google({ verified: false }), intent), { kind: "refused", reason: "unverified" });
    assert.deepEqual(world.removed, ["u-new"]);
    world.usernames.set("u-old", "maya_collins");
    assert.deepEqual(await finishGoogle(deps, google({ id: "u-old", verified: false, withPassword: true }), intent), { kind: "refused", reason: "unverified" });
    assert.deepEqual(world.removed, ["u-new"]);
    assert.equal(world.signedIn.length, 0);
  });

  it("makes no second account for an email an unlinked account holds", async () => {
    world.install = true;
    world.usernames.set("u-old", "maya.collins");
    const out = await finishGoogle(deps, google(), { ...intent, installId: INSTALL });
    assert.deepEqual(out, { kind: "refused", reason: "has_account" });
    assert.deepEqual(world.removed, ["u-new"]);
  });

  it("keeps invite only: an approval alone is not enough", async () => {
    world.inviteOnly = true;
    world.approved.add("maya.collins@example.com");
    assert.deepEqual(await finishGoogle(deps, google(), intent), { kind: "refused", reason: "invite_only" });
    assert.deepEqual(world.removed, ["u-new"]);
  });

  it("deletes the new user when the device or network limit refuses it", async () => {
    world.install = true;
    world.makeRefusal = "device";
    assert.deepEqual(await finishGoogle(deps, google(), { ...intent, installId: INSTALL }), { kind: "refused", reason: "device" });
    assert.deepEqual(world.removed, ["u-new"]);
    assert.equal(world.signedIn.length, 0);
  });

  it("has a line for each refusal and usernames that fit the rule", () => {
    for (const r of ["unverified", "has_account", "invite_only", "device", "address_day", "no_device", "failed"]) assert.ok(googleRefusalCopy(r));
    assert.equal(googleRefusalCopy("other"), null);
    for (const u of usernameCandidates("Maya Collins", "maya.collins+x@example.com")) assert.match(u, /^[a-z0-9_]{3,24}$/);
    assert.equal(usernameCandidates("Zoë", "zo@example.com")[0], "zo_user");
  });
});
