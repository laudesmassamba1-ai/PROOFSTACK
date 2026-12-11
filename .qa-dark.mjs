import { chromium } from "@playwright/test";

const browser = await chromium.launch();
const context = await browser.newContext({
  viewport: { width: 1440, height: 900 },
  storageState: "/tmp/app-auth.json",
});
await context.addInitScript(() => localStorage.setItem("proofcore.theme", "dark"));
const page = await context.newPage();
await page.goto("http://localhost:5173/app", { waitUntil: "load" });
await page.waitForTimeout(1800);
await page.screenshot({ path: "/tmp/app1440_dark.png", fullPage: false });
await page.goto("http://localhost:5173/app/billing", { waitUntil: "load" });
await page.waitForTimeout(1200);
await page.screenshot({ path: "/tmp/app1440_dark_billing.png", fullPage: false });
await browser.close();
