// Draws the email image bank in public/email (src/lib/email/campaign/images.ts
// lists them): each picture drawn as HTML in Chromium at twice its size, then
// squeezed to a small palette PNG with sharp. Nothing here runs on the site.
//
//   node scripts/email-images/make.mjs --src <folder>
//
// <folder> holds the three source files the pictures are drawn from:
//   cori.svg               Cori as coere-v2's packages/ui draws it, happy
//   cori.css               Cori's styles from the same package
//   Geist-Variable.woff2   Geist, the site's typeface
// Playwright with Chromium must be on the module path (PLAYWRIGHT_BROWSERS_PATH
// set where the browsers are). The wordmark and the mark are read from
// src/components/logo.tsx, so they match the site exactly.

import { createRequire } from "node:module";
import { mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const OUT = join(ROOT, "public/email");
const require = createRequire(join(ROOT, "package.json"));

const arg = (name) => {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const SRC = arg("--src");
if (!SRC) throw new Error("usage: node scripts/email-images/make.mjs --src <folder with cori.svg, cori.css, Geist-Variable.woff2>");

const logo = readFileSync(join(ROOT, "src/components/logo.tsx"), "utf8");
const constant = (name) => new RegExp(`export const ${name} = "([^"]+)"`).exec(logo)?.[1] ?? "";
const LETTERS = constant("WORDMARK_LETTERS");
const DOT = constant("WORDMARK_DOT");
const BLADE = constant("LOGO_BLADE");
if (!LETTERS || !DOT || !BLADE) throw new Error("could not read the logo from src/components/logo.tsx");

const CROP = { x: 133, y: 124, w: 1020, h: 260 };
const wordmark = (h, ink) => {
  const w = Math.round((h * CROP.w) / CROP.h);
  return `<svg width="${w}" height="${h}" viewBox="${CROP.x} ${CROP.y} ${CROP.w} ${CROP.h}" style="display:block"><path d="${LETTERS}" fill="${ink}"/><path d="${DOT}" fill="#5267f7"/></svg>`;
};
const mark = (size, color) =>
  `<svg width="${size}" height="${size}" viewBox="42 42 428 428" fill="${color}" style="display:block"><path d="${BLADE}"/><path d="${BLADE}" transform="rotate(180 256 256)"/></svg>`;

const font = readFileSync(join(SRC, "Geist-Variable.woff2")).toString("base64");
const cori = readFileSync(join(SRC, "cori.svg"), "utf8");
const coriCss = readFileSync(join(SRC, "cori.css"), "utf8");
const base = `@font-face{font-family:Geist;src:url(data:font/woff2;base64,${font}) format('woff2');font-weight:100 900}
*{box-sizing:border-box}html,body{margin:0;background:transparent}body{font-family:Geist,sans-serif;-webkit-font-smoothing:antialiased;overflow:hidden;position:relative}${coriCss}`;
const coriAt = (size, theme = "dark") => `<div class="coere-cori" data-mood="happy" data-theme="${theme}" style="width:${size}px;height:${size}px">${cori}</div>`;

/** A memory graph like the product's, seeded so every run draws the same. */
function graph(w, h, { cx, cy, r, leaves = 4, seed = 7, line = "#a9b2ff", lineO = 0.34, dot = "#9aa5ff", hub = "#c9cfff", center = "#ffffff" }) {
  let t = seed;
  const rnd = () => (t = (t * 1103515245 + 12345) % 2147483648) / 2147483648;
  let lines = "";
  let dots = "";
  const hubs = 5;
  for (let k = 0; k < hubs; k += 1) {
    const a = -Math.PI / 2 + (k / hubs) * Math.PI * 2 + (rnd() - 0.5) * 0.4;
    const hx = cx + Math.cos(a) * r * 0.42;
    const hy = cy + Math.sin(a) * r * 0.42;
    lines += `<line x1="${cx}" y1="${cy}" x2="${hx}" y2="${hy}" stroke-opacity="${lineO * 1.5}"/>`;
    for (let i = 0; i < leaves; i += 1) {
      const b = a + (i - (leaves - 1) / 2) * (0.95 / leaves) * 1.6 + (rnd() - 0.5) * 0.12;
      const d = r * (0.78 + rnd() * 0.22);
      const lx = cx + Math.cos(b) * d;
      const ly = cy + Math.sin(b) * d;
      lines += `<line x1="${hx}" y1="${hy}" x2="${lx}" y2="${ly}"/>`;
      dots += `<circle cx="${lx}" cy="${ly}" r="${r * 0.03}" fill="${dot}"/>`;
    }
    dots += `<circle cx="${hx}" cy="${hy}" r="${r * 0.045}" fill="${hub}"/>`;
  }
  dots += `<circle cx="${cx}" cy="${cy}" r="${r * 0.07}" fill="${center}"/>`;
  return `<svg width="${w}" height="${h}" style="position:absolute;inset:0"><g stroke="${line}" stroke-opacity="${lineO}" stroke-width="1.2">${lines}</g>${dots}</svg>`;
}

const NAVY = "#1b1e86";
const DEEP = "#11135a";

// [file, css width, css height, html, palette colours]
const pictures = [
  [
    "banner.png",
    600,
    200,
    `<style>${base}body{width:600px;height:200px;background:${NAVY}}
      .row{position:absolute;left:44px;top:0;height:200px;display:flex;align-items:center;gap:14px}</style>
     ${graph(600, 200, { cx: 492, cy: 100, r: 96, seed: 11 })}
     <div class="row">${coriAt(104)}${wordmark(44, "#ffffff")}</div>`,
    96,
  ],
  [
    "banner-premium.png",
    600,
    240,
    `<style>${base}body{width:600px;height:240px;background:${DEEP}}
      .rule{position:absolute;left:0;right:0;bottom:0;height:3px;background:#5267f7}
      .text{position:absolute;left:44px;top:56px}
      .kicker{color:#a9b2ff;font-size:14px;font-weight:520;letter-spacing:.02em}
      h1{margin:10px 0 0;color:#fff;font-size:44px;font-weight:620;letter-spacing:-.025em;line-height:1.05}
      .line{margin-top:12px;color:#c9cfff;font-size:16px;font-weight:420}
      .cori{position:absolute;right:42px;top:44px}</style>
     ${graph(600, 240, { cx: 486, cy: 120, r: 104, seed: 5, lineO: 0.22, dot: "#6f7cf0", hub: "#8f9bff", center: "#c9cfff" })}
     <div class="text"><div class="kicker">Early users program</div><h1>Coere Premium</h1><div class="line">Memory you own, across every AI.</div></div>
     <div class="cori">${coriAt(150)}</div><div class="rule"></div>`,
    128,
  ],
  [
    "banner-light.png",
    600,
    160,
    `<style>${base}body{width:600px;height:160px;background:#f3f4ff}
      .row{position:absolute;left:44px;top:0;height:160px;display:flex;align-items:center}
      .cori{position:absolute;right:56px;top:22px}</style>
     ${graph(600, 160, { cx: 470, cy: 80, r: 62, seed: 3, line: "#9aa5ff", lineO: 0.4, dot: "#b4bcff", hub: "#9aa5ff", center: "#5267f7" })}
     <div class="row">${wordmark(40, "#14110f")}</div><div class="cori">${coriAt(116, "light")}</div>`,
    96,
  ],
  ["logo.png", 64, 64, `<style>${base}body{width:64px;height:64px;display:flex;align-items:center;justify-content:center}</style>${mark(52, "#5267f7")}`, 32],
  [
    "icon-128.png",
    64,
    64,
    `<style>${base}body{width:64px;height:64px}.tile{position:absolute;inset:0;border-radius:14px;background:${NAVY};display:flex;align-items:center;justify-content:center}</style>
     <div class="tile">${mark(38, "#ffffff")}</div>`,
    48,
  ],
  ["wordmark-dark.png", 144, 36, `<style>${base}body{width:144px;height:36px;padding-left:1px}</style>${wordmark(36, "#14110f")}`, 32],
  ["wordmark-white.png", 144, 36, `<style>${base}body{width:144px;height:36px;padding-left:1px}</style>${wordmark(36, "#ffffff")}`, 32],
  ["cori.png", 160, 160, `<style>${base}body{width:160px;height:160px}</style>${coriAt(160)}`, 128],
  [
    "divider.png",
    600,
    16,
    `<style>${base}body{width:600px;height:16px}.l{position:absolute;left:0;right:0;top:7.5px;height:1px;background:#e3e5f3}
      .m{position:absolute;left:276px;width:48px;top:7px;height:2px;border-radius:1px;background:#5267f7}</style><div class="l"></div><div class="m"></div>`,
    16,
  ],
];

const { chromium } = require("playwright");
const sharp = require("sharp");

mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch();

for (const [name, w, h, html, colours] of pictures) {
  const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 2 });
  await page.setContent(`<!doctype html><html><head><meta charset="utf-8"></head><body>${html}</body></html>`);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(200);
  const raw = await page.screenshot({ omitBackground: true, type: "png" });
  await page.close();
  const file = join(OUT, name);
  writeFileSync(file, await sharp(raw).png({ palette: true, colours, quality: 92, effort: 10, compressionLevel: 9 }).toBuffer());

  console.log(`${name}  ${w * 2}x${h * 2}  ${(statSync(file).size / 1024).toFixed(1)} KB`);
}
await browser.close();

