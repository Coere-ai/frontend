import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { panelTabExit } from "./use-menu";

describe("panelTabExit", () => {
  it("goes on to the next tab past the panel's last link", () => {
    assert.equal(panelTabExit(4, 3, false), "after");
  });

  it("goes back to the tab's own button before the panel's first link", () => {
    assert.equal(panelTabExit(4, 0, true), "opener");
  });

  it("walks the panel's links in between as the page's order has them", () => {
    assert.equal(panelTabExit(4, 1, false), null);
    assert.equal(panelTabExit(4, 2, true), null);
    assert.equal(panelTabExit(4, 0, false), null);
    assert.equal(panelTabExit(4, 3, true), null);
  });

  it("leaves a panel with nothing in it, or focus outside its links", () => {
    assert.equal(panelTabExit(0, -1, false), "after");
    assert.equal(panelTabExit(3, -1, true), "opener");
  });
});
