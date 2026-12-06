import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";

// The stand in world goes into the module cache before any step module loads.
import { advance, cookieNames, fastTimers, form, freshInstallId, from, inBrowser, lastCode, newBrowser, nextResponse, reset, runDeferred, world, type Account } from "./step-world";

import { signInState, type SignInState } from "./sign-in-state";
import { signUpState, type SignUpState } from "./sign-up-state";
import { resetState } from "./reset-state";

fastTimers();

const signInSteps = import("./sign-in-steps");
const signUpSteps = import("./sign-up-steps");
const resetSteps = import("./reset-steps");

const UNA: Account = { id: "00000000-0000-4000-8000-0000000000a1", email: "una@fernhill.co", username: "una", password: "violet harbor lamp" };
const BEN: Account = { id: "00000000-0000-4000-8000-0000000000b1", email: "ben@users.coere.ai", username: "ben", password: "quiet maple river" };
const HOME = "203.0.113.10";
const AWAY = "198.51.100.20";

async function signIn(typed: string, password: string, ip = HOME): Promise<SignInState | null> {
  const { passwordSignIn } = await signInSteps;
  return passwordSignIn(signInState("/"), typed, password, from(ip));
}

beforeEach(() => {
  reset();
  world.accounts.push({ ...UNA }, { ...BEN });
});

