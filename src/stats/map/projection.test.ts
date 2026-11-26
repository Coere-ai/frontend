import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";

import { MAP_H, MAP_W, project } from "./projection";

const source = (path: string) => readFileSync(join(import.meta.dirname, path), "utf8");
/** The modules a file imports when it loads, not those it loads later with import(). */
const staticImports = (text: string) => [...text.matchAll(/^import\s[^;]*?from\s+"([^"]+)"/gm)].filter((m) => !/^import\s+type\s/.test(m[0])).map((m) => m[1]);

describe("projection", () => {
  it("puts the drawn area's corners at the map's corners", () => {
    const nw = project(83.600842, -169.110266);
    const se = project(-58.508473, 190.486279);
    assert.ok(Math.abs(nw.x) < 1e-9 && Math.abs(nw.y) < 1e-9);
    assert.ok(Math.abs(se.x - MAP_W) < 1e-9 && Math.abs(se.y - MAP_H) < 1e-9);
  });

  it("keeps a visitor placed at a pole on the map", () => {
    const pole = project(90, 0);
    assert.ok(Number.isFinite(pole.y) && pole.y < 0);
  });
});

describe("the analytics panel's first load", () => {
  it("leaves the country shapes to the map, which loads on its own after the panel", () => {
    for (const file of ["use-map-points.ts", "use-map-view.ts", "../panel/geo-section.tsx"]) {
      const imports = staticImports(source(file));
      assert.ok(!imports.some((path) => /world-shapes|world-map/.test(path)), `${file} imports ${imports.join(", ")}`);
    }
  });
});
