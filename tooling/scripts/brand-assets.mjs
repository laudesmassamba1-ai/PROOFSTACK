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
 *   public/brand/logo-animated.svg  the entrance, as a standalone SVG
 *
 * `og.png` is the one file a canvas cannot produce honestly (it needs type), so it is drawn
 * in a headless browser with the site's own typefaces. Everything else is byte-reproducible.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  LOGO_ARM,
  LOGO_CENTER,
  LOGO_COLORS,
  LOGO_TURNS,
  LOGO_VIEWBOX,
  LOGO_WEIGHTS,
  logoSvg,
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

// The tab. A 96-unit SVG is rendered at 16–32 px by the browser, so it gets the heavy
// weight: at the regular one the gaps close and the mark reads as a blob.
emit(
  "favicon.svg",
  logoSvg({
    size: 96,
    weight: LOGO_WEIGHTS.small,
    plate: { background: ink, radius: 0.22 },
    title: "PROOFCORE",
  })
);

// The brand sheet: the drawing without a plate, in both tones and in one colour.
emit("brand/logo-dark.svg", logoSvg({ variant: "default", size: 200, title: "PROOFCORE on ink" }));
emit(
  "brand/logo-light.svg",
  logoSvg({ variant: "onLight", size: 200, title: "PROOFCORE on paper" })
);
emit("brand/logo-mono.svg", logoSvg({ variant: "mono", size: 200, title: "PROOFCORE mono" }));

// The app icon: the plate, drawn at the radius iOS and Android both round to.
emit(
  "brand/icon.svg",
  logoSvg({ size: 512, plate: { background: ink, radius: 0.22 }, title: "PROOFCORE" })
);

// The maskable icon: a launcher may crop this to a circle, so the mark keeps to the inner
// 80 % and the plate bleeds to every edge.
emit(
  "brand/icon-maskable.svg",
  logoSvg({
    size: 512,
    plate: { background: ink, radius: 0, padding: 0 },
    weight: 7.6,
    title: "PROOFCORE maskable",
  })
);

// A tight square, for the places that show a face-sized image.
emit("brand/avatar.svg", logoSvg({ size: 200, plate: { background: ink, radius: 0.22 } }));

/**
 * The entrance, as a file.
 *
 * The component animates with CSS like this; shipping the same choreography as a standalone
 * SVG means a README, a slide or a mail signature can carry the moving mark without React.
 * Each arm is drawn by its own dash offset, 70 ms apart, then the whole thing turns 90° into
 * place — the mark's own geometry, not a fade.
 */
const animated = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${LOGO_VIEWBOX} ${LOGO_VIEWBOX}" width="200" height="200" fill="none" stroke="${paper}" stroke-width="${LOGO_WEIGHTS.regular}" stroke-linecap="round">
  <title>PROOFCORE</title>
  <style>
    @keyframes pc-draw { from { stroke-dashoffset: 100; } to { stroke-dashoffset: 0; } }
    @keyframes pc-settle { from { transform: rotate(-12deg) scale(0.94); } to { transform: rotate(0deg) scale(1); } }
    path { stroke-dasharray: 100; stroke-dashoffset: 0; animation: pc-draw 760ms cubic-bezier(0.22, 1, 0.36, 1) both; }
    g { transform-origin: ${LOGO_CENTER}px ${LOGO_CENTER}px; animation: pc-settle 900ms cubic-bezier(0.22, 1, 0.36, 1) both; }
    path:nth-of-type(1) { animation-delay: 0ms; }
    path:nth-of-type(2) { animation-delay: 70ms; }
    path:nth-of-type(3) { animation-delay: 140ms; }
    path:nth-of-type(4) { animation-delay: 210ms; }
    @media (prefers-reduced-motion: reduce) { path, g { animation: none; } }
  </style>
  <g>
    ${LOGO_TURNS.map(
      (turn) =>
        `<path d="${LOGO_ARM}" pathLength="100"${turn === 0 ? "" : ` transform="rotate(${turn} ${LOGO_CENTER} ${LOGO_CENTER})"`}/>`
    ).join("\n    ")}
  </g>
</svg>
`;
emit("brand/logo-animated.svg", animated);

// ── PNGs ──────────────────────────────────────────────────────────────────────

emit("icon-32.png", iconPng(32));
emit("icon-192.png", iconPng(192));
emit("icon-512.png", iconPng(512));

// Maskable: the mark at 72 % of the tile, so a circular or squircle crop never clips an arm.
emit("icon-maskable-512.png", iconPng(512, { span: 0.72, padding: 0.02 }));

// iOS masks the corners itself; handing it a pre-rounded plate would round twice.
emit("apple-touch-icon.png", iconPng(180, { span: 0.78, padding: 0.04 }));

emit("favicon.ico", encodeIco([16, 32, 48].map((size) => ({ size, png: iconPng(size) }))));

// ── The Open Graph card ───────────────────────────────────────────────────────

if (check) {
  // The card needs a browser to lay out type, so `--check` only asserts it exists.
  if (!existsSync(join(out, "og.png"))) written.push("og.png");
} else {
  const { chromium } = await import("@playwright/test");
  const markSvg = logoSvg({ size: 300, plate: { background: ink, radius: 0.22 }, title: null });
  const font = (file) => readFileSync(join(out, "fonts", file)).toString("base64");
  const display = font("instrument-sans-latin-2ee17598a98d.woff2");
  const mono = font("jetbrains-mono-latin-18be452724bf.woff2");
  const page = await chromium.launch().then((browser) => browser.newPage());
  await page.setViewportSize({ width: 1200, height: 630 });
  await page.setContent(`<!doctype html><meta charset="utf-8"><style>
    @font-face { font-family: "Display"; src: url(data:font/woff2;base64,${display}) format("woff2"); font-weight: 100 900; }
    @font-face { font-family: "Mono"; src: url(data:font/woff2;base64,${mono}) format("woff2"); font-weight: 100 800; }
    * { margin: 0; box-sizing: border-box; }
    body { width: 1200px; height: 630px; background: ${ink}; color: ${paper};
           font-family: "Display", sans-serif; display: grid; grid-template-columns: 1fr auto;
           align-items: center; padding: 0 96px; gap: 56px; }
    h1 { font-size: 92px; font-weight: 680; letter-spacing: -0.03em; line-height: 0.94; }
    p { margin-top: 26px; font-size: 26px; line-height: 1.4; color: #a7aca5; max-width: 17em; }
    .k { margin-top: 40px; font-family: "Mono", monospace; font-size: 17px; letter-spacing: 0.14em;
         text-transform: uppercase; color: ${paper}; opacity: 0.62; }
    svg { display: block; }
  </style>
  <div>
    <h1>Proof, not<br/>an opinion.</h1>
    <p>Global compatibility, transaction reliability and data portability from one engine.</p>
    <div class="k">PROOFCORE — WORLD · FLOW · EXIT</div>
  </div>
  <div>${markSvg.replace('width="300" height="300"', 'width="300" height="300"')}</div>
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