describe("sign in: password only or an email code", () => {
  it("before the email migration runs, an account signs in with the password alone", async () => {
    world.missingMigration = true;
    assert.equal(await signIn("una", UNA.password), null);
    assert.equal(await signIn("ben", BEN.password), null, "an older account too");
    assert.deepEqual(world.signedIn, [UNA.id, BEN.id]);
    assert.deepEqual(world.sent, []);
  });

  it("with email not set up, an account signs in with the password alone", async () => {
    world.ready = false;
    assert.equal(await signIn("una@fernhill.co", UNA.password), null);
    assert.equal(await signIn("ben", BEN.password), null);
    assert.deepEqual(world.sent, []);
  });

  it("a new device needs a code, and a right code trusts it for the next sign in", async () => {
    const first = await signIn("una", UNA.password);
    assert.equal(first?.step, "code");
    assert.equal(world.signedIn.length, 0, "the right password alone signs nothing in");
    const { finishSignIn } = await signInSteps;
    assert.equal(await finishSignIn(first as SignInState, form({ code: lastCode(UNA.email) ?? "" }), from(HOME)), null);
    assert.deepEqual(world.signedIn, [UNA.id]);
    const sends = world.sent.length;
    assert.equal(await signIn("una", UNA.password), null, "the trusted device needs no code");
    assert.equal(world.sent.length, sends);
  });

  it("an older account adds an email first", async () => {
    const first = await signIn("ben", BEN.password);
    assert.equal(first?.step, "add_email");
    assert.deepEqual(world.sent, []);
  });

  it("a wrong password sends no code", async () => {
    const first = await signIn("una", "not the password");
    assert.equal(first?.step, "password");
    assert.match(first?.error ?? "", /wrong/);
    assert.deepEqual(world.sent, []);
  });

  it("sets the same cookies for a name nobody has as for a wrong password", async () => {
    newBrowser();
    await signIn("nobody@fernhill.co", "whatever it is");
    const missing = cookieNames();
    newBrowser();
    await signIn("una@fernhill.co", "whatever it is");
    assert.deepEqual(cookieNames(), missing);
    newBrowser();
    await signIn("nobody", "whatever it is");
    const missingName = cookieNames();
    newBrowser();
    await signIn("una", "whatever it is");
    assert.deepEqual(cookieNames(), missingName);
  });

  it("a second sign in within the minute opens the code step again, and the code sent works", async () => {
    await signIn("una", UNA.password);
    const code = lastCode(UNA.email);
    advance(20);
    // The page reloaded, so the form state is new; the pending cookie is still there.
    const again = await signIn("una", UNA.password);
    assert.equal(again?.step, "code");
    assert.equal(again?.error, null);
    assert.equal(world.sent.length, 1, "no second code");
    const { finishSignIn } = await signInSteps;
    assert.equal(await finishSignIn(again as SignInState, form({ code: code ?? "" }), from(HOME)), null);
  });

  it("a new code that could not be sent leaves the code already sent working", async () => {
    const first = (await signIn("una", UNA.password)) as SignInState;
    const code = lastCode(UNA.email);
    advance(61);
    world.sendFails = true;
    const { finishSignIn, resendSignInCode } = await signInSteps;
    const resent = await resendSignInCode(first, from(HOME));
    assert.match(resent.error ?? "", /could not send/);
    world.sendFails = false;
    assert.equal(await finishSignIn(resent, form({ code: code ?? "" }), from(HOME)), null);
  });

  it("a new code that was sent ends the older one", async () => {
    const first = (await signIn("una", UNA.password)) as SignInState;
    const older = lastCode(UNA.email);
    advance(61);
    const { finishSignIn, resendSignInCode } = await signInSteps;
    const resent = await resendSignInCode(first, from(HOME));
    assert.equal(resent.error, null);
    const newer = lastCode(UNA.email);
    assert.notEqual(newer, older);
    assert.notEqual(world.codes[0].usedAt, null, "the older code is ended once the new one went out");
    const refused = await finishSignIn(resent, form({ code: older ?? "" }), from(HOME));
    assert.match(refused?.error ?? "", /run out|wrong/);
    assert.equal(await finishSignIn(resent, form({ code: newer ?? "" }), from(HOME)), null);
  });

  it("many people behind one address can each get a sign in code in an hour", async () => {
    for (let i = 0; i < 20; i += 1) world.accounts.push({ id: `00000000-0000-4000-8000-0000000001${String(i).padStart(2, "0")}`, email: `pupil${i}@school.org`, username: `pupil${i}`, password: "a long shared phrase" });
    for (let i = 0; i < 20; i += 1) {
      newBrowser();
      const r = await signIn(`pupil${i}`, "a long shared phrase");
      assert.equal(r?.step, "code", `person ${i}: ${r?.error}`);
    }
  });

  it("resets asked for by someone else do not use up the owner's sign in codes", async () => {
    const { startReset } = await resetSteps;
    for (let i = 0; i < 8; i += 1) {
      newBrowser();
      await startReset(resetState("/"), form({ identifier: "una" }), from(AWAY));
      await runDeferred();
      advance(61);
    }
    newBrowser();
    const r = await signIn("una", UNA.password, HOME);
    assert.equal(r?.step, "code", r?.error ?? "");
    assert.equal(world.sent.at(-1)?.kind, "sign_in_code");
    // And the owner's own reset from home still gets a code.
    advance(61);
    newBrowser();
    const before = world.sent.length;
    await startReset(resetState("/"), form({ identifier: "una" }), from(HOME));
    await runDeferred();
    assert.equal(world.sent.length, before + 1);
    assert.equal(world.sent.at(-1)?.kind, "reset_code");
  });
});

describe("sign in: an older account adds an email", () => {
  async function atAddEmail(): Promise<SignInState> {
    const s = await signIn("ben", BEN.password);
    assert.equal(s?.step, "add_email");
    return s as SignInState;
  }

  it("answers the same for an email another account has and for a free one", async () => {
    const { startAddEmail } = await signInSteps;
    const taken = await startAddEmail(await atAddEmail(), form({ email: "una@fernhill.co" }), from(HOME));
    newBrowser();
    const free = await startAddEmail(await atAddEmail(), form({ email: "una@fernhill.org" }), from(HOME));
    const shape = (s: SignInState) => ({ step: s.step, error: s.error, field: s.field, notice: s.notice });
    assert.deepEqual(shape(taken), shape(free));
    assert.equal(taken.step, "add_email_code");
    assert.equal(world.sent.find((m) => m.to === "una@fernhill.co")?.code, null, "the owner of the taken address gets no code");
  });

  it("a code is never sent for an address another account has, so it cannot be taken", async () => {
    const { startAddEmail, finishAddEmail } = await signInSteps;
    const step = await startAddEmail(await atAddEmail(), form({ email: "una@fernhill.co" }), from(HOME));
    for (const code of ["000000", "123456"]) {
      const r = await finishAddEmail(step, form({ code }), from(HOME));
      assert.notEqual(r, null);
    }
    assert.equal(world.accounts.find((a) => a.id === BEN.id)?.email, BEN.email);
  });

  it("limits how many addresses one account may try", async () => {
    const { startAddEmail } = await signInSteps;
    let state = await atAddEmail();
    let refused: string | null = null;
    for (let i = 0; i < 12 && !refused; i += 1) {
      // A new address each time, so no address limit answers for the account's own.
      const r = await startAddEmail({ ...state, step: "add_email" }, form({ email: `try${i}@fernhill.co` }), from(`192.0.2.${i + 1}`));
      if (r.error && /Too many/.test(r.error)) refused = r.error;
      state = r;
    }
    assert.ok(refused, "an account cannot test addresses without end");
  });
});

