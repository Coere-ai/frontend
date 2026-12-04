import assert from "node:assert/strict";
import { test } from "node:test";

import { BATCH_MAX, consoleText, FLUSH_MS, fromAnotherExtension, installReporter, KEY_MAX, LOAD_MAX, MINUTE_MAX } from "./reporter";

/** A page with its listeners, console, clock and timers in the test's hands. */
function fakePage(path = "/pricing") {
  const listeners = new Map<string, Array<(e: unknown) => void>>();
  const logged: unknown[][] = [];
  const sent: Array<{ page: string; app: string | null; events: Array<{ kind: string; message: string; stack: string | null; repeats: number; page: string }> }> = [];
  const timers: Array<() => void> = [];
  let clock = 1_000_000;
  const scope = {
    addEventListener: (type: string, fn: (e: unknown) => void) => listeners.set(type, [...(listeners.get(type) ?? []), fn]),
    console: { error: (...a: unknown[]) => logged.push(a), warn: (...a: unknown[]) => logged.push(a) } as Pick<Console, "error" | "warn">,
  };
  let page = path;
  const r = installReporter({
    scope,
    source: "site",
    page: () => page,
    app: "a1b2c3d",
    send: (body) => {
      sent.push(JSON.parse(body));
      return true;
    },
    now: () => clock,
    setTimer: (fn, ms) => {
      assert.equal(ms, FLUSH_MS);
      timers.push(fn);
      return timers.length;
    },
  });
  return {
    r,
    scope,
    logged,
    sent,
    fire: (type: string, e: unknown) => listeners.get(type)?.forEach((fn) => fn(e)),
    tick: () => timers.splice(0).forEach((fn) => fn()),
    advance: (ms: number) => (clock += ms),
    go: (p: string) => (page = p),
  };
}

test("an uncaught error is scrubbed and sent once the timer runs", () => {
  const p = fakePage();
  const err = new TypeError("no account for maya@fernhill.example");
  p.fire("error", { error: err, message: err.message });
  assert.equal(p.sent.length, 0);
  p.tick();
  assert.equal(p.sent.length, 1);
  const [e] = p.sent[0]!.events;
  assert.equal(e!.kind, "error");
  assert.equal(e!.message, "TypeError: no account for <email>");
  assert.equal(p.sent[0]!.page, "/pricing");
  assert.equal(p.sent[0]!.app, "a1b2c3d");
});

test("a rejection and console calls are heard, and the console still prints", () => {
  const p = fakePage();
  p.fire("unhandledrejection", { reason: new Error("load failed") });
  p.scope.console.error("Failed %s for %o", "save", { secret: "x" });
  p.scope.console.warn("Deprecated thing");
  p.tick();
  assert.deepEqual(p.sent[0]!.events.map((e) => [e.kind, e.message]), [["rejection", "Error: load failed"], ["error", "Failed save for <object>"], ["warning", "Deprecated thing"]]);
  assert.equal(p.logged.length, 2);
});

test("repeats of one fault fold into one event", () => {
  const p = fakePage();
  for (let i = 0; i < 4; i++) p.scope.console.error(`Index ${i} out of range`);
  p.tick();
  assert.equal(p.sent[0]!.events.length, 1);
  assert.equal(p.sent[0]!.events[0]!.repeats, 4);
});

test("a full batch goes at once, and the page hiding sends what waits", () => {
  const p = fakePage();
  for (let i = 0; i < BATCH_MAX; i++) p.scope.console.error(`Fault number ${"x".repeat(i)}`);
  assert.equal(p.sent.length, 1);
  assert.equal(p.sent[0]!.events.length, BATCH_MAX);
  p.scope.console.warn("one more");
  p.fire("pagehide", {});
  assert.equal(p.sent.length, 2);
});

test("one fault is sent at most a few times a page load", () => {
  const p = fakePage();
  for (let i = 0; i < KEY_MAX + 3; i++) {
    p.scope.console.error("Same fault");
    p.tick();
    p.advance(61_000);
  }
  assert.equal(p.sent.length, KEY_MAX);
});

test("the minute and the page load are capped", () => {
  const p = fakePage();
  const distinct = (n: number, tag: string) => {
    for (let i = 0; i < n; i++) p.scope.console.error(`${tag} fault ${"y".repeat(i)}`);
  };
  distinct(MINUTE_MAX + 15, "a");
  p.tick();
  const inMinute = p.sent.reduce((s, b) => s + b.events.length, 0);
  assert.equal(inMinute, MINUTE_MAX);
  for (let round = 0; round < 10; round++) {
    p.advance(61_000);
    distinct(BATCH_MAX, `r${round}`);
    p.tick();
  }
  assert.equal(p.sent.reduce((s, b) => s + b.events.length, 0), LOAD_MAX);
});

test("a resource that failed to load and another extension's error are not recorded", () => {
  const p = fakePage();
  p.fire("error", { target: {}, message: "" });
  p.fire("error", { message: "Uncaught Error: boom", filename: "chrome-extension://abcdefghijklmnopabcdefghijklmnop/content.js", lineno: 1, colno: 2 });
  const foreign = new Error("theirs");
  foreign.stack = "Error: theirs\n    at x (chrome-extension://abcdefghijklmnopabcdefghijklmnop/inject.js:1:1)";
  p.fire("unhandledrejection", { reason: foreign });
  p.tick();
  assert.equal(p.sent.length, 0);
});

test("each event carries the page it happened on, scrubbed", () => {
  const p = fakePage("/r/x7Kp2mQ9vT4wZ1");
  p.scope.console.warn("first");
  p.go("/pricing");
  p.scope.console.warn("second");
  p.tick();
  assert.deepEqual(p.sent[0]!.events.map((e) => e.page), ["/r/:id", "/pricing"]);
});

test("a send that throws never reaches the page", () => {
  const scope = { addEventListener: () => {}, console: { error: () => {}, warn: () => {} } as Pick<Console, "error" | "warn"> };
  const r = installReporter({ scope, source: "site", page: () => "/", app: null, send: () => { throw new Error("offline"); }, setTimer: () => 0 });
  r.note("error", "x", null);
  assert.doesNotThrow(() => r.flush());
});

test("console words fill placeholders and never print an object", () => {
  assert.equal(consoleText(["%cStyled %s", "color:red", "word"]), "Styled word");
  assert.equal(consoleText([{ a: 1 }, "b", 3]), "<object> b 3");
  assert.equal(consoleText([new RangeError("bad")]), "RangeError: bad");
  assert.equal(fromAnotherExtension("at f (https://www.coere.ai/a.js:1:1)"), false);
});
