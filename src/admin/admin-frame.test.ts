import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

// The admin frame (sidebar, top bar, tools) is drawn once, by the admin
// layout, so it stays mounted across admin pages and the sidebar keeps its
// scroll. A page that draws its own frame would remount it on every visit.

const ADMIN = join(process.cwd(), "src/app/(app)/admin");

function pages(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return pages(path);
    return name === "page.tsx" ? [path] : [];
  });
}

test("the admin layout draws the frame, signed in only", () => {
  const src = readFileSync(join(ADMIN, "layout.tsx"), "utf8");
  assert.match(src, /import \{ AdminFrame \} from "@\/admin\/admin-shell"/);
  assert.match(src, /signedIn \? <AdminFrame>\{children\}<\/AdminFrame> : children/);
});

test("no page draws a frame of its own", () => {
  const found = pages(ADMIN);
  assert.ok(found.length > 15);
  for (const p of found) assert.doesNotMatch(readFileSync(p, "utf8"), /AdminFrame/, p);
});

test("AdminShell, which pages still wrap themselves in, only passes the page through", () => {
  const src = readFileSync(join(process.cwd(), "src/admin/admin-shell.tsx"), "utf8");
  assert.match(src, /export function AdminShell\(\{ children \}: \{ children: React\.ReactNode \}\) \{\n  return <>\{children\}<\/>;\n\}/);
});