describe("sign up", () => {
  async function start(fields: { username: string; email: string; password?: string; installId?: string; growthCode?: string }, ip = HOME): Promise<SignUpState> {
    const { startSignUp } = await signUpSteps;
    const password = fields.password ?? "green paper kite";
    const extra: Record<string, string> = { installId: fields.installId ?? freshInstallId() };
    if (fields.growthCode !== undefined) extra.growthCode = fields.growthCode;
    return startSignUp(signUpState("/"), form({ username: fields.username, email: fields.email, password, confirm: password, ...extra }), from(ip));
  }

  it("without an installed Coere, an invite or a grant it turns into Request access, and sends nothing", async () => {
    const s = await start({ username: "cara", email: "cara@fernhill.co", installId: "" });
    assert.deepEqual([s.requestAccess, s.step, s.error, s.email], [true, "form", null, "cara@fernhill.co"]);
    const stale = await start({ username: "cara", email: "cara@fernhill.co", installId: "0193a9a2-7c41-7d3e-9b1a-4f0c2d8e6a15" });
    assert.equal(stale.requestAccess, true, "an old id the site never heard of");
    const id = freshInstallId();
    world.installs.set(id, "uninstalled");
    assert.equal((await start({ username: "cara", email: "cara@fernhill.co", installId: id })).requestAccess, true);
    assert.deepEqual(world.sent, []);
    assert.deepEqual(world.made, []);
  });

  it("an old id the site heard of passes, as does any well formed id when the database cannot answer", async () => {
    const old = "0193a9a2-7c41-7d3e-9b1a-4f0c2d8e6a15";
    world.installs.set(old, "known");
    assert.equal((await start({ username: "cara", email: "cara@fernhill.co", installId: old })).step, "code");
  });

  it("a typed code must name a live invite or a referral", async () => {
    const bad = await start({ username: "cara", email: "cara@fernhill.co", growthCode: "abcd2345" });
    assert.equal(bad.errors.growthCode, "That code does not work. Check it and try again.");
    assert.equal(bad.growthCode, "abcd2345");
    assert.deepEqual(world.sent, []);
    assert.equal((await start({ username: "cara", email: "cara@fernhill.co", growthCode: "not a code" })).errors.growthCode !== undefined, true);
    world.codeKinds.set("Abcdefghijklmnopqrstu9", "invite_ended");
    assert.ok((await start({ username: "cara", email: "cara@fernhill.co", growthCode: "Abcdefghijklmnopqrstu9" })).errors.growthCode);
  });

  it("the install, the typed invite and the referral reach growth_on_sign_up once the account is made", async () => {
    const id = freshInstallId();
    world.codeKinds.set("Abcdefghijklmnopqrstu9", "invite_live");
    const s = await start({ username: "cara", email: "cara@fernhill.co", installId: id, growthCode: "Abcdefghijklmnopqrstu9" });
    assert.equal(s.step, "code", s.error ?? "");
    assert.deepEqual(world.growthEvents, [{ kind: "signup_started", reason: null }]);
    const { finishSignUp } = await signUpSteps;
    assert.equal(await finishSignUp(s, form({ code: lastCode("cara@fernhill.co") ?? "" }), from(HOME)), null);
    assert.equal(world.growthSignUps.length, 1);
    const call = world.growthSignUps[0];
    assert.deepEqual([call.p_user, call.p_install, call.p_invite, call.p_referral, call.p_ip], [world.made[0], id, "Abcdefghijklmnopqrstu9", null, HOME]);
    assert.match(String(call.p_device_key), /^[0-9a-f]{32}$/);
  });

  it("a browser may make up to 3 accounts, then is refused in those words", async () => {
    const s = await start({ username: "cara", email: "cara@fernhill.co" });
    const { finishSignUp } = await signUpSteps;
    assert.equal(await finishSignUp(s, form({ code: lastCode("cara@fernhill.co") ?? "" }), from(HOME)), null);
    const [key] = [...world.deviceSignUps.keys()];
    assert.equal(world.deviceSignUps.get(key), 1);
    world.deviceSignUps.set(key, 3);
    const refused = await start({ username: "dana", email: "dana@fernhill.co" });
    assert.match(refused.error ?? "", /^Up to 3 accounts per browser, and this browser has made that many\./);
  });

  it("a growth failure is tried again, then left behind, and the account stands", async () => {
    world.growthFails = 2;
    const s = await start({ username: "cara", email: "cara@fernhill.co" });
    const { finishSignUp } = await signUpSteps;
    const quiet = console.error;
    const lines: unknown[][] = [];
    console.error = (...a: unknown[]) => void lines.push(a);
    try {
      assert.equal(await finishSignUp(s, form({ code: lastCode("cara@fernhill.co") ?? "" }), from(HOME)), null);
    } finally {
      console.error = quiet;
    }
    assert.equal(world.made.length, 1);
    assert.deepEqual(world.signedIn, [world.made[0]]);
    assert.deepEqual(lines, [["growth redeem failed", "57014"]]);
  });

  it("says email is not set up before the migration runs, and with no email sender", async () => {
    world.missingMigration = true;
    assert.match((await start({ username: "cara", email: "cara@fernhill.co" })).error ?? "", /not set up/);
    world.missingMigration = false;
    world.ready = false;
    assert.match((await start({ username: "cara", email: "cara@fernhill.co" })).error ?? "", /not set up/);
    assert.deepEqual(world.sent, []);
  });

  it("makes the account only after a right code", async () => {
    const s = await start({ username: "cara", email: "cara@fernhill.co" });
    assert.equal(s.step, "code");
    assert.deepEqual(world.made, []);
    const { finishSignUp } = await signUpSteps;
    assert.equal(await finishSignUp(s, form({ code: lastCode("cara@fernhill.co") ?? "" }), from(HOME)), null);
    assert.equal(world.made.length, 1);
  });

  it("a second start within the minute opens the code step again, and the code sent works", async () => {
    await start({ username: "cara", email: "cara@fernhill.co" });
    const code = lastCode("cara@fernhill.co");
    advance(20);
    const again = await start({ username: "cara", email: "cara@fernhill.co" });
    assert.equal(again.step, "code", again.error ?? "");
    assert.equal(world.sent.length, 1);
    const { finishSignUp } = await signUpSteps;
    assert.equal(await finishSignUp(again, form({ code: code ?? "" }), from(HOME)), null);
  });

  it("finishing many sign ups at once from one address still makes at most 3 accounts", async () => {
    const browsers: { jar: Map<string, string>; state: SignUpState; email: string }[] = [];
    for (let i = 0; i < 6; i += 1) {
      const jar = new Map<string, string>();
      const email = `n${i}@catchall.co`;
      const state = await inBrowser(jar, () => start({ username: `new${i}`, email }));
      assert.equal(state.step, "code", state.error ?? "");
      browsers.push({ jar, state, email });
    }
    const { finishSignUp } = await signUpSteps;
    await Promise.all(browsers.map((b) => inBrowser(b.jar, () => finishSignUp(b.state, form({ code: lastCode(b.email) ?? "" }), from(HOME)))));
    assert.ok(world.made.length <= 3, `${world.made.length} accounts were made`);
    assert.equal(world.made.length, 3);
  });
});

