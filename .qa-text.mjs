import { chromium } from "@playwright/test";

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.goto("http://localhost:5173" + (process.argv[2] ?? "/"), { waitUntil: "load" });
await page.waitForTimeout(2500);
const d = await page.evaluate(() => {
  const out = {};
  for (const sel of [
    ".ascii-title",
    ".ascii-lede",
    ".ascii-cli",
    ".ascii-cta",
    "nav a",
    ".station-fact-note",
    ".peint-final h2",
    "h2",
    ".station-what",
    ".station-out",
    ".station-cmd",
  ]) {
    const el = document.querySelector(sel);
    if (!el) continue;
    const s = getComputedStyle(el);
    out[sel] = {
      color: s.color,
      bg: s.backgroundColor,
      size: s.fontSize,
      font: s.fontFamily.split(",")[0],
    };
  }
  out.htmlTheme = document.documentElement.dataset.theme;
  out.bg = getComputedStyle(document.body).backgroundColor;
  return out;
});
console.log(JSON.stringify(d, null, 1));
await browser.close();
