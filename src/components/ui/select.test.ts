import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { Select, type SelectProps } from "./select";

const options = [
  { value: "premium", label: "Coere Premium" },
  { value: "ultra", label: "Ultra" },
];

const html = (props: Partial<SelectProps>) => renderToStaticMarkup(createElement(Select, { options, ...props }));

/** The name and value pairs a form would send from this markup: what FormData reads off its named inputs. */
function formData(markup: string): Array<[string, string]> {
  return [...markup.matchAll(/<input\b([^>]*)>/g)]
    .map((m) => m[1])
    .filter((attrs) => !/\sdisabled=""/.test(attrs))
    .flatMap((attrs) => {
      const name = /\sname="([^"]*)"/.exec(attrs)?.[1];
      return name === undefined ? [] : [[name, /\svalue="([^"]*)"/.exec(attrs)?.[1] ?? ""] as [string, string]];
    });
}

const fieldText = (markup: string) => /<button[^>]*>.*?<span[^>]*>(.*?)<\/span>/.exec(markup)?.[1];

describe("Select in a form", () => {
  it("sends its default value under its name, as a native select does", () => {
    assert.deepEqual(formData(html({ name: "plan", defaultValue: "ultra" })), [["plan", "ultra"]]);
  });

  it("sends the first option when nothing is given, as a native select does", () => {
    assert.deepEqual(formData(html({ name: "plan" })), [["plan", "premium"]]);
  });

  it("sends the first option for a default no option has, as a native select does", () => {
    assert.deepEqual(formData(html({ name: "plan", defaultValue: "team" })), [["plan", "premium"]]);
  });

  it("sends nothing picked as empty while a placeholder shows", () => {
    const markup = html({ name: "plan", placeholder: "Pick a plan" });
    assert.deepEqual(formData(markup), [["plan", ""]]);
    assert.equal(fieldText(markup), "Pick a plan");
  });

  it("is left out of the form while disabled, as a disabled select is", () => {
    const markup = html({ name: "plan", disabled: true });
    assert.deepEqual(formData(markup), []);
    assert.match(markup, /<button[^>]*disabled=""/);
  });

  it("keeps required to a field the browser checks, not a hidden one", () => {
    const markup = html({ name: "plan", required: true, placeholder: "Pick a plan" });
    const input = /<input\b[^>]*name="plan"[^>]*>/.exec(markup)?.[0] ?? "";
    assert.match(input, /\srequired=""/);
    assert.doesNotMatch(input, /type="hidden"/);
    assert.match(markup, /aria-required="true"/);
    assert.deepEqual(formData(markup), [["plan", ""]]);
  });

  it("draws the error state when asked", () => {
    assert.match(html({ invalid: true }), /aria-invalid="true"/);
  });
});

describe("Select, controlled", () => {
  it("shows and sends the value it is given, not its default", () => {
    const markup = html({ name: "plan", value: "ultra", defaultValue: "premium" });
    assert.equal(fieldText(markup), "Ultra");
    assert.deepEqual(formData(markup), [["plan", "ultra"]]);
  });

  it("shows the placeholder for a value no option has", () => {
    assert.equal(fieldText(html({ value: "", placeholder: "Any" })), "Any");
  });
});

describe("Select for a screen reader", () => {
  it("is a closed combobox that opens a listbox, named by its label's id", () => {
    const markup = html({ id: "inv-plan", "aria-describedby": "inv-plan-hint" });
    assert.match(markup, /<button[^>]*type="button"[^>]*id="inv-plan"[^>]*role="combobox"[^>]*aria-haspopup="listbox"[^>]*aria-expanded="false"/);
    assert.match(markup, /aria-describedby="inv-plan-hint"/);
    assert.doesNotMatch(markup, /aria-activedescendant/);
  });

  it("takes a name of its own where no label points at it", () => {
    assert.match(html({ "aria-label": "Role" }), /aria-label="Role"/);
  });
});

/** Every .tsx file under a folder. */
function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? sources(path) : path.endsWith(".tsx") ? [path] : [];
  });
}

describe("Select everywhere", () => {
  it("leaves no browser select on the site or in the admin panel", () => {
    const src = join(import.meta.dirname, "../..");
    const native = sources(src).filter((path) => /<select[\s>]/.test(readFileSync(path, "utf8")));
    assert.deepEqual(native.map((path) => path.slice(src.length + 1)), []);
  });
});
