import assert from "node:assert/strict";
import { describe, test } from "node:test";

import type { AdminResult } from "@/lib/admin/action";
import type { LookupAccount, LookupPayload } from "@/lib/admin/lookup";

import type { DeletionPreview } from "@/lib/admin/account-deletion";

import { CANCELLED, Confirmer, isYes, QUESTION } from "./confirm";
import { DEFAULT_REASON, devicesStop, readTarget, runLine, type Actions, type Io } from "./run";

describe("the confirmation step", () => {
  test("only y or yes goes ahead", () => {
    for (const a of ["y", "Y", "yes", "YES", " y ", "Yes"]) assert.equal(isYes(a), true, a);
    for (const a of ["", "n", "no", "yy", "yes please", "sure", "1", "ok"]) assert.equal(isYes(a), false, a);
    assert.equal(QUESTION, "Are you sure? [y/N]");
    assert.match(CANCELLED, /Nothing changed/);
  });

  test("a question is settled by the next answer, once", async () => {
    const c = new Confirmer();
    const asked = c.ask();
    assert.equal(c.pending, true);
    assert.equal(c.answer("y"), true);
    assert.equal(await asked, true);
    assert.equal(c.pending, false);
    // An answer with no question runs nothing.
    assert.equal(c.answer("y"), false);
  });

  test("a new question or a cancel settles the old one as no", async () => {
    const c = new Confirmer();
    const first = c.ask();
    const second = c.ask();
    assert.equal(await first, false);
    c.cancel();
    assert.equal(await second, false);
  });
});

// A stand in for the screen, the routes and the actions -----------------------------------------

const ok = (notice: string): AdminResult => ({ ok: true, notice });

function account(over: Partial<LookupAccount> = {}): LookupAccount {
  return {
    id: "6f1d7a52-1c1e-4f0b-9a55-0b8d7c0e5a11",
    username: "maya",
    displayName: "Maya Collins",
    email: "maya@fernhillcreative.co",
    plan: "ultra",
    status: "active",
    createdAt: "2026-10-02T09:00:00.000Z",
    lastSeenAt: "2026-12-03T17:20:00.000Z",
    devices: 2,
    lastIp: "198.51.100.23",
    lastIpAt: "2026-12-03T17:20:00.000Z",
    lastNetwork: "198.51.100.0/24",
    ipBlocks: [],
    ...over,
  };
}

function rig(o: { answer?: string; typed?: string | null; routes?: Record<string, unknown>; fail?: string } = {}) {
  const printed: { text: string; tone: string }[] = [];
  const asked: string[][] = [];
  const questions: string[] = [];
  const downloads: string[] = [];
  const calls: { name: string; args: unknown[] }[] = [];
  const confirmer = new Confirmer();
  const record =
    (name: string, result: AdminResult = ok(`${name} done`)) =>
    async (...args: unknown[]) => {
      calls.push({ name, args: args.map((a) => (a instanceof FormData ? Object.fromEntries(a.entries()) : a)) });
      return result;
    };
  const actions: Actions = {
    blockAddress: record("blockAddress"),
    unblockAddress: record("unblockAddress"),
    liftDevice: record("liftDevice", ok("Lifted the device.")),
    setStatus: record("setStatus"),
    setPlan: record("setPlan"),
    revokeAllDevices: record("revokeAllDevices"),
    deleteAccount: record("deleteAccount", ok("Deleted maya.")),
    resetMemory: record("resetMemory", ok("Memory reset for maya. Waiting for the extension.")),
    resetEverything: record("resetEverything", ok("Everything reset for maya. Waiting for the extension.")),
    createInvite: record("createInvite", { ok: true, notice: "Send it to Julie." }),
    revokeInvite: record("revokeInvite"),
    voidReferral: record("voidReferral"),
    restoreReferral: record("restoreReferral"),
    setSpendCeiling: record("setSpendCeiling"),
    setInviteLock: record("setInviteLock"),
    setDeveloper: record("setDeveloper"),
    approveAccess: record("approveAccess", ok("Approved 1 request. The email went.")),
    declineAccess: record("declineAccess", ok("Declined 1 request.")),
  };
  const io: Io = {
    get: async <T,>(path: string): Promise<T> => {
      if (o.fail) throw new Error(o.fail);
      const key = Object.keys(o.routes ?? {}).find((k) => path.startsWith(k));
      if (!key) throw new Error(`no stand in for ${path}`);
      return o.routes![key] as T;
    },
    actions,
    confirm: async (lines) => {
      asked.push(lines);
      const p = confirmer.ask();
      confirmer.answer(o.answer ?? "");
      return p;
    },
    ask: async (lines, question) => {
      asked.push(lines);
      questions.push(question);
      const p = confirmer.askText();
      if (o.typed === null) confirmer.cancel();
      else confirmer.answer(o.typed ?? "");
      return p;
    },
    print: (text, tone = "out") => printed.push({ text, tone }),
    clear: () => undefined,
    close: () => undefined,
    open: () => undefined,
    width: 80,
    download: async (path) => {
      downloads.push(path);
      return { name: "coere-metrics-30d-2026-12-04.pdf", bytes: 48_213 };
    },
  };
  return { io, printed, asked, calls, questions, downloads };
}

