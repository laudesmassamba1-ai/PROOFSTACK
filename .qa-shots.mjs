import { chromium } from "@playwright/test";

const routes = process.argv.slice(2);
const browser = await chromium.launch();
for (const width of [1440, 390]) {
  const page = await browser.newPage({ viewport: { width, height: width === 390 ? 844 : 900 } });
  for (const r of routes) {
    await page.goto(`http://localhost:5173${r}`, { waitUntil: "load" });
    await page.waitForTimeout(2500);
    const name = `/tmp/shot${width}${r.replace(/\//g, "_") || "_home"}.png`;
    await page.screenshot({ path: name, fullPage: width === 1440 });
    console.log(name);
  }
  await page.close();
}
await browser.close();
