import { chromium } from "@playwright/test";

const routes = process.argv.slice(2);
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
for (const r of routes) {
  await page.goto(`http://localhost:5173${r}`, { waitUntil: "load" });
  await page.waitForTimeout(2500);
  const facts = await page.evaluate(() => {
    const all = [...document.querySelectorAll("*")];
    const vis = all.filter((el) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    });
    const rounded = {},
      shadows = {},
      anims = {},
      bgs = {},
      fonts = {};
    const bump = (o, k) => {
      if (!k) return;
      o[k] = (o[k] ?? 0) + 1;
    };
    for (const el of vis) {
      const s = getComputedStyle(el);
      if (s.borderTopLeftRadius !== "0px") bump(rounded, s.borderTopLeftRadius);
      if (s.boxShadow !== "none") bump(shadows, s.boxShadow.slice(0, 40));
      if (s.animationName !== "none") bump(anims, `${s.animationName} ${s.animationDuration}`);
      const bg = s.backgroundColor;
      if (bg !== "rgba(0, 0, 0, 0)") bump(bgs, bg);
      bump(fonts, s.fontFamily.split(",")[0]);
    }
    const h1 = document.querySelector("h1");
    const h1s = h1 ? getComputedStyle(h1) : null;
    return {
      route: location.pathname,
      rounded,
      shadows,
      anims,
      bgs,
      fonts,
      h1: h1
        ? {
            text: h1.textContent.trim().slice(0, 60),
            align: h1s.textAlign,
            size: h1s.fontSize,
            family: h1s.fontFamily.split(",")[0],
          }
        : null,
      buttons: [...document.querySelectorAll("a.btn, button.btn, .btn")].length,
      eyebrows: [...document.querySelectorAll(".eyebrow")].length,
      svgs: document.querySelectorAll("svg").length,
      sections: document.querySelectorAll("section").length,
      cards: document.querySelectorAll("[class*=card], [class*=panel]").length,
      reveal: document.querySelectorAll(".reveal").length,
      transitionDur: [...new Set(vis.map((e) => getComputedStyle(e).transitionDuration))].slice(
        0,
        8
      ),
    };
  });
  console.log(JSON.stringify(facts, null, 1));
}
await browser.close();