const lookup = (accounts: LookupAccount[], address: LookupPayload["address"] = null, kind: LookupPayload["kind"] = "name"): LookupPayload => ({ query: "", kind, accounts, address });

describe("what a change shows before it runs", () => {
  test("block ip prints exactly what changes and runs only on y", async () => {
    const now = Date.now();
    const yes = rig({ answer: "y" });
    await runLine(yes.io, "block ip 203.0.113.7 --for 7d --reason 'card testing'");
    assert.equal(yes.asked.length, 1);
    assert.match(yes.asked[0][0], /^Block the address 203\.0\.113\.7 from the whole site for 7 days \(until \d{4}-\d{2}-\d{2} \d{2}:\d{2}\)\.$/);
    assert.equal(yes.asked[0][1], "Reason: card testing");
    assert.deepEqual(yes.calls, [{ name: "blockAddress", args: [{ target: "203.0.113.7", for: "10080", reason: "card testing" }] }]);
    assert.deepEqual(yes.printed.at(-1), { text: "blockAddress done", tone: "ok" });
    assert.ok(Date.now() - now < 5000);

    for (const answer of ["", "n", "no", "yes please"]) {
      const no = rig({ answer });
      await runLine(no.io, "block ip 203.0.113.7");
      assert.equal(no.asked.length, 1, answer);
      assert.deepEqual(no.calls, [], answer);
    }
  });

  test("a bare target is read as an address, a network, an email or an account", async () => {
    assert.equal(readTarget(null, "203.0.113.7").kind, "ip");
    assert.equal(readTarget(null, "203.0.113.0/24").kind, "net");
    assert.equal(readTarget(null, "2001:db8::1").kind, "ip");
    assert.equal(readTarget(null, "maya@fernhillcreative.co").kind, "email");
    assert.equal(readTarget(null, "maya").kind, "user");
    assert.throws(() => readTarget("net", "203.0.113.7"), /not a network/);
    assert.throws(() => readTarget("net", "10.0.0.0/4"), /no wider than \/8/);
    assert.throws(() => readTarget("ip", "maya"), /not one IP address/);

    const r = rig({ answer: "y" });
    await runLine(r.io, "block 203.0.113.0/24");
    assert.match(r.asked[0][0], /^Block the network 203\.0\.113\.0\/24 from the whole site for 1 day/);
    assert.deepEqual(r.calls[0].args, [{ target: "203.0.113.0/24", for: "1440", reason: DEFAULT_REASON }]);
  });

  test("a network too wide is refused before anything is asked", async () => {
    const r = rig({ answer: "y" });
    await runLine(r.io, "block net 10.0.0.0/4");
    assert.deepEqual(r.asked, []);
    assert.equal(r.printed.at(-1)?.tone, "error");
  });

  test("block email finds the account and suspends it, naming its devices", async () => {
    const r = rig({ answer: "y", routes: { "/api/admin/lookup": lookup([account()], null, "email") } });
    await runLine(r.io, "block email maya@fernhillcreative.co");
    assert.deepEqual(r.asked, [["Suspend the account maya (maya@fernhillcreative.co).", "Its 2 live devices stop working at the next request. unblock user restores it."]]);
    assert.deepEqual(r.calls, [{ name: "setStatus", args: [account().id, "suspended"] }]);
  });

  test("the devices line reads right for none, one and many", () => {
    assert.equal(devicesStop(0), "It has no connected device, and none can connect while it is suspended.");
    assert.equal(devicesStop(1), "Its 1 live device stops working at the next request.");
    assert.equal(devicesStop(3), "Its 3 live devices stop working at the next request.");
  });

  test("tables keep their lines; the rest may wrap", async () => {
    const r = rig({ routes: { "/api/admin/lookup": lookup([account()], null, "email") } });
    await runLine(r.io, "users search maya@fernhillcreative.co");
    await runLine(r.io, "ls");
    assert.deepEqual(r.printed.map((p) => p.tone), ["table", "muted", "table"]);
  });

  test("an account already blocked is not asked about again", async () => {
    const r = rig({ answer: "y", routes: { "/api/admin/lookup": lookup([account({ status: "suspended" })], null, "email") } });
    await runLine(r.io, "block user maya");
    assert.deepEqual(r.asked, []);
    assert.deepEqual(r.calls, []);
    assert.match(r.printed.at(-1)!.text, /already suspended/);
  });

  test("several accounts matching is a plain error, never a guess", async () => {
    const r = rig({ answer: "y", routes: { "/api/admin/lookup": lookup([account({ username: "mayab", id: "a" }), account({ username: "mayac", id: "b" })]) } });
    await runLine(r.io, "block user may");
    assert.deepEqual(r.calls, []);
    assert.match(r.printed.at(-1)!.text, /^Several accounts match may: mayab, mayac\./);
  });

  test("unblock device lifts the browser's accounts per browser refusal", async () => {
    const r = rig({ answer: "y" });
    await runLine(r.io, "unblock device AbCdEfGhIjKlMnOpQrStUv");
    assert.match(r.asked[0][0], /AbCdEfGh/);
    assert.deepEqual(r.calls, [{ name: "liftDevice", args: ["AbCdEfGhIjKlMnOpQrStUv"] }]);
    const bad = rig({ answer: "y" });
    await runLine(bad.io, "unblock device not/an/id");
    assert.deepEqual(bad.calls, []);
  });

  test("unblock ip lifts the block on exactly that address", async () => {
    const blocks = [
      { id: 41, target: "203.0.113.7", source: "manual" as const, expiresAt: null },
      { id: 42, target: "203.0.113.0/24", source: "auto" as const, expiresAt: "2026-12-05T10:00:00.000Z" },
    ];
    const address = { ip: "203.0.113.7", network: "203.0.113.0/24", blocks, events: 9 };
    const r = rig({ answer: "y", routes: { "/api/admin/lookup": lookup([], address, "ip") } });
    await runLine(r.io, "unblock ip 203.0.113.7");
    assert.equal(r.asked[0][0], "Lift the manual block on 203.0.113.7, set until lifted.");
    assert.deepEqual(r.calls, [{ name: "unblockAddress", args: [41] }]);

    const net = rig({ answer: "y", routes: { "/api/admin/lookup": lookup([], address, "ip") } });
    await runLine(net.io, "unblock net 203.0.113.0/24");
    assert.deepEqual(net.calls, [{ name: "unblockAddress", args: [42] }]);
  });

  test("an address covered only by a network says which to lift", async () => {
    const address = { ip: "203.0.113.9", network: "203.0.113.0/24", blocks: [{ id: 42, target: "203.0.113.0/24", source: "manual" as const, expiresAt: null }], events: 0 };
    const r = rig({ answer: "y", routes: { "/api/admin/lookup": lookup([], address, "ip") } });
    await runLine(r.io, "unblock 203.0.113.9");
    assert.deepEqual(r.asked, []);
    assert.match(r.printed.at(-1)!.text, /covered by 203\.0\.113\.0\/24\. Unblock that with unblock net 203\.0\.113\.0\/24/);
  });

  test("invites revoke names the invite, its state and what stays", async () => {
    const invite = { id: 7, name: "Julie", status: "opened", uses: 0, maxUses: 1, revokedAt: null };
    const r = rig({ answer: "yes", routes: { "/api/admin/custom": { invites: [invite], site: "", needsMigration: false } } });
    await runLine(r.io, "invites revoke 7");
    assert.deepEqual(r.asked, [["Revoke invite 7 for Julie (opened, 0 of 1 use).", "The link stops working. A plan it already gave stays."]]);
    assert.deepEqual(r.calls, [{ name: "revokeInvite", args: [7] }]);
  });

  test("invites new sends every field the Custom page's form sends", async () => {
    const r = rig({ answer: "y" });
    await runLine(r.io, "invites new Julie Smith --months 3 --ceiling 25 --lang fr --note 'Welcome aboard' --uses 2");
    assert.deepEqual(r.asked[0].slice(0, 3), [
      "Make a personal invite link for Julie Smith.",
      "Plan: Coere Premium, free 3 months.",
      "The link works 30 days for 2 accounts. Their page is in French.",
    ]);
    assert.deepEqual(r.calls[0].args[0], { name: "Julie Smith", note: "Welcome aboard", plan: "premium", lang: "fr", duration: "months", months: "3", ceiling: "25", linkDays: "30", maxUses: "2" });
  });

  test("limits set shows the ceiling before and after", async () => {
    const limits = { plans: [], accounts: 312, firstBuildsUsed: 200, overrides: { daily: 0, first_build: 0, monthly: 0, lifetime: 0 }, ceiling: { micros: 10_000_000, stored: true, enforced: true, reached: 4, near: 9 } };
    const r = rig({ answer: "y", routes: { "/api/admin/limits": limits } });
    await runLine(r.io, "limits set $25");
    assert.equal(r.asked[0][0], "Set the monthly AI ceiling every account has from $10.00 to $25.00.");
    assert.deepEqual(r.calls, [{ name: "setSpendCeiling", args: [{ ceiling: "25" }] }]);
    const same = rig({ answer: "y", routes: { "/api/admin/limits": limits } });
    await runLine(same.io, "limits set 10");
    assert.deepEqual(same.asked, []);
  });

  test("lock on asks first, says existing accounts stay, and runs only on y", async () => {
    const off = { on: false, changedAt: null, stored: false };
    const yes = rig({ answer: "y", routes: { "/api/admin/invite-lock": off } });
    await runLine(yes.io, "lock on");
    assert.match(yes.asked[0][0], /^Turn invite only on: new accounts need a live personal invite/);
    assert.match(yes.asked[0][1], /Existing accounts keep signing in/);
    assert.deepEqual(yes.calls, [{ name: "setInviteLock", args: [true, true] }]);
    const no = rig({ answer: "n", routes: { "/api/admin/invite-lock": off } });
    await runLine(no.io, "lock on");
    assert.deepEqual(no.calls, []);
    const same = rig({ answer: "y", routes: { "/api/admin/invite-lock": off } });
    await runLine(same.io, "lock off");
    assert.deepEqual([same.asked, same.calls], [[], []]);
    assert.equal(same.printed[0].text, "Invite only is already off.");
  });

  test("dev on names the account, says what shows, and runs only on y", async () => {
    const detail = (developer: boolean | null) => ({ user: { developer } });
    const yes = rig({ answer: "y", routes: { "/api/admin/lookup": lookup([account()], null, "email"), "/api/admin/users/": detail(false) } });
    await runLine(yes.io, "dev on maya@fernhillcreative.co");
    assert.deepEqual(yes.asked, [["Make maya a developer account.", "Its extension shows API cost, speed and run details the next time its dashboard opens."]]);
    assert.deepEqual(yes.calls, [{ name: "setDeveloper", args: [account().id, true] }]);
    const no = rig({ answer: "n", routes: { "/api/admin/lookup": lookup([account()]), "/api/admin/users/": detail(false) } });
    await runLine(no.io, "dev on maya");
    assert.deepEqual(no.calls, []);
    const off = rig({ answer: "y", routes: { "/api/admin/lookup": lookup([account()]), "/api/admin/users/": detail(true) } });
    await runLine(off.io, "dev off maya");
    assert.deepEqual(off.calls, [{ name: "setDeveloper", args: [account().id, false] }]);
  });

  test("dev asks nothing when the account is already so, or before the SQL ran", async () => {
    const same = rig({ answer: "y", routes: { "/api/admin/lookup": lookup([account()]), "/api/admin/users/": { user: { developer: true } } } });
    await runLine(same.io, "dev on maya");
    assert.deepEqual([same.asked, same.calls], [[], []]);
    assert.equal(same.printed.at(-1)?.text, "maya is already a developer account.");
    const early = rig({ answer: "y", routes: { "/api/admin/lookup": lookup([account()]), "/api/admin/users/": { user: { developer: null } } } });
    await runLine(early.io, "dev off maya");
    assert.deepEqual([early.asked, early.calls], [[], []]);
    assert.equal(early.printed.at(-1)?.tone, "error");
  });

  test("lock off asks first and lock shows the state", async () => {
    const on = { on: true, changedAt: "2026-12-04T10:00:00.000Z", stored: true };
    const r = rig({ answer: "yes", routes: { "/api/admin/invite-lock": on } });
    await runLine(r.io, "lock off");
    assert.match(r.asked[0][0], /^Turn invite only off/);
    assert.deepEqual(r.calls, [{ name: "setInviteLock", args: [false, true] }]);
    const show = rig({ routes: { "/api/admin/invite-lock": on } });
    await runLine(show.io, "lock");
    assert.match(show.printed[0].text, /^Invite only is on since 2026-12-04 \d{2}:\d{2}\.$/);
  });

  test("a refused action prints its reason as an error", async () => {
    const r = rig({ answer: "y" });
    r.io.actions.blockAddress = async () => ({ ok: false, error: "That covers your own address, so it would block you from the site. Use a narrower range." });
    await runLine(r.io, "block net 198.51.100.0/24");
    assert.deepEqual(r.printed.at(-1), { text: "That covers your own address, so it would block you from the site. Use a narrower range.", tone: "error" });
  });
});

