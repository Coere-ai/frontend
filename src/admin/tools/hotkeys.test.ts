import assert from "node:assert/strict";
import { test } from "node:test";

import { isTypingTarget, toolForKey, type KeyLike } from "./hotkeys";

const key = (k: string, over: Partial<KeyLike> = {}): KeyLike => ({ key: k, ctrlKey: false, metaKey: false, altKey: false, ...over });
const body = { tagName: "BODY", closest: () => null };

test("t, s and ? open the terminal, the security panel and the keys", () => {
  assert.equal(toolForKey(key("t"), body, false), "terminal");
  assert.equal(toolForKey(key("T"), body, false), "terminal");
  assert.equal(toolForKey(key("s"), body, false), "security");
  assert.equal(toolForKey(key("?"), body, false), "keys");
  assert.equal(toolForKey(key("x"), body, false), null);
  assert.equal(toolForKey(key("Enter"), body, false), null);
});

test("never while typing in a field, a text area, a select or anything editable", () => {
  for (const el of [{ tagName: "INPUT" }, { tagName: "INPUT", type: "search" }, { tagName: "TEXTAREA" }, { tagName: "SELECT" }, { tagName: "DIV", isContentEditable: true }, { tagName: "SPAN", closest: () => ({}) }]) {
    assert.equal(isTypingTarget(el), true, JSON.stringify(el));
    assert.equal(toolForKey(key("t"), el, false), null);
  }
  for (const el of [{ tagName: "INPUT", type: "checkbox" }, { tagName: "BUTTON" }, { tagName: "A" }, body, null]) {
    assert.equal(isTypingTarget(el), false, JSON.stringify(el));
  }
});

test("never with a modifier, a held key, during composition or with a dialog open", () => {
  assert.equal(toolForKey(key("t", { ctrlKey: true }), body, false), null);
  assert.equal(toolForKey(key("t", { metaKey: true }), body, false), null);
  assert.equal(toolForKey(key("s", { altKey: true }), body, false), null);
  assert.equal(toolForKey(key("t", { repeat: true }), body, false), null);
  assert.equal(toolForKey(key("t", { isComposing: true }), body, false), null);
  assert.equal(toolForKey(key("t", { defaultPrevented: true }), body, false), null);
  assert.equal(toolForKey(key("t"), body, true), null);
});
