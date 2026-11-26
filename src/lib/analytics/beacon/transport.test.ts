import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import { makeChoice, serializeChoice } from "@/lib/consent/consent";

import { analyticsGranted, forgetVisitor, send, visitorId } from "./transport";

// The tracker's plumbing in a pretend browser: a cookie jar, localStorage,
// navigator and fetch, each recording what the transport did with it.

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 10, 26, 12, 0, 0);

class Storage {
  map = new Map<string, string>();
  writes: string[] = [];
  getItem(k: string) {
    return this.map.has(k) ? this.map.get(k)! : null;
  }
  setItem(k: string, v: string) {
    this.writes.push(k);
    this.map.set(k, String(v));
  }
  removeItem(k: string) {
    this.map.delete(k);
  }
}

let storage: Storage;
let sent: unknown[];
let cookie: string;
let nav: Record<string, unknown>;

function define(name: string, value: unknown) {
  Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
}

beforeEach(() => {
  storage = new Storage();
  sent = [];
  cookie = "";
  nav = {
    sendBeacon: (url: string, body: unknown) => {
      sent.push({ url, body });
      return true;
    },
  };
  define("localStorage", storage);
  define("document", {
    get cookie() {
      return cookie;
    },
  });
  define("navigator", nav);
  define("fetch", (url: string, init: unknown) => {
    sent.push({ url, init });
    return Promise.resolve(new Response(null, { status: 204 }));
  });
});

const grant = (analytics: boolean, at = NOW) => {
  cookie = `coere_signed_in=1; coere_consent=${serializeChoice(makeChoice({ analytics, booking: false }, at))}`;
};

test("before any choice nothing is stored and nothing is sent", () => {
  assert.equal(analyticsGranted(NOW), false);
  const id = visitorId(NOW);
  assert.ok(id.length > 0, "a per load id, kept nowhere");
  assert.deepEqual(storage.writes, []);
  send({ type: "view" });
  send({ type: "heartbeat" }, true);
  assert.deepEqual(sent, []);
});

test("with analytics refused nothing is stored and nothing is sent", () => {
  grant(false);
  visitorId(NOW);
  send({ type: "view" });
  assert.deepEqual(storage.writes, []);
  assert.deepEqual(sent, []);
});

test("Global Privacy Control or Do Not Track overrides an earlier yes", () => {
  grant(true);
  nav.globalPrivacyControl = true;
  visitorId(NOW);
  send({ type: "view" });
  assert.deepEqual(storage.writes, []);
  assert.deepEqual(sent, []);
  nav.globalPrivacyControl = false;
  nav.doNotTrack = "1";
  send({ type: "view" });
  assert.deepEqual(sent, []);
});

test("with analytics granted the id is kept in site.vid and the view is sent", () => {
  // send() reads the clock itself, so this test runs on the real one.
  const now = Date.now();
  grant(true, now);
  const id = visitorId(now);
  assert.deepEqual(JSON.parse(storage.getItem("site.vid")!), { id, at: now });
  assert.equal(visitorId(now + DAY), id, "a returning browser keeps its id");
  send({ type: "view" });
  send({ type: "heartbeat" }, true);
  assert.equal(sent.length, 2);
});

test("the id is outside the films' wipe of every key that starts with coere", () => {
  grant(true);
  visitorId(NOW);
  for (const key of [...storage.map.keys()]) if (key.startsWith("coere")) storage.removeItem(key);
  assert.ok(storage.getItem("site.vid"));
});

test("site.vid rotates after 395 days", () => {
  grant(true);
  const first = visitorId(NOW);
  // The choice itself lasts 180 days, so it is made again before each read.
  grant(true, NOW + 394 * DAY);
  assert.equal(visitorId(NOW + 394 * DAY), first);
  grant(true, NOW + 396 * DAY);
  const second = visitorId(NOW + 396 * DAY);
  assert.notEqual(second, first);
  assert.deepEqual(JSON.parse(storage.getItem("site.vid")!), { id: second, at: NOW + 396 * DAY });
});

test("a broken site.vid is replaced", () => {
  grant(true);
  storage.map.set("site.vid", "not json");
  const id = visitorId(NOW);
  assert.deepEqual(JSON.parse(storage.getItem("site.vid")!), { id, at: NOW });
});

test("a legacy coere_vid is moved once when analytics is granted", () => {
  grant(true);
  storage.map.set("coere_vid", "0f8fad5b-d9cb-469f-a165-70867728950e");
  assert.equal(visitorId(NOW), "0f8fad5b-d9cb-469f-a165-70867728950e");
  assert.equal(storage.getItem("coere_vid"), null);
  assert.deepEqual(JSON.parse(storage.getItem("site.vid")!), { id: "0f8fad5b-d9cb-469f-a165-70867728950e", at: NOW });
});

test("a legacy coere_vid is deleted when analytics is not granted", () => {
  storage.map.set("coere_vid", "0f8fad5b-d9cb-469f-a165-70867728950e");
  visitorId(NOW);
  assert.equal(storage.getItem("coere_vid"), null);
  assert.equal(storage.getItem("site.vid"), null);
  grant(false);
  storage.map.set("coere_vid", "0f8fad5b-d9cb-469f-a165-70867728950e");
  visitorId(NOW);
  assert.equal(storage.getItem("coere_vid"), null);
});

test("withdrawing deletes the visitor id at once", () => {
  grant(true);
  visitorId(NOW);
  storage.map.set("coere_vid", "x");
  forgetVisitor();
  assert.equal(storage.getItem("site.vid"), null);
  assert.equal(storage.getItem("coere_vid"), null);
});

test("blocked storage never throws into the page", () => {
  grant(true);
  define("localStorage", {
    getItem() {
      throw new Error("blocked");
    },
    setItem() {
      throw new Error("blocked");
    },
    removeItem() {
      throw new Error("blocked");
    },
  });
  assert.ok(visitorId(NOW));
  forgetVisitor();
});