describe("reads", () => {
  test("a failed read prints plainly", async () => {
    const r = rig({ fail: "Not found. If the session ended, reload the page to sign in again." });
    await runLine(r.io, "stats");
    assert.deepEqual(r.printed, [{ text: "Not found. If the session ended, reload the page to sign in again.", tone: "error" }]);
  });

  test("users search prints an aligned table and the address's state", async () => {
    const address = { ip: "198.51.100.23", network: "198.51.100.0/24", blocks: [], events: 14 };
    const r = rig({ routes: { "/api/admin/lookup": lookup([account()], address, "ip") } });
    await runLine(r.io, "users search 198.51.100.23");
    assert.match(r.printed[0].text, /^198\.51\.100\.23: not blocked\. 14 security events/);
    const [head, rule, row] = r.printed[1].text.split("\n");
    assert.match(head, /^USERNAME\s+EMAIL\s+PLAN\s+STATUS\s+JOINED\s+LAST SEEN\s+DEVICES\s+LAST IP$/);
    assert.match(rule, /^-+ +-+/);
    assert.match(row, /^maya\s+maya@fernhillcreative\.co\s+ultra\s+active\s+2026-10-02/);
    assert.equal(head.indexOf("EMAIL"), row.indexOf("maya@"));
  });

  test("--json prints the raw answer", async () => {
    const totals = { accounts: 312, organizations: 6 };
    const r = rig({ routes: { "/api/admin/statistics": { totals } } });
    await runLine(r.io, "stats --json");
    assert.deepEqual(JSON.parse(r.printed[0].text), totals);
  });

  test("the invite list never prints a link or a code", async () => {
    const invite = { id: 7, name: "Julie", status: "opened", uses: 0, maxUses: 1, opens: 2, planId: "premium", grantMonths: null, grantUntil: null, expiresAt: "2027-01-01T00:00:00Z", createdAt: "2026-12-01T00:00:00Z", code: "SECRETCODE123", link: "https://www.coere.ai/welcome/SECRETCODE123" };
    const r = rig({ routes: { "/api/admin/custom": { invites: [invite], site: "", needsMigration: false } } });
    await runLine(r.io, "invites");
    const all = r.printed.map((p) => p.text).join("\n");
    assert.ok(!all.includes("SECRETCODE123"));
    assert.match(all, /Coere Premium, free for good/);
  });

  test("the invite list shows who claimed each invite, or no", async () => {
    const base = { uses: 0, maxUses: 1, opens: 1, planId: "premium", grantMonths: null, grantUntil: null, expiresAt: "2027-01-01T00:00:00Z", createdAt: "2026-12-01T00:00:00Z", code: "X", link: "" };
    const invites = [
      { ...base, id: 8, name: "Maya", status: "redeemed", uses: 1, redemptions: [{ userId: "u1", username: "maya", at: "2026-12-02T12:00:00Z", via: "sign_up" }] },
      { ...base, id: 7, name: "Julie", status: "opened", redemptions: [] },
    ];
    const r = rig({ routes: { "/api/admin/custom": { invites, site: "", needsMigration: false } } });
    await runLine(r.io, "invites");
    const [head, , maya, julie] = r.printed[0].text.split("\n");
    assert.match(head, /^ID\s+NAME\s+STATUS\s+CLAIMED\s+PLAN/);
    assert.match(maya, /redeemed\s+maya 2026-12-0[23]\s+Coere Premium/);
    assert.match(julie, /opened\s+no\s+Coere Premium/);
  });

  test("ls and help need no server", async () => {
    const r = rig();
    await runLine(r.io, "ls");
    await runLine(r.io, "help users");
    await runLine(r.io, "help nope");
    assert.match(r.printed[0].text, /^ls\s+List every command\./);
    assert.match(r.printed[1].text, /^users: List, search, show and delete accounts\./);
    assert.deepEqual(r.printed[2], { text: "help: no command nope. Type ls to list the commands.", tone: "error" });
  });
});