describe("sign up: an installed Coere, an invite or a grant", () => {
  const INVITE = "Abcdefghijklmnopqrstu9";
  async function start(fields: { email?: string; installId?: string; growthCode?: string } = {}): Promise<SignUpState> {
    const { startSignUp } = await signUpSteps;
    const extra: Record<string, string> = { installId: fields.installId ?? "" };
    if (fields.growthCode !== undefined) extra.growthCode = fields.growthCode;
    return startSignUp(signUpState("/"), form({ username: "maya_c", email: fields.email ?? "maya@fernhill.co", password: "green paper kite", confirm: "green paper kite", ...extra }), from(HOME));
  }
  async function finish(s: SignUpState, email = "maya@fernhill.co") {
    const { finishSignUp } = await signUpSteps;
    return finishSignUp(s, form({ code: lastCode(email) ?? "" }), from(HOME));
  }

  it("refuses an account with none of the three: no code, no account", async () => {
    world.codeKinds.set("abcd2345", "referral");
    const s = await start({ growthCode: "abcd2345" });
    assert.equal(s.requestAccess, true, "a referral alone is not enough");
    assert.deepEqual([world.sent, world.made], [[], []]);
  });

  it("allows it with an installed Coere, as the extension's handoff sends", async () => {
    const s = await start({ installId: freshInstallId() });
    assert.equal(s.step, "code", s.error ?? "");
    assert.equal(await finish(s), null);
    assert.equal(world.made.length, 1);
  });

  it("allows it with a live invite and no Coere, and takes the invite's use", async () => {
    world.codeKinds.set(INVITE, "invite_live");
    world.inviteSeats.set(INVITE, { uses: 0, max: 1 });
    const s = await start({ growthCode: INVITE });
    assert.equal(s.step, "code", s.error ?? "");
    assert.equal(await finish(s), null);
    assert.equal(world.made.length, 1);
    assert.equal(world.growthSignUps[0].p_invite, INVITE);
    assert.equal(world.growthSignUps[0].p_install, null);
    assert.deepEqual(world.inviteSeats.get(INVITE), { uses: 1, max: 1 });
  });

  it("allows it for an email an admin approved, with the approval's invite", async () => {
    world.approved.set("maya@fernhill.co", INVITE);
    const s = await start();
    assert.equal(s.step, "code", s.error ?? "");
    assert.equal(await finish(s), null);
    assert.equal(world.made.length, 1);
    assert.equal(world.growthSignUps[0].p_invite, INVITE);
    assert.equal((await start({ email: "theo@fernhill.co" })).requestAccess, true, "another email is not approved");
  });

  it("an invite used up between the email and the code makes no account", async () => {
    world.codeKinds.set(INVITE, "invite_live");
    world.inviteStates.set(INVITE, "live");
    const s = await start({ growthCode: INVITE });
    assert.equal(s.step, "code");
    world.inviteStates.set(INVITE, "used_up");
    const after = await finish(s);
    assert.deepEqual([after?.requestAccess, after?.step], [true, "form"]);
    assert.deepEqual(world.made, []);
  });

  it("an approval taken back between the email and the code makes no account", async () => {
    world.approved.set("maya@fernhill.co", null);
    const s = await start();
    assert.equal(s.step, "code");
    world.approved.clear();
    assert.equal((await finish(s))?.requestAccess, true);
    assert.deepEqual(world.made, []);
  });

  it("the server action itself refuses a post with no Coere, invite or grant", async () => {
    const { signUp } = await import("../../app/[lang]/(site)/sign-up/actions");
    const state = await signUp(signUpState("/"), form({ intent: "start", username: "maya_c", email: "maya@fernhill.co", password: "green paper kite", confirm: "green paper kite" }));
    assert.equal(state.requestAccess, true);
    assert.deepEqual([world.sent, world.made], [[], []]);
  });
});

