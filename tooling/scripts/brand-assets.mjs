/**
 * Writes every brand asset from one geometry.
 *
 * Run with `node tooling/scripts/brand-assets.mjs` (add `--check` to fail instead of writing,
 * which is how the test suite proves the checked-in files still match the drawing).
 *
 * Output, all derived from `apps/web/src/components/brand/logoGeometry.ts`:
 *
 *   public/favicon.svg              the tab: the mark on its ink tile, heavy optical weight
 *   public/favicon.ico              16/32/48, for the browsers that still ask for one
 *   public/icon-32.png              the PNG fallback the shell declares
 *   public/icon-192.png             PWA
 *   public/icon-512.png             PWA
 *   public/icon-maskable-512.png    PWA, mark inside the safe zone, plate full bleed
 *   public/apple-touch-icon.png     iOS, which rounds the plate itself
 *   public/og.png                   the 1200×630 card
 *   public/brand/logo-dark.svg      mark on ink, no plate
 *   public/brand/logo-light.svg     mark in ink, no plate
 *   public/brand/logo-mono.svg      currentColor
 *   public/brand/icon.svg           the app icon, plate with radius
 *   public/brand/icon-maskable.svg  the same, padded for a maskable crop
 *   public/brand/avatar.svg         a tight square for social profiles
 *   public/brand/word-*.svg         the drawn word, on ink and on paper
 *   public/brand/logo-animated.svg  the entrance, as a standalone SVG
 *
 * `og.png` is the one file a canvas cannot produce honestly (it needs type), so it is drawn
 * in a headless browser with the site's own typefaces. Everything else is byte-reproducible.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  LOGO_COLORS,
  LOGO_POINTER,
  LOGO_QUARTERS,
  LOGO_VIEWBOX,
  logoSvg,
  WORD_VIEWBOX,
  wordMarkup,
} from "../../apps/web/src/components/brand/logoGeometry.ts";
import { iconPng } from "../../packaging/assets.mjs";
import { encodeIco } from "../../packaging/png.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..");
const out = join(root, "apps", "web", "public");
const check = process.argv.includes("--check");

mkdirSync(join(out, "brand"), { recursive: true });

const written = [];

/** Write a file, or — in `--check` mode — compare it with what is on disk. */
function emit(name, contents) {
  const path = join(out, name);
  const bytes = typeof contents === "string" ? Buffer.from(contents) : contents;
  if (check) {
    const current = existsSync(path) ? readFileSync(path) : null;
    if (!current || !current.equals(bytes)) {
      written.push(name);
    }
    return;
  }
  writeFileSync(path, bytes);
  written.push(name);
}

const paper = LOGO_COLORS.paper;
const ink = LOGO_COLORS.ink;

// ── Static SVGs ────────────────────────────────────────────────────────────────

// The tab: the mark spans most of the plate, so that it holds at 16 px.
emit("favicon.svg", logoSvg({ size: 96, plate: { radius: 0.2, span: 0.875 }, title: "PROOFCORE" }));

// The brand sheet: the drawing without a plate, in both tones and in one colour.
emit("brand/logo-dark.svg", logoSvg({ variant: "default", size: 200, title: "PROOFCORE on ink" }));
emit(
  "brand/logo-light.svg",
  logoSvg({ variant: "onLight", size: 200, title: "PROOFCORE on paper" })
);
emit("brand/logo-mono.svg", logoSvg({ variant: "mono", size: 200, title: "PROOFCORE mono" }));

// The app icon: the plate, drawn at the radius iOS and Android both round to.
emit("brand/icon.svg", logoSvg({ size: 512, plate: {}, title: "PROOFCORE" }));

// The maskable icon: a launcher may crop this to a circle, so the mark keeps to the inner
// 80 % and the plate bleeds to every edge.
emit(
  "brand/icon-maskable.svg",
  logoSvg({ size: 512, plate: { radius: 0, span: 0.54 }, title: "PROOFCORE maskable" })
);

// A tight square, for the places that show a face-sized image.
emit("brand/avatar.svg", logoSvg({ size: 200, plate: {} }));