describe("memory reset", () => {
  const routes = () => ({ "/api/admin/lookup": lookup([account()], null, "email") });

  test("names the account, says what goes and stays, asks Are you sure? [y/N], and runs on y with an explicit confirm", async () => {
    for (const answer of ["y", "yes", " Y "]) {
      const r = rig({ answer, routes: routes() });
      await runLine(r.io, "memory reset maya@fernhillcreative.co");
      assert.equal(r.asked.length, 1);
      assert.equal(r.asked[0][0], `Reset the memory of maya (${account().id}).`);
      assert.match(r.asked[0][1], /^Goes: /);
      assert.match(r.asked[0][2], /^Stays: .*spend and usage\.$/);
      assert.deepEqual(r.calls, [{ name: "resetMemory", args: [{ userId: account().id, confirm: true }] }], answer);
      assert.deepEqual(r.printed.at(-1), { text: "Memory reset for maya. Waiting for the extension.", tone: "ok" });
    }
  });

  test("Enter, n or anything else never resets", async () => {
    for (const answer of ["", "n", "no", "maya", "yes please"]) {
      const r = rig({ answer, routes: routes() });
      await runLine(r.io, "memory reset maya@fernhillcreative.co");
      assert.deepEqual(r.calls, [], answer);
    }
  });

  test("an account that matches nothing is never asked about", async () => {
    const r = rig({ answer: "y", routes: { "/api/admin/lookup": lookup([], null, "email") } });
    await runLine(r.io, "memory reset nobody@example.com");
    assert.deepEqual(r.asked, []);
    assert.deepEqual(r.calls, []);
    assert.equal(r.printed.at(-1)?.tone, "error");
  });
});

