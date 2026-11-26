import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";

import { products } from "@/site/content/products";

const src = join(import.meta.dirname, "..", "..");
const pages = { connect: "connect-page", solutions: "solutions-page", forge: "forge-page", agents: "agents-page" } as const;
const imports = (path: string) => [...readFileSync(path, "utf8").matchAll(/from\s+"([^"]+)"/g)].map((m) => m[1]);

describe("product routes", () => {
  it("gives every product a route of its own", () => {
    for (const { slug } of products) assert.ok(existsSync(join(src, "app/[lang]/(site)/products", slug, "page.tsx")), slug);
    assert.ok(!existsSync(join(src, "app/[lang]/(site)/products/[slug]/page.tsx")), "one route for all four ships every product's art to each");
  });

  it("loads only its own product's page, so each ships only its own art", () => {
    for (const [slug, page] of Object.entries(pages)) {
      const own = imports(join(src, "app/[lang]/(site)/products", slug, "page.tsx")).filter((path) => Object.values(pages).some((p) => path.endsWith(`/${p}`)));
      assert.deepEqual(own, [`@/site/products/${page}`], slug);
    }
    const shared = imports(join(import.meta.dirname, "product-page.tsx"));
    assert.ok(!shared.some((path) => Object.values(pages).some((p) => path.endsWith(p))), shared.join(", "));
  });

  it("keeps Forge's art out of the module Connect's page loads", () => {
    assert.ok(!imports(join(import.meta.dirname, "backdrops.tsx")).some((path) => /GradientAscii/.test(path)));
  });
});
