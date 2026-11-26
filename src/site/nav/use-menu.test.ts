import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { closeWhenWide, menuPress, panelTabExit, WIDE_LAYOUT } from "./use-menu";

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

/** A MediaQueryList the test can widen by hand. */
function fakeMedia(matches: boolean) {
  const listeners = new Set<(event: { matches: boolean }) => void>();
  return {
    matches,
    addEventListener: (_type: string, listener: (event: { matches: boolean }) => void) => listeners.add(listener),
    removeEventListener: (_type: string, listener: (event: { matches: boolean }) => void) => listeners.delete(listener),
    change(next: boolean) {
      this.matches = next;
      for (const listener of listeners) listener({ matches: next });
    },
    listeners,
  };
}

describe("closeWhenWide", () => {
  it("closes the phone menu when an iPad turns to landscape or a window widens to lg", () => {
    const media = fakeMedia(false);
    let closed = 0;
    closeWhenWide(media as unknown as MediaQueryList, () => closed++);
    assert.equal(closed, 0);
    media.change(false);
    assert.equal(closed, 0);
    media.change(true);
    assert.equal(closed, 1);
  });

  it("closes it at once when the window is already wide", () => {
    let closed = 0;
    closeWhenWide(fakeMedia(true) as unknown as MediaQueryList, () => closed++);
    assert.equal(closed, 1);
  });

  it("stops listening once the menu has closed", () => {
    const media = fakeMedia(false);
    const stop = closeWhenWide(media as unknown as MediaQueryList, () => {});
    assert.equal(media.listeners.size, 1);
    stop();
    assert.equal(media.listeners.size, 0);
  });

  it("watches the width where the bar's tabs show and the phone menu hides", () => {
    assert.equal(WIDE_LAYOUT, "(min-width: 64rem)");
  });
});

describe("menuPress", () => {
  it("keeps open the menu a hover has just opened when the pointer then clicks the chevron", () => {
    assert.equal(menuPress("products", "products", true, true), "keep");
  });

  it("closes a menu on a second click once a click opened or kept it", () => {
    assert.equal(menuPress("products", "products", false, true), "close");
  });

  it("opens a closed menu on a click without moving focus into it", () => {
    assert.equal(menuPress(null, "products", false, true), "open");
    assert.equal(menuPress("blog", "products", false, true), "open");
  });

  it("toggles from the keyboard, moving focus in as it opens", () => {
    assert.equal(menuPress(null, "products", false, false), "open-into");
    assert.equal(menuPress("products", "products", true, false), "close");
    assert.equal(menuPress("products", "products", false, false), "close");
  });
});