describe("reset all", () => {
  const routes = () => ({ "/api/admin/lookup": lookup([account()], null, "email") });

  test("names the account, says what goes and stays, asks Are you sure? [y/N], and runs on y with an explicit confirm", async () => {
    for (const answer of ["y", "yes", " Y "]) {
      const r = rig({ answer, routes: routes() });
      await runLine(r.io, "reset all maya@fernhillcreative.co");
      assert.equal(r.asked.length, 1);
      assert.equal(r.asked[0][0], `Reset everything of maya (${account().id}).`);
      assert.match(r.asked[0][1], /^Goes: every saved chat and the memory/);
      assert.match(r.asked[0][2], /^Stays: .*spend and usage\.$/);
      assert.deepEqual(r.calls, [{ name: "resetEverything", args: [{ userId: account().id, confirm: true }] }], answer);
      assert.deepEqual(r.printed.at(-1), { text: "Everything reset for maya. Waiting for the extension.", tone: "ok" });
    }
  });

  test("Enter, n or anything else never resets", async () => {
    for (const answer of ["", "n", "no", "maya", "yes please"]) {
      const r = rig({ answer, routes: routes() });
      await runLine(r.io, "reset all maya@fernhillcreative.co");
      assert.deepEqual(r.calls, [], answer);
    }
  });

  test("an account that matches nothing is never asked about, and reset alone says how to use it", async () => {
    const r = rig({ answer: "y", routes: { "/api/admin/lookup": lookup([], null, "email") } });
    await runLine(r.io, "reset all nobody@example.com");
    assert.deepEqual(r.asked, []);
    assert.deepEqual(r.calls, []);
    assert.equal(r.printed.at(-1)?.tone, "error");
    const bare = rig({ answer: "y", routes: routes() });
    await runLine(bare.io, "reset");
    assert.deepEqual(bare.calls, []);
    assert.equal(bare.printed.at(-1)?.tone, "error");
  });
});

