import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { I18nProvider } from "@/site/i18n/client";
import { en } from "@/site/i18n/messages/en";

import { Hero } from "./hero";

const html = () => renderToStaticMarkup(createElement(I18nProvider, { locale: "en", messages: { chrome: en.chrome, home: en.home } } as ComponentProps<typeof I18nProvider>, createElement(Hero)));

describe("Hero first paint", () => {
  it("draws the heading from the server HTML, never hidden until scripts run", () => {
    const page = html();
    const h1 = page.indexOf("<h1");
    assert.ok(h1 > 0);
    // No inline style that hides the heading or a wrapper round it before hydration.
    assert.doesNotMatch(page.slice(0, h1), /opacity:\s*0/);
    // The rise is plain CSS, which the site's reduced motion rule stills.
    assert.match(page.slice(0, h1), /motion-safe:animate-\[coere-rise[^"]*backwards\]/);
  });
});
