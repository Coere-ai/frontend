import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { InstallNote } from "./install-note";

const note = (page: "console" | "onboarding") => renderToStaticMarkup(createElement(InstallNote, { page }));

describe("InstallNote", () => {
  it("tells a person at /dashboard that the dashboard is in Coere", () => {
    const html = note("console");
    assert.match(html, /Your dashboard is in Coere/);
    assert.match(html, /href="\/install"/);
    assert.match(html, /href="\/account"/);
  });

  it("tells a person at /welcome that setup goes on in Coere, not about a dashboard", () => {
    const html = note("onboarding");
    assert.match(html, /Finish setting up in Coere/);
    assert.doesNotMatch(html, /dashboard/i);
    assert.match(html, /href="\/install"/);
    assert.match(html, /href="\/account"/);
  });
});