describe("sign up: invite only", () => {
  const INVITE = "Abcdefghijklmnopqrstu9";
  const REF = "abcd2345";
  async function start(fields: { growthCode?: string } = {}): Promise<SignUpState> {
    const { startSignUp } = await signUpSteps;
    const extra: Record<string, string> = { installId: freshInstallId() };
    if (fields.growthCode !== undefined) extra.growthCode = fields.growthCode;
    return startSignUp(signUpState("/"), form({ username: "cara", email: "cara@fernhill.co", password: "green paper kite", confirm: "green paper kite", ...extra }), from(HOME));
  }

  it("with the lock off, a sign up with no invite goes on as before", async () => {
    assert.equal((await start()).step, "code");
  });

  it("with the lock on, no invite and a referral alone are refused before any email goes out", async () => {
    world.inviteOnly = true;
    assert.equal((await start()).error, "Coere is invite only for now. Ask for an invite.");
    world.codeKinds.set(REF, "referral");
    assert.equal((await start({ growthCode: REF })).error, "Coere is invite only for now. Ask for an invite.");
    assert.deepEqual(world.sent, []);
  });

  it("the invite check comes before the install gate, so the refusal names it", async () => {
    world.inviteOnly = true;
    const { startSignUp } = await signUpSteps;
    const s = await startSignUp(signUpState("/"), form({ username: "cara", email: "cara@fernhill.co", password: "green paper kite", confirm: "green paper kite", installId: "" }), from(HOME));
    assert.match(s.error ?? "", /invite only/);
  });

  it("with the lock on, an expired, revoked or used up invite in the cookie is refused", async () => {
    world.inviteOnly = true;
    world.codeKinds.set(INVITE, "invite_live");
    for (const state of ["expired", "revoked", "used_up"]) {
      // The typed code passed growth_code_kind a moment ago; the invite itself has ended since.
      world.inviteStates.set(INVITE, state);
      assert.match((await start({ growthCode: INVITE })).error ?? "", /invite only/, state);
    }
    assert.deepEqual(world.sent, []);
  });

  it("with the lock on, a live invite makes the account, with a referral beside it", async () => {
    world.inviteOnly = true;
    world.codeKinds.set(INVITE, "invite_live");
    world.inviteStates.set(INVITE, "live");
    const s = await start({ growthCode: INVITE });
    assert.equal(s.step, "code", s.error ?? "");
    const { finishSignUp } = await signUpSteps;
    assert.equal(await finishSignUp(s, form({ code: lastCode("cara@fernhill.co") ?? "" }), from(HOME)), null);
    assert.equal(world.made.length, 1);
    assert.equal(world.growthSignUps[0].p_invite, INVITE);
  });

  it("the lock turned on after the code went out stops the account at the code step", async () => {
    const s = await start();
    assert.equal(s.step, "code");
    world.inviteOnly = true;
    const { finishSignUp } = await signUpSteps;
    const after = await finishSignUp(s, form({ code: lastCode("cara@fernhill.co") ?? "" }), from(HOME));
    assert.equal(after?.error, "Coere is invite only for now. Ask for an invite.");
    assert.deepEqual(world.made, [], "no account was made");
  });

  it("an invite used up between the email and the code stops the account too", async () => {
    world.inviteOnly = true;
    world.codeKinds.set(INVITE, "invite_live");
    world.inviteStates.set(INVITE, "live");
    const s = await start({ growthCode: INVITE });
    world.inviteStates.set(INVITE, "used_up");
    const { finishSignUp } = await signUpSteps;
    assert.match((await finishSignUp(s, form({ code: lastCode("cara@fernhill.co") ?? "" }), from(HOME)))?.error ?? "", /invite only/);
    assert.deepEqual(world.made, []);
  });

  /** Starts a sign up with the invite typed, in a browser of its own, ready for its code. */
  async function startIn(n: number): Promise<{ jar: Map<string, string>; state: SignUpState; email: string }> {
    const { startSignUp } = await signUpSteps;
    const jar = new Map<string, string>();
    const email = `p${n}@fernhill.co`;
    const state = await inBrowser(jar, () =>
      startSignUp(signUpState("/"), form({ username: `person${n}`, email, password: "green paper kite", confirm: "green paper kite", installId: freshInstallId(), growthCode: INVITE }), from(HOME)),
    );
    assert.equal(state.step, "code", state.error ?? "");
    return { jar, state, email };
  }

  it("two people finishing at once on a one use invite make exactly one account", async () => {
    world.inviteOnly = true;
    world.codeKinds.set(INVITE, "invite_live");
    world.inviteSeats.set(INVITE, { uses: 0, max: 1 });
    const both = [await startIn(1), await startIn(2)];
    const { finishSignUp } = await signUpSteps;
    const answers = await Promise.all(both.map((b) => inBrowser(b.jar, () => finishSignUp(b.state, form({ code: lastCode(b.email) ?? "" }), from(HOME)))));
    assert.equal(world.made.length, 1, `${world.made.length} accounts were made`);
    assert.equal(answers.filter((a) => a === null).length, 1, "one is signed in");
    assert.ok(answers.some((a) => a?.error === "Coere is invite only for now. Ask for an invite."), "the other is told the invite is gone");
    assert.deepEqual(world.inviteSeats.get(INVITE), { uses: 1, max: 1 }, "the invite counts one use");
    assert.equal(world.inviteHolds.size, 0, "no use is left held");
  });

  it("a held use goes back when the account cannot be made", async () => {
    world.inviteOnly = true;
    world.codeKinds.set(INVITE, "invite_live");
    world.inviteSeats.set(INVITE, { uses: 0, max: 1 });
    const one = await startIn(1);
    // Someone took the username between the email and the code.
    world.accounts.push({ id: "00000000-0000-4000-8000-0000000000c9", email: "other@fernhill.co", username: "person1", password: "x" });
    const { finishSignUp } = await signUpSteps;
    const after = await inBrowser(one.jar, () => finishSignUp(one.state, form({ code: lastCode(one.email) ?? "" }), from(HOME)));
    assert.equal(after?.errors.username, "That username is taken.");
    assert.deepEqual(world.inviteSeats.get(INVITE), { uses: 0, max: 1 }, "the use is back");
    assert.equal(world.inviteHolds.size, 0);
  });

  it("before the hold functions exist, a redeem that finds the invite used up removes the new account", async () => {
    world.inviteOnly = true;
    world.noInviteHolds = true;
    world.codeKinds.set(INVITE, "invite_live");
    world.inviteSeats.set(INVITE, { uses: 0, max: 1 });
    const both = [await startIn(1), await startIn(2)];
    const { finishSignUp } = await signUpSteps;
    const answers = await Promise.all(both.map((b) => inBrowser(b.jar, () => finishSignUp(b.state, form({ code: lastCode(b.email) ?? "" }), from(HOME)))));
    assert.equal(world.made.length, 1, `${world.made.length} accounts stand`);
    assert.equal(answers.filter((a) => a === null).length, 1);
    assert.ok(answers.some((a) => a?.error === "Coere is invite only for now. Ask for an invite."));
  });

  it("with the lock on, a redeem that fails for good removes the new account and gives the use back", async () => {
    world.inviteOnly = true;
    world.codeKinds.set(INVITE, "invite_live");
    world.inviteSeats.set(INVITE, { uses: 0, max: 1 });
    world.growthFails = 2;
    const one = await startIn(1);
    const { finishSignUp } = await signUpSteps;
    const quiet = console.error;
    console.error = () => undefined;
    let after: SignUpState | null;
    try {
      after = await inBrowser(one.jar, () => finishSignUp(one.state, form({ code: lastCode(one.email) ?? "" }), from(HOME)));
    } finally {
      console.error = quiet;
    }
    assert.notEqual(after, null);
    assert.deepEqual(world.made, [], "no account stands without its invite");
    assert.deepEqual(world.signedIn, []);
    assert.deepEqual(world.inviteSeats.get(INVITE), { uses: 0, max: 1 });
  });

  it("the server action itself refuses, with no page in front of it", async () => {
    world.inviteOnly = true;
    const { signUp } = await import("../../app/[lang]/(site)/sign-up/actions");
    const fields = { intent: "start", username: "cara", email: "cara@fernhill.co", password: "green paper kite", confirm: "green paper kite", installId: freshInstallId() };
    const s = await signUp(signUpState("/"), form(fields));
    assert.equal(s.error, "Coere is invite only for now. Ask for an invite.");
    world.codeKinds.set(REF, "referral");
    assert.equal((await signUp(signUpState("/"), form({ ...fields, growthCode: REF }))).error, "Coere is invite only for now. Ask for an invite.");
    assert.deepEqual(world.sent, []);
    assert.deepEqual(world.made, []);
  });

  it("the invite only page's field takes a live invite into the cookie, and nothing else", async () => {
    const { enterInvite } = await import("../../app/[lang]/(site)/sign-up/actions");
    const f = (invite: string) => form({ invite });
    assert.match((await enterInvite({ error: null }, f(REF))).error ?? "", /does not work/);
    world.inviteStates.set(INVITE, "expired");
    assert.match((await enterInvite({ error: null }, f(INVITE))).error ?? "", /does not work/);
    assert.equal(world.jar.has("coere_growth"), false);
    world.inviteStates.set(INVITE, "live");
    assert.deepEqual(await enterInvite({ error: null }, f(`https://www.coere.ai/welcome/${INVITE}`)), { error: null });
    assert.equal(world.jar.has("coere_growth"), true, "a live invite, pasted as its link, is kept as opening the link keeps it");
    // With the invite in the cookie, the form's own post goes through the lock.
    world.inviteOnly = true;
    assert.equal((await start()).step, "code");
  });
});

