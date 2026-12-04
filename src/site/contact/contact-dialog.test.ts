import assert from "node:assert/strict";
import { createRequire, register } from "node:module";
import { before, describe, it } from "node:test";
import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { I18nProvider } from "@/site/i18n/client";
import { en } from "@/site/i18n/messages/en";

// The form imports its server action, which the browser reaches by
// reference; here `server-only` loads as an empty module, as it does in the
// other tests that render a part that names a server action.
const local = createRequire(`${process.cwd()}/package.json`);
const serverOnly = local.resolve("server-only");
local.cache[serverOnly] = { id: serverOnly, filename: serverOnly, loaded: true, exports: {} } as NodeJS.Module;
register(`data:text/javascript,${encodeURIComponent(`export async function resolve(s, c, next) { if (s === "server-only") return { url: "data:text/javascript,", shortCircuit: true }; return next(s, c); }`)}`);

let ContactDialog: typeof import("./contact-dialog").ContactDialog;
before(async () => {
  ({ ContactDialog } = await import("./contact-dialog"));
});

const render = (open: boolean) =>
  renderToStaticMarkup(
    createElement(I18nProvider, { locale: "en", messages: { chrome: en.chrome } } as ComponentProps<typeof I18nProvider>, createElement(ContactDialog, { open, subject: "", opener: null, onClose: () => {} })),
  );

describe("ContactDialog", () => {
  it("draws no form while closed, so a page that never opens it asks the server nothing", () => {
    const html = render(false);
    assert.doesNotMatch(html, /<form/);
    assert.match(html, /Or write to us at/);
  });

  it("draws the form, with its honeypot and its signed time, while open", () => {
    const html = render(true);
    assert.match(html, /<form/);
    assert.match(html, /name="website"/);
    assert.match(html, /name="started"/);
    for (const field of ["name", "email", "company", "topic", "message"]) assert.match(html, new RegExp(`name="${field}"`), field);
    assert.doesNotMatch(html, /<select/);
  });
});
