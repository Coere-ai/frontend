import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { createRulesCache, RULES_FRESH_MS, RULES_RETRY_MS, type RulesLoad } from "./rules-cache";
import { belowMinVersion, bodyPlatform, readRulesText, siteOn } from "./rules";

const doc = (over: Record<string, unknown> = {}) =>
  JSON.stringify({
    schema: 1,
    seq: 7,
    issued: "2026-12-05T00:00:00Z",
    minVersion: "0.4.0",
    flags: { capture: true, autoCapture: true, import: true, sites: { grok: { capture: false, import: true } } },
    sites: {},
    sig: { kid: "fake-kid", alg: "ES256", value: "AAAA" },
    ...over,
  });

describe("readRulesText", () => {
  it("keeps the text as published and reads the seq, the version and the switches", () => {
    const text = doc();
    const r = readRulesText(text);
    assert.equal(r?.text, text);
    assert.equal(r?.seq, 7);
    assert.equal(r?.minVersion, "0.4.0");
    assert.deepEqual(r?.flags.sites, { grok: { capture: false, import: true } });
  });

  it("refuses a document of the wrong shape", () => {
    assert.equal(readRulesText("not json"), null);
    assert.equal(readRulesText(doc({ schema: 2 })), null);
    assert.equal(readRulesText(doc({ seq: -1 })), null);
    assert.equal(readRulesText(doc({ minVersion: "latest" })), null);
    assert.equal(readRulesText(doc({ extra: 1 })), null);
    assert.equal(readRulesText(doc({ sig: { kid: "k", alg: "RS256", value: "x" } })), null);
    assert.equal(readRulesText(doc({ flags: { capture: "yes", autoCapture: true, import: true, sites: {} } })), null);
    assert.equal(readRulesText(doc({ flags: { capture: true, autoCapture: true, import: true, sites: { myspace: { capture: true, import: true } } } })), null);
  });
});

describe("the switches and the version", () => {
  it("turns a site off when its own switch or the global one is off", () => {
    const flags = readRulesText(doc())!.flags;
    assert.deepEqual(siteOn(flags, "grok"), { capture: false, import: true });
    assert.deepEqual(siteOn(flags, "claude"), { capture: true, import: true });
    assert.deepEqual(siteOn({ ...flags, import: false }, "claude"), { capture: true, import: false });
  });

  it("compares versions part by part, a missing part reading as 0", () => {
    assert.equal(belowMinVersion("0.3.9", "0.4.0"), true);
    assert.equal(belowMinVersion("0.4", "0.4.0"), false);
    assert.equal(belowMinVersion("0.10.0", "0.4.0"), false);
    assert.equal(belowMinVersion("1.0.0.1", "1.0.0.2"), true);
    assert.equal(belowMinVersion("junk", "0.4.0"), false);
  });

  it("reads a JSON body's site, and nothing from anything else", () => {
    const enc = (v: unknown) => new TextEncoder().encode(JSON.stringify(v));
    assert.equal(bodyPlatform(enc({ platform: "claude", tail: "x" })), "claude");
    assert.equal(bodyPlatform(enc({ platform: "myspace" })), null);
    assert.equal(bodyPlatform(new Uint8Array([0x1f, 0x8b, 0x08])), null);
  });
});

describe("the rules cache", () => {
  function cache(loads: RulesLoad[]) {
    let t = 0;
    let calls = 0;
    const c = createRulesCache({
      load: async () => {
        calls += 1;
        return loads.shift() ?? { status: "error" };
      },
      now: () => t,
    });
    return { c, advance: (ms: number) => (t += ms), calls: () => calls };
  }

  it("holds a copy for a minute, then reads again", async () => {
    const k = cache([{ status: "ok", text: doc() }, { status: "ok", text: doc({ seq: 8 }) }]);
    assert.equal((await k.c.get())?.seq, 7);
    k.advance(RULES_FRESH_MS - 1);
    assert.equal((await k.c.get())?.seq, 7);
    assert.equal(k.calls(), 1);
    k.advance(1);
    assert.equal((await k.c.get())?.seq, 8);
  });

  it("keeps the last good copy through an outage, a bad document and an older seq", async () => {
    const k = cache([{ status: "ok", text: doc({ seq: 9 }) }, { status: "error" }, { status: "ok", text: "{}" }, { status: "ok", text: doc({ seq: 3 }) }]);
    assert.equal((await k.c.get())?.seq, 9);
    for (let i = 0; i < 3; i++) {
      k.advance(RULES_FRESH_MS);
      assert.equal((await k.c.get())?.seq, 9);
    }
    k.advance(RULES_RETRY_MS - 1);
    assert.equal(k.calls(), 4, "a failed read waits 15 seconds before the next");
  });

  it("drops the copy when apps/cloud says there is no document", async () => {
    const k = cache([{ status: "ok", text: doc() }, { status: "none" }]);
    assert.ok(await k.c.get());
    k.advance(RULES_FRESH_MS);
    assert.equal(await k.c.get(), null);
  });
});