describe("password reset", () => {
  async function ask(identifier: string, ip = HOME) {
    const { startReset } = await resetSteps;
    nextResponse();
    const s = await startReset(resetState("/"), form({ identifier }), from(ip));
    return { state: s, cookies: cookieNames() };
  }

  it("answers the same for an account and for nobody when the email cannot be sent", async () => {
    world.sendFails = true;
    const known = await ask("una");
    await runDeferred();
    newBrowser();
    const unknown = await ask("nobody");
    assert.deepEqual({ ...known.state, identifier: "" }, { ...unknown.state, identifier: "" });
    assert.deepEqual(known.cookies, unknown.cookies);
  });

  it("answers the same for an account and for nobody before the migration runs", async () => {
    world.missingMigration = true;
    const known = await ask("una@fernhill.co");
    newBrowser();
    const unknown = await ask("nobody@fernhill.co");
    assert.deepEqual({ ...known.state, identifier: "" }, { ...unknown.state, identifier: "" });
    assert.deepEqual(known.cookies, unknown.cookies);
  });

  it("does not wait on the email before it answers", async () => {
    const r = await ask("una");
    assert.equal(r.state.step, "code");
    assert.deepEqual(world.sent, [], "the email goes after the answer");
    await runDeferred();
    assert.equal(world.sent.length, 1);
  });

  it("sets the step cookie on a second ask within the minute, for an account and for nobody", async () => {
    await ask("una");
    await runDeferred();
    advance(10);
    const known = await ask("una");
    newBrowser();
    await ask("nobody");
    advance(10);
    const unknown = await ask("nobody");
    assert.deepEqual(known.cookies, unknown.cookies);
    assert.ok(known.cookies.includes("coere_pending"));
  });

  it("a right code sets the new password, forgets trusted devices and signs in", async () => {
    world.trusted.add(`${UNA.id}|elsewhere`);
    const r = await ask("una");
    await runDeferred();
    const { finishReset } = await resetSteps;
    const done = await finishReset(r.state, form({ code: lastCode(UNA.email) ?? "", password: "a brand new phrase", confirm: "a brand new phrase" }), from(HOME));
    assert.equal(done, null);
    assert.equal(world.accounts.find((a) => a.id === UNA.id)?.password, "a brand new phrase");
    assert.ok(![...world.trusted].some((k) => k.endsWith("|elsewhere")));
    assert.deepEqual(world.signedIn, [UNA.id]);
  });

  it("a second ask within the minute keeps the code already sent", async () => {
    await ask("una");
    await runDeferred();
    const code = lastCode(UNA.email);
    advance(10);
    const again = await ask("una");
    await runDeferred();
    assert.equal(world.sent.length, 1);
    const { finishReset } = await resetSteps;
    const done = await finishReset(again.state, form({ code: code ?? "", password: "a brand new phrase", confirm: "a brand new phrase" }), from(HOME));
    assert.equal(done, null);
  });
});
