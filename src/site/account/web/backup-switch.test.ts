import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { switchLabel, switchQuestion } from "./backup-switch";

describe("switchQuestion", () => {
  it("asks before turning the backup off, since that deletes the copy on coere.ai", () => {
    assert.equal(switchQuestion("sync", true), "Delete the copy of your memory on coere.ai? Coere stops backing it up until you turn the backup on here again.");
  });

  it("asks nothing for a switch that removes no copy", () => {
    assert.equal(switchQuestion("sync", false), null);
    assert.equal(switchQuestion("includeSensitive", true), null);
    assert.equal(switchQuestion("includeSensitive", false), null);
  });
});

describe("switchLabel", () => {
  it("says what the button does, and that it is working while the change is saved", () => {
    assert.equal(switchLabel(true, false), "Turn off");
    assert.equal(switchLabel(false, false), "Turn on");
    assert.equal(switchLabel(true, true), "Turning off");
    assert.equal(switchLabel(false, true), "Turning on");
  });
});
