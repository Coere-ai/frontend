import assert from "node:assert/strict";
import { test } from "node:test";

import { comboLabel, isMacPlatform, isTypingTarget, toolForCombo, toolForKey, type KeyLike } from "./hotkeys";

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

test("/ opens Spotlight and a the assistant, as single keys", () => {
  assert.equal(toolForKey(key("/"), body, false), "spotlight");
  assert.equal(toolForKey(key("a"), body, false), "assistant");
  assert.equal(toolForKey(key("a"), { tagName: "TEXTAREA" }, false), null);
});

test("Cmd+I and Cmd+U on a Mac, Ctrl+I and Ctrl+U elsewhere", () => {
  assert.equal(toolForCombo(key("i", { metaKey: true, code: "KeyI" }), body, false, true), "spotlight");
  assert.equal(toolForCombo(key("u", { metaKey: true, code: "KeyU" }), body, false, true), "assistant");
  assert.equal(toolForCombo(key("i", { ctrlKey: true, code: "KeyI" }), body, false, false), "spotlight");
  assert.equal(toolForCombo(key("u", { ctrlKey: true, code: "KeyU" }), body, false, false), "assistant");
  // The other platform's key does nothing, so Ctrl+U on a Mac stays the browser's.
  assert.equal(toolForCombo(key("u", { ctrlKey: true, code: "KeyU" }), body, false, true), null);
  assert.equal(toolForCombo(key("u", { metaKey: true, code: "KeyU" }), body, false, false), null);
  // A layout that types another letter on the I key still opens Spotlight.
  assert.equal(toolForCombo(key("ш", { ctrlKey: true, code: "KeyI" }), body, false, false), "spotlight");
});

test("the combinations never fire with Shift or Alt, held, while typing, or over a dialog", () => {
  const cmdI = (over: Partial<KeyLike> = {}) => key("i", { metaKey: true, code: "KeyI", ...over });
  assert.equal(toolForCombo(cmdI({ shiftKey: true }), body, false, true), null);
  assert.equal(toolForCombo(cmdI({ altKey: true }), body, false, true), null);
  assert.equal(toolForCombo(cmdI({ repeat: true }), body, false, true), null);
  assert.equal(toolForCombo(cmdI(), { tagName: "INPUT" }, false, true), null);
  assert.equal(toolForCombo(cmdI(), body, true, true), null);
  assert.equal(toolForCombo(key("k", { metaKey: true, code: "KeyK" }), body, false, true), null);
});

test("the platform and the way a combination is written", () => {
  assert.equal(isMacPlatform("MacIntel"), true);
  assert.equal(isMacPlatform("Win32"), false);
  assert.equal(isMacPlatform("Linux x86_64"), false);
  assert.equal(comboLabel("I", true), "⌘ I");
  assert.equal(comboLabel("U", false), "Ctrl U");
});
