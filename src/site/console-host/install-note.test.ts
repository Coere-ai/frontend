import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { DownloadCoere, InstallNote } from "./install-note";

const note = (page: "onboarding") => renderToStaticMarkup(createElement(InstallNote, { page }));

describe("InstallNote", () => {
  it("tells a person at /dashboard to download Coere, with the store and a reload", () => {
    const html = renderToStaticMarkup(createElement(DownloadCoere, { storeHref: "https://chromewebstore.google.com/detail/coere", reload: "/dashboard/memory" }));
    assert.match(html, /<h1[^>]*>Download Coere<\/h1>/);
    assert.match(html, /href="https:\/\/chromewebstore.google.com\/detail\/coere"/);
    assert.match(html, /Already installed\?/);
    assert.match(html, /href="\/dashboard\/memory"[^>]*>Reload/);
    assert.doesNotMatch(html, /—|please/i);
  });

  it("tells a person at /welcome that setup goes on in Coere, not about a dashboard", () => {
    const html = note("onboarding");
    assert.match(html, /Finish setting up in Coere/);
    assert.doesNotMatch(html, /dashboard/i);
    assert.match(html, /href="\/install"/);
    assert.match(html, /href="\/account"/);
  });
});
