/**
 * Focused measurement of the PUBLIC marketing routes (no account needed).
 * Prints one JSON line per route+viewport with defects and "slop" counts.
 */
import { chromium } from "@playwright/test";

const BASE = process.env.AUDIT_BASE ?? "http://localhost:5173";
const ROUTES = ["/", "/product", "/pricing", "/docs", "/download", "/security", "/legal"];
const VIEWPORTS = [
  { name: "desktop", width: 1440, height: 900 },
  { name: "phone", width: 390, height: 844 },
];

const browser = await chromium.launch();
const context = await browser.newContext();
const page = await context.newPage();

const probe = (route) => {
  const parse = (value) => {
    const m = /rgba?\(([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+))?/.exec(value ?? "");
    return m
      ? [Number(m[1]), Number(m[2]), Number(m[3]), m[4] === undefined ? 1 : Number(m[4])]
      : null;
  };
  const over = (fg, bg) => [
    fg[0] * fg[3] + bg[0] * (1 - fg[3]),
    fg[1] * fg[3] + bg[1] * (1 - fg[3]),
    fg[2] * fg[3] + bg[2] * (1 - fg[3]),
    1,
  ];
  const lum = (rgb) => {
    const [r, g, b] = rgb.slice(0, 3).map((v) => {
      const c = v / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const ratio = (a, b) => {
    const x = lum(a);
    const y = lum(b);
    return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
  };
  const describe = (el) => {
    const cls = [...el.classList].slice(0, 2).join(".");
    return `${el.tagName.toLowerCase()}${cls ? `.${cls}` : ""}`;
  };
  const backdrop = (el) => {
    const layers = [];
    let node = el;
    while (node) {
      const style = getComputedStyle(node);
      if (style.backgroundImage !== "none") return { unknown: true };
      const c = parse(style.backgroundColor);
      if (c && c[3] > 0) {
        layers.push(c);
        if (c[3] >= 1) break;
      }
      node = node.parentElement;
    }
    let acc = [255, 255, 255, 1];
    for (let i = layers.length - 1; i >= 0; i -= 1) acc = over(layers[i], acc);
    return { rgb: acc };
  };

  const out = {
    route,
    vw: innerWidth,
    overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    clipped: 0,
    offscreen: 0,
    tiny: 0,
    lowContrast: [],
    rounded: 0,
    shadows: 0,
    hoverGlow: 0,
    animations: {},
    h1: null,
  };
  const nodes = [...document.querySelectorAll("body *")];
  for (const el of nodes) {
    const style = getComputedStyle(el);
    if (style.display === "none" || style.visibility === "hidden") continue;
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) continue;
    if (el.closest("svg")) continue;
    if (style.borderTopLeftRadius !== "0px") out.rounded += 1;
    if (style.boxShadow !== "none") out.shadows += 1;
    if (style.filter.includes("drop-shadow")) out.hoverGlow += 1;
    if (style.animationName !== "none") {
      const key = `${style.animationName} ${style.animationDuration}`;
      out.animations[key] = (out.animations[key] ?? 0) + 1;
    }
    const ownText = [...el.childNodes]
      .filter((n) => n.nodeType === 3)
      .map((n) => n.textContent)
      .join("")
      .replace(/\s+/g, " ")
      .trim();
    if (!ownText) continue;
    const size = parseFloat(style.fontSize);
    if (el.scrollWidth > el.clientWidth + 3) out.clipped += 1;
    if (rect.right > innerWidth + 2 || rect.left < -2) out.offscreen += 1;
    if (size < 12) out.tiny += 1;
    const fg = parse(style.color);
    if (!fg) continue;
    const back = backdrop(el);
    if (back.unknown) continue;
    const r = ratio(over(fg, back.rgb), back.rgb);
    const bold = Number(style.fontWeight) >= 700;
    const large = size >= 24 || (size >= 18.66 && bold);
    if (r < (large ? 3 : 4.5))
      out.lowContrast.push({
        el: describe(el),
        text: ownText.slice(0, 28),
        r: Number(r.toFixed(2)),
        size: Math.round(size),
      });
  }
  const h1 = document.querySelector("h1");
  if (h1) out.h1 = h1.textContent.trim().replace(/\s+/g, " ").slice(0, 48);
  out.lowContrast = out.lowContrast.slice(0, 12);
  return out;
};

const results = [];
for (const vp of VIEWPORTS) {
  await page.setViewportSize({ width: vp.width, height: vp.height });
  for (const route of ROUTES) {
    await page.goto(`${BASE}${route}`, { waitUntil: "load" });
    await page.waitForTimeout(1800);
    const data = await page.evaluate(probe, route);
    data.viewport = vp.name;
    results.push(data);
    console.log(JSON.stringify(data));
  }
}
await browser.close();

const totals = {
  overflow: 0,
  clipped: 0,
  offscreen: 0,
  tiny: 0,
  lowContrast: 0,
  rounded: 0,
  shadows: 0,
  hoverGlow: 0,
};
for (const r of results) {
  totals.overflow += Math.max(0, r.overflow);
  totals.clipped += r.clipped;
  totals.offscreen += r.offscreen;
  totals.tiny += r.tiny;
  totals.lowContrast += r.lowContrast.length;
  totals.rounded += r.rounded;
  totals.shadows += r.shadows;
  totals.hoverGlow += r.hoverGlow;
}
console.log("TOTALS", JSON.stringify(totals));