describe("users delete", () => {
  const preview = (over: Partial<DeletionPreview> = {}): DeletionPreview => ({
    id: account().id,
    username: "maya",
    email: "maya@fernhillcreative.co",
    displayName: "Maya Collins",
    plan: "ultra",
    liveDevices: 2,
    org: null,
    lines: ["Deletes maya (6f1d7a52-1c1e-4f0b-9a55-0b8d7c0e5a11) for good.", "Its 2 live devices are disconnected."],
    refusal: null,
    ...over,
  });
  const routes = (p = preview()) => ({ "/api/admin/lookup": lookup([account()], null, "name"), [`/api/admin/users/${account().id}/deletion`]: p });

  test("prints what goes, asks Delete <username>? [y/N], and runs on y with an explicit confirm", async () => {
    for (const typed of ["y", "yes", " Y "]) {
      const r = rig({ typed, routes: routes() });
      await runLine(r.io, "users delete maya");
      assert.deepEqual(r.asked, [preview().lines]);
      assert.deepEqual(r.questions, ["Delete maya? [y/N]"]);
      assert.deepEqual(r.calls, [{ name: "deleteAccount", args: [{ userId: account().id, confirm: true }] }], typed);
      assert.deepEqual(r.printed.at(-1), { text: "Deleted maya.", tone: "ok" });
    }
  });

  test("Enter, n, the username or a cancel never deletes", async () => {
    for (const typed of ["", "n", "no", "maya", "yes please"]) {
      const r = rig({ typed, routes: routes() });
      await runLine(r.io, "users delete maya");
      assert.deepEqual(r.calls, [], typed);
      assert.deepEqual(r.printed.at(-1), { text: CANCELLED, tone: "muted" }, typed);
    }
    const c = rig({ typed: null, routes: routes() });
    await runLine(c.io, "users delete maya");
    assert.deepEqual(c.calls, []);
  });

  test("an account with no username is named by its display name", async () => {
    const r = rig({ typed: "y", routes: routes(preview({ username: null })) });
    await runLine(r.io, "users delete maya");
    assert.deepEqual(r.questions, ["Delete Maya Collins? [y/N]"]);
  });

  test("the only admin of an organization is refused before anything is asked", async () => {
    const r = rig({ typed: "y", routes: routes(preview({ refusal: "This account is the only admin of its organization. Make another member an admin first, then delete it." })) });
    await runLine(r.io, "users delete maya");
    assert.deepEqual(r.asked, []);
    assert.deepEqual(r.calls, []);
    assert.equal(r.printed.at(-1)?.tone, "error");
  });

  test("a text question is settled by the line typed, and a cancel answers null", async () => {
    const c = new Confirmer();
    const a = c.askText();
    c.answer("maya");
    assert.equal(await a, "maya");
    const b = c.askText();
    c.cancel();
    assert.equal(await b, null);
  });
});

