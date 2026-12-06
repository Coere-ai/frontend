import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { flatten, keyIntent, move, place, startIndex, typeahead, type SelectItem, type SelectOption } from "./select-core";

const plans: SelectOption[] = [
  { value: "free", label: "Free" },
  { value: "ultra", label: "Ultra", disabled: true },
  { value: "premium", label: "Premium" },
  { value: "pro", label: "Pro" },
  { value: "team", label: "Team" },
];

const closed = (value?: string) => ({ open: false, active: -1, value });
const at = (active: number, extra: object = {}) => ({ open: true, active, value: "free", ...extra });

describe("Select keys, closed", () => {
  it("opens on Enter, Space and both arrows at the picked option", () => {
    for (const key of ["Enter", " ", "ArrowDown", "ArrowUp"]) assert.deepEqual(keyIntent(key, plans, closed("pro")), { kind: "open", to: 3 }, key);
  });

  it("opens at the first option that can be picked when nothing is picked", () => {
    assert.deepEqual(keyIntent("ArrowDown", plans, closed(undefined)), { kind: "open", to: 0 });
    const firstOff = [{ value: "a", label: "A", disabled: true }, ...plans];
    assert.deepEqual(keyIntent("Enter", firstOff, closed("a")), { kind: "open", to: 1 });
  });

  it("opens at either end on Home and End", () => {
    assert.deepEqual(keyIntent("Home", plans, closed("pro")), { kind: "open", to: 0 });
    assert.deepEqual(keyIntent("End", plans, closed("free")), { kind: "open", to: 4 });
  });

  it("starts type ahead on a letter and ignores Tab, Escape and shortcuts", () => {
    assert.deepEqual(keyIntent("p", plans, closed("free")), { kind: "type", char: "p" });
    assert.deepEqual(keyIntent("Tab", plans, closed("free")), { kind: "none" });
    assert.deepEqual(keyIntent("Escape", plans, closed("free")), { kind: "none" });
    assert.deepEqual(keyIntent("a", plans, { ...closed("free"), metaKey: true }), { kind: "none" });
  });
});

describe("Select keys, open", () => {
  it("moves with the arrows over disabled options and stops at the ends", () => {
    assert.deepEqual(keyIntent("ArrowDown", plans, at(0)), { kind: "move", to: 2 });
    assert.deepEqual(keyIntent("ArrowUp", plans, at(2)), { kind: "move", to: 0 });
    assert.deepEqual(keyIntent("ArrowDown", plans, at(4)), { kind: "move", to: 4 });
    assert.deepEqual(keyIntent("ArrowUp", plans, at(0)), { kind: "move", to: 0 });
  });

  it("goes to either end on Home and End, and ten at a time on Page keys", () => {
    assert.deepEqual(keyIntent("Home", plans, at(3)), { kind: "move", to: 0 });
    assert.deepEqual(keyIntent("End", plans, at(0)), { kind: "move", to: 4 });
    assert.deepEqual(keyIntent("PageDown", plans, at(0)), { kind: "move", to: 4 });
    assert.deepEqual(keyIntent("PageUp", plans, at(4)), { kind: "move", to: 0 });
  });

  it("picks the lit option on Enter and Space, or on Alt with an arrow", () => {
    assert.deepEqual(keyIntent("Enter", plans, at(3)), { kind: "pick", index: 3 });
    assert.deepEqual(keyIntent(" ", plans, at(3)), { kind: "pick", index: 3 });
    assert.deepEqual(keyIntent("ArrowUp", plans, at(3, { altKey: true })), { kind: "pick", index: 3 });
  });

  it("reads Space as a letter while a type ahead is under way", () => {
    assert.deepEqual(keyIntent(" ", plans, at(3, { typing: true })), { kind: "type", char: " " });
  });

  it("closes on Escape and leaves on Tab", () => {
    assert.deepEqual(keyIntent("Escape", plans, at(2)), { kind: "close" });
    assert.deepEqual(keyIntent("Tab", plans, at(2)), { kind: "leave" });
  });
});

describe("Select type ahead", () => {
  it("finds the next option starting with the letters, past disabled ones", () => {
    assert.equal(typeahead(plans, "pr", 0), 2);
    assert.equal(typeahead(plans, "pro", 0), 3);
    assert.equal(typeahead(plans, "t", 0), 4);
    assert.equal(typeahead(plans, "PREM", 4), 2);
    assert.equal(typeahead(plans, "x", 0), -1);
  });

  it("steps through options with the same first letter when one letter repeats", () => {
    assert.equal(typeahead(plans, "p", 0), 2);
    assert.equal(typeahead(plans, "pp", 2), 3);
    assert.equal(typeahead(plans, "ppp", 3), 2);
  });
});

describe("Select options", () => {
  it("opens groups into one list in the order they show", () => {
    const items: SelectItem[] = [{ value: "all", label: "All" }, { label: "Plans", options: plans.slice(0, 2) }];
    assert.deepEqual(flatten(items).map((o) => o.value), ["all", "free", "ultra"]);
  });

  it("starts at the picked option unless it is disabled", () => {
    assert.equal(startIndex(plans, "premium"), 2);
    assert.equal(startIndex(plans, "ultra"), 0);
    assert.equal(startIndex(plans, "nothing"), 0);
  });

  it("moves from nowhere to either end", () => {
    assert.equal(move(plans, -1, 1), 0);
    assert.equal(move(plans, -1, -1), 4);
  });
});

describe("Select placement", () => {
  const screen = { width: 390, height: 800 };

  it("opens below with room, as wide as the field at least", () => {
    const p = place({ top: 100, bottom: 148, left: 16, width: 358 }, screen, 200);
    assert.equal(p.side, "below");
    assert.equal(p.offset, 154);
    assert.equal(p.minWidth, 358);
    assert.ok(p.maxHeight >= 200);
  });

  it("opens above near the foot of the screen and keeps within it", () => {
    const p = place({ top: 700, bottom: 748, left: 16, width: 358 }, screen, 300);
    assert.equal(p.side, "above");
    assert.equal(p.offset, 800 - 700 + 6);
    assert.ok(p.maxHeight <= 700 - 14);
  });

  it("never grows past the screen's width or its edges", () => {
    const p = place({ top: 100, bottom: 130, left: 300, width: 600 }, screen, 100);
    assert.equal(p.maxWidth, 374);
    assert.equal(p.minWidth, 374);
    assert.equal(p.left, 8);
  });

  it("scrolls a long list rather than run past 320 pixels", () => {
    const p = place({ top: 10, bottom: 40, left: 10, width: 200 }, { width: 1440, height: 2000 }, 5000);
    assert.equal(p.maxHeight, 320);
  });
});
