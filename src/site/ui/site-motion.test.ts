import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { MotionConfigContext } from "motion/react";
import { createElement, useContext } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import nextConfig from "../../../next.config";

import { SiteMotion } from "./site-motion";

function Probe() {
  return createElement("span", null, useContext(MotionConfigContext).reducedMotion);
}

/** Every .tsx file under a folder. */
function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? sources(path) : path.endsWith(".tsx") ? [path] : [];
  });
}

describe("SiteMotion", () => {
  it("follows the visitor's reduced motion setting in every animation on the site", () => {
    assert.equal(renderToStaticMarkup(createElement(SiteMotion, null, createElement(Probe))), "<span>user</span>");
  });

  it("leaves no full motion component under the site layout, which the strict LazyMotion would refuse", () => {
    const site = join(import.meta.dirname, "..");
    const full = sources(site).filter((path) => /\bmotion\.[a-z]+\b/.test(readFileSync(path, "utf8").replace(/\/\/.*$|\/\*[\s\S]*?\*\//gm, "")));
    assert.deepEqual(full.map((path) => path.slice(site.length + 1)), []);
  });

  it("bundles framer-motion's own entry, whose re-exports drop the full motion component", () => {
    assert.equal((nextConfig.turbopack?.resolveAlias as Record<string, string> | undefined)?.["motion/react"], "framer-motion");
    const read = (name: string) => JSON.parse(readFileSync(join(import.meta.dirname, "../../../node_modules", name, "package.json"), "utf8"));
    // The alias swaps the entry, not the code: motion/react is this very framer-motion re-exported.
    assert.equal(read("motion").dependencies["framer-motion"].replace(/^\D*/, ""), read("framer-motion").version);
  });
});