describe("export", () => {
  test("export pdf downloads every page for 30 days unless told otherwise", async () => {
    const r = rig();
    await runLine(r.io, "export pdf");
    assert.deepEqual(r.downloads, ["/api/admin/export?format=pdf&page=all&range=30d"]);
    assert.deepEqual(r.printed.at(-1), { text: "Saved coere-metrics-30d-2026-12-04.pdf, 47 KB.", tone: "ok" });
  });

  test("export all pdf|xlsx downloads everything for the range", async () => {
    const r = rig();
    await runLine(r.io, "export all xlsx --range 90d");
    await runLine(r.io, "export all pdf");
    assert.deepEqual(r.downloads, ["/api/admin/export?format=xlsx&page=all&range=90d", "/api/admin/export?format=pdf&page=all&range=30d"]);
    const bad = rig();
    await runLine(bad.io, "export all csv");
    assert.deepEqual(bad.downloads, []);
    assert.equal(bad.printed.at(-1)?.tone, "error");
  });

  test("export xlsx takes a range and a page; a bad one is refused before anything is fetched", async () => {
    const r = rig();
    await runLine(r.io, "export xlsx --range 90d --page retention");
    assert.deepEqual(r.downloads, ["/api/admin/export?format=xlsx&page=retention&range=90d"]);
    const bad = rig();
    await runLine(bad.io, "export pdf --range 2y");
    assert.deepEqual(bad.downloads, []);
    assert.equal(bad.printed.at(-1)?.tone, "error");
    const none = rig();
    await runLine(none.io, "export");
    assert.deepEqual(none.downloads, []);
  });
});

