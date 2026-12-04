import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { askCoere, decide, HELLO_MESSAGE, probeMessage, readHello, readProbe, type CoereAnswers } from "./auto";
import type { BridgeResult } from "./bridge";
import { connectStateOf, intentFor } from "./intent";

const EXT = "abcdefghijklmnopabcdefghijklmnop";
const STATE = "A".repeat(21) + "_";
const ME = "6c1f2a8e-0b7d-4c55-9a3e-2f1b0d9c7e41";
const SOMEONE = "0d9c7e41-2f1b-4c55-9a3e-6c1f2a8e0b7d";

const answered = (answer: unknown): BridgeResult => ({ ok: true, answer });
const hello = (signedIn: boolean, userId: string | null) => answered({ ok: true, version: "4.0.3", build: 4, signedIn, userId, installId: null });

describe("readProbe", () => {
  it("counts only Coere's exact answer for its own waiting request", () => {
    assert.equal(readProbe(answered({ ok: false, reason: "exchange" })), "pending");
    assert.equal(readProbe(answered({ ok: false, reason: "state" })), "not_pending");
    assert.equal(readProbe(answered({ ok: false, reason: "unknown" })), "not_pending");
    assert.equal(readProbe(answered({ ok: true })), "not_pending");
    assert.equal(readProbe(answered(null)), "not_pending");
    assert.equal(readProbe(answered("exchange")), "not_pending");
    assert.equal(readProbe({ ok: false, reason: "timeout" }), "silent");
    assert.equal(readProbe({ ok: false, reason: "missing" }), "silent");
  });

  it("asks with no code, so Coere can make no trade from it", () => {
    assert.deepEqual(probeMessage(STATE), { type: "coere.connect", code: "", state: STATE });
  });
});

describe("readHello", () => {
  it("reads the account Coere uses, or signed out", () => {
    assert.deepEqual(readHello(hello(true, ME)), { userId: ME });
    assert.deepEqual(readHello(hello(false, null)), { userId: null });
    assert.deepEqual(readHello(hello(false, ME)), { userId: null });
  });

  it("gives null for anything that is not a v4 hello", () => {
    assert.equal(readHello(answered({ ok: false, reason: "unknown" })), null);
    assert.equal(readHello(answered({ ok: true, build: 3, signedIn: true, userId: ME })), null);
    assert.equal(readHello({ ok: false, reason: "no_answer" }), null);
  });
});

describe("askCoere", () => {
  it("asks the probe and hello of this request's extension, with the wait it is given", async () => {
    const seen: [string, unknown, number][] = [];
    const answers = await askCoere(async (id, message, wait) => {
      seen.push([id, message, wait]);
      return (message as { type: string }).type === "coere.hello" ? hello(false, null) : answered({ ok: false, reason: "exchange" });
    }, EXT, STATE, 1234);
    assert.deepEqual(answers, { probe: "pending", timedOut: false, hello: { userId: null } });
    assert.deepEqual(seen.sort(), [[EXT, probeMessage(STATE), 1234], [EXT, HELLO_MESSAGE, 1234]].sort());
  });

  it("names a timeout, and never throws", async () => {
    assert.deepEqual(await askCoere(async () => ({ ok: false, reason: "timeout" }), EXT, STATE), { probe: "silent", timedOut: true, hello: null });
    assert.deepEqual(await askCoere(async () => Promise.reject(new Error("gone")), EXT, STATE), { probe: "silent", timedOut: false, hello: null });
  });
});

describe("decide", () => {
  const base = (a: Partial<CoereAnswers & { intent: boolean; tried: boolean }>) =>
    decide({ probe: "pending", timedOut: false, hello: { userId: null }, userId: ME, intent: false, tried: false, ...a });

  it("connects Coere's own waiting request when Coere is signed out or already uses this account", () => {
    assert.deepEqual(base({}), { do: "connect" });
    assert.deepEqual(base({ hello: { userId: ME } }), { do: "connect" });
    assert.deepEqual(base({ intent: true }), { do: "connect" });
  });

  it("asks for the press when Coere uses another account, unless the person just signed in for this request", () => {
    assert.deepEqual(base({ hello: { userId: SOMEONE } }), { do: "button", why: "other_account" });
    assert.deepEqual(base({ hello: { userId: SOMEONE }, intent: true }), { do: "connect" });
    // No hello at all: who Coere uses is unknown, so only a sign in on the way here is enough.
    assert.deepEqual(base({ hello: null }), { do: "button", why: "other_account" });
    assert.deepEqual(base({ hello: null, intent: true }), { do: "connect" });
  });

  it("keeps the button for a request Coere does not hold: a link from elsewhere, or out of date", () => {
    assert.deepEqual(base({ probe: "not_pending" }), { do: "button", why: "not_pending" });
    assert.deepEqual(base({ probe: "not_pending", intent: true }), { do: "button", why: "not_pending" });
    assert.deepEqual(base({ probe: "not_pending", hello: { userId: SOMEONE } }), { do: "button", why: "not_pending" });
  });

  it("says connected when Coere no longer holds the request and already uses this account (a reload after connecting)", () => {
    assert.deepEqual(base({ probe: "not_pending", hello: { userId: ME } }), { do: "connected" });
  });

  it("never connects twice on its own: a request this tab already tried waits for the press", () => {
    assert.deepEqual(base({ tried: true }), { do: "button", why: "tried" });
    assert.deepEqual(base({ tried: true, intent: true, hello: { userId: ME } }), { do: "button", why: "tried" });
  });

  it("falls back to the button when Coere does not answer, naming a timeout", () => {
    assert.deepEqual(base({ probe: "silent", timedOut: true, hello: null }), { do: "button", why: "timeout" });
    assert.deepEqual(base({ probe: "silent", hello: null, intent: true }), { do: "button", why: "silent" });
  });
});

describe("the sign in mark", () => {
  it("takes the state of a /connect next only", () => {
    assert.equal(connectStateOf(`/connect?ext=${EXT}&state=${STATE}&challenge=x`), STATE);
    assert.equal(connectStateOf(`/dashboard?state=${STATE}`), null);
    assert.equal(connectStateOf(`/connect/x?state=${STATE}`), null);
    assert.equal(connectStateOf(`/connect?state=short`), null);
    assert.equal(connectStateOf(`/connect?state=${STATE}&state=${STATE}`), null);
    assert.equal(connectStateOf(`//evil.example/connect?state=${STATE}`), null);
    assert.equal(connectStateOf("/connect"), null);
  });

  it("matches only this request", () => {
    assert.equal(intentFor(STATE, STATE), true);
    assert.equal(intentFor("B".repeat(22), STATE), false);
    assert.equal(intentFor(undefined, STATE), false);
    assert.equal(intentFor("", ""), false);
  });
});
