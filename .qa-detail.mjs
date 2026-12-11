import { chromium } from "@playwright/test";

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
for (const route of process.argv.slice(2)) {
  await page.goto(`http://localhost:5173${route}`, { waitUntil: "load" });
  await page.waitForTimeout(2000);
  const d = await page.evaluate(() => {
    const clipped = [],
      tiny = [];
    for (const el of document.querySelectorAll("body *")) {
      const s = getComputedStyle(el);
      if (s.display === "none" || s.visibility === "hidden") continue;
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height || el.closest("svg")) continue;
      const t = [...el.childNodes]
        .filter((n) => n.nodeType === 3)
        .map((n) => n.textContent)
        .join("")
        .replace(/\s+/g, " ")
        .trim();
      if (!t) continue;
      const tag =
        el.tagName.toLowerCase() +
        (el.className && typeof el.className === "string"
          ? "." + el.className.split(" ").slice(0, 2).join(".")
          : "");
      if (el.scrollWidth > el.clientWidth + 3)
        clipped.push({
          tag,
          text: t.slice(0, 40),
          sw: el.scrollWidth,
          cw: el.clientWidth,
          ov: s.overflowX,
        });
      const size = parseFloat(s.fontSize);
      if (size < 12) tiny.push({ tag, text: t.slice(0, 30), size, color: s.color });
    }
    return { clipped, tiny };
  });
  console.log(route, JSON.stringify(d, null, 1));
}
await browser.close();