/** The entrance, as a file: the target, quarter by quarter, then the pointer on its core. */
const animated = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${LOGO_VIEWBOX} ${LOGO_VIEWBOX}" width="200" height="200" fill="${paper}">
  <title>PROOFCORE</title>
  <style>
    path { transform-origin: 120px 120px; }
    @keyframes in { from { opacity: 0; transform: rotate(-40deg) scale(0.9); } }
    @keyframes aim { from { opacity: 0; transform: translate(70px, 70px); } }
    .q { animation: in 460ms cubic-bezier(0.2, 0.8, 0.2, 1) backwards; }
    .q + .q { animation-delay: 70ms; }
    .q + .q + .q { animation-delay: 140ms; }
    .p { animation: aim 420ms cubic-bezier(0.32, 0.72, 0, 1) 340ms backwards; }
    @media (prefers-reduced-motion: reduce) { path { animation: none; } }
  </style>
  ${LOGO_QUARTERS.map((d) => `<path class="q" d="${d}"/>`).join("\n  ")}
  <path class="p" d="${LOGO_POINTER}"/>
</svg>
`;
emit("brand/logo-animated.svg", animated);

// The drawn word, for slides, mail signatures and partners.
for (const [name, tone] of [
  ["dark", paper],
  ["light", ink],
]) {
  emit(
    `brand/word-${name}.svg`,
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${WORD_VIEWBOX}" height="108" fill="${tone}"><title>PROOFCORE</title>${wordMarkup()}</svg>`
  );
}

// ── PNGs ──────────────────────────────────────────────────────────────────────

emit("icon-32.png", iconPng(32));
emit("icon-192.png", iconPng(192));
emit("icon-512.png", iconPng(512));

// Maskable: full bleed, and the mark inside the circle a launcher may cut.
emit("icon-maskable-512.png", iconPng(512, { span: 0.54, radius: 0 }));

// iOS masks the corners itself; handing it a pre-rounded plate would round twice.
emit("apple-touch-icon.png", iconPng(180, { radius: 0 }));

emit("favicon.ico", encodeIco([16, 32, 48].map((size) => ({ size, png: iconPng(size) }))));

// ── The Open Graph card ───────────────────────────────────────────────────────

if (check) {
  // The card needs a browser to lay out type, so `--check` only asserts it exists.
  if (!existsSync(join(out, "og.png"))) written.push("og.png");
} else {
  const { chromium } = await import("@playwright/test");
  const mark = logoSvg({ size: 560, title: null });
  const small = `<svg viewBox="${WORD_VIEWBOX}" height="46" fill="${paper}">${wordMarkup()}</svg>`;
  const font = (file) => readFileSync(join(out, "fonts", file)).toString("base64");
  const page = await chromium.launch().then((browser) => browser.newPage());
  await page.setViewportSize({ width: 1200, height: 630 });
  await page.setContent(`<!doctype html><meta charset="utf-8"><style>
    @font-face { font-family: "Title"; src: url(data:font/woff2;base64,${font("funnel-display-latin-c7d6c1438efb.woff2")}) format("woff2"); font-weight: 300 800; }) format("woff2"); font-weight: 100 800; }
    @font-face { font-family: "Text"; src: url(data:font/woff2;base64,${font("instrument-sans-latin-2ee17598a98d.woff2")}) format("woff2"); font-weight: 400 700; }
    * { margin: 0; box-sizing: border-box; }
    body { width: 1200px; height: 630px; background: ${ink}; color: ${paper}; overflow: hidden;
           font-family: "Text", sans-serif; display: flex; flex-direction: column;
           justify-content: space-between; padding: 60px 80px 64px; }
    .lockup { display: flex; align-items: center; gap: 16px; }
    h1 { font: 700 92px/1 "Title"; letter-spacing: -0.04em; }
    p { margin-top: 24px; font-size: 26px; color: #a7aca5; }
    .big { position: absolute; right: 36px; top: 35px; }
    svg { display: block; }
  </style>
  <div class="lockup">${small}</div>
  <div><h1>It works.<br/>Prove it.</h1><p>proofcore.online</p></div>
  <div class="big">${mark}</div>
  `);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(120);
  await page.screenshot({ path: join(out, "og.png") });
  await page.context().browser()?.close();
  written.push("og.png");
}

if (check) {
  if (written.length > 0) {
    process.stdout.write(`brand assets out of date: ${written.join(", ")}\n`);
    process.exit(1);
  }
  process.stdout.write("brand assets match the geometry\n");
} else {
  process.stdout.write(`wrote ${written.length} brand assets: ${written.join(", ")}\n`);
}
