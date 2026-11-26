import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { I18nProvider } from "@/site/i18n/client";
import { en } from "@/site/i18n/messages/en";

import { ContactDialog } from "./contact-dialog";

describe("ContactDialog", () => {
  it("loads its mail service logos lazily, so no page preloads them in its head", () => {
    const html = renderToStaticMarkup(
      createElement(I18nProvider, { locale: "en", messages: { chrome: en.chrome } } as ComponentProps<typeof I18nProvider>, createElement(ContactDialog, { open: false, subject: "", opener: null, onClose: () => {} })),
    );
    const images = html.match(/<img [^>]*>/g) ?? [];
    assert.ok(images.length >= 3, "the three mail services each show a logo");
    for (const img of images) assert.match(img, /loading="lazy"/);
  });
});