describe("the Requests commands", () => {
  const request = { id: 4, createdAt: "2026-12-03T10:00:00Z", name: "Maya Collins", email: "maya@fernhill.co", company: "Fernhill Creative", useCase: null, status: "pending", decidedAt: null, decidedBy: null, emailedAt: null, inviteId: null, invite: null };
  const accessRoute = { "/api/admin/access": { rows: [request], counts: { pending: 1 }, needsMigration: false } };

  test("access approve names the person and the invite, and runs only on y", async () => {
    const yes = rig({ answer: "y", routes: accessRoute });
    await runLine(yes.io, "access approve maya@fernhill.co --months 6");
    assert.deepEqual(yes.asked, [["Approve Maya Collins <maya@fernhill.co>.", "A personal invite is made (Coere Premium, free 6 months, the link works 30 days for one account) and emailed to them."]]);
    assert.deepEqual(yes.calls, [{ name: "approveAccess", args: [[4], { months: 6, via: "terminal" }] }]);
    const no = rig({ answer: "n", routes: accessRoute });
    await runLine(no.io, "access approve 4");
    assert.deepEqual(no.calls, []);
  });

  test("access decline sends nothing unless --email", async () => {
    const r = rig({ answer: "y", routes: accessRoute });
    await runLine(r.io, "access decline 4");
    assert.deepEqual(r.asked, [["Decline Maya Collins <maya@fernhill.co>.", "Nothing is sent."]]);
    assert.deepEqual(r.calls, [{ name: "declineAccess", args: [[4], { email: false, via: "terminal" }] }]);
  });

  test("an unknown request is refused before anything is asked", async () => {
    const r = rig({ answer: "y", routes: accessRoute });
    await runLine(r.io, "access approve sam@elsewhere.co");
    assert.deepEqual([r.asked, r.calls], [[], []]);
    assert.match(r.printed.at(-1)!.text, /No access request for sam@elsewhere\.co/);
  });

  test("inbox lists the open requests and shows one", async () => {
    const msg = { id: 9, createdAt: "2026-12-03T10:00:00Z", name: "Maya Collins", email: "maya@fernhill.co", company: null, topic: "sales", message: "We would like a pilot.\nThanks", status: "new", readAt: null, repliedAt: null };
    const routes = { "/api/admin/inbox": { rows: [msg, { ...msg, id: 10, status: "archived" }], counts: {}, needsMigration: false } };
    const list = rig({ routes });
    await runLine(list.io, "inbox");
    const out = list.printed.map((p) => p.text).join("\n");
    assert.match(out, /We would like a pilot\./);
    assert.match(out, /Rows 1 to 1 of 1/);
    const show = rig({ routes });
    await runLine(show.io, "inbox show 9");
    assert.match(show.printed.map((p) => p.text).join("\n"), /#9 from Maya Collins <maya@fernhill\.co>[\s\S]*Thanks/);
  });

  test("hiring filters by role", async () => {
    const app = { id: 2, createdAt: "2026-12-03T10:00:00Z", role: "marketing-officer", roleTitle: "Marketing Officer", name: "Maya Collins", email: "maya@fernhill.co", link: null, why: null, status: "new", notes: null, resumeType: "PDF", resumeBytes: 1000, deleteAfter: "2027-12-03T10:00:00Z" };
    const r = rig({ routes: { "/api/admin/hiring": { rows: [app, { ...app, id: 3, role: "software-engineer-intern", roleTitle: "Software Engineer Intern" }], counts: {}, needsMigration: false } } });
    await runLine(r.io, "hiring --role marketing-officer");
    assert.match(r.printed.map((p) => p.text).join("\n"), /Rows 1 to 1 of 1/);
  });
});
