/**
 * Captures de l'espace de travail : crée un compte local, puis photographie chaque page.
 *
 *   node .qa-app.mjs                       # toutes les pages, 1440
 *   node .qa-app.mjs 390                   # toutes les pages, 390
 *   node .qa-app.mjs 1440 /app /app/scan    # pages choisies
 *
 * Réutilise la session écrite dans /tmp/app-auth.json pour ne pas recréer de compte.
 */
import { existsSync } from "node:fs";
import { chromium } from "@playwright/test";

const args = process.argv.slice(2);
const width = Number(args[0] ?? 1440) || 1440;
const routes =
  args.slice(1).filter((item) => item.startsWith("/")).length > 0
    ? args.slice(1).filter((item) => item.startsWith("/"))
    : [
        "/app",
        "/app/workspace",
        "/app/projects",
        "/app/start",
        "/app/scan",
        "/app/analyses",
        "/app/remediations",
        "/app/modules",
        "/app/guide",
        "/app/billing",
        "/app/settings",
        "/app/notifications",
        "/app/ai",
      ];

const BASE = "http://localhost:5173";
const browser = await chromium.launch();
const context = await browser.newContext({
  viewport: { width, height: width === 390 ? 844 : 900 },
  ...(existsSync("/tmp/app-auth.json") ? { storageState: "/tmp/app-auth.json" } : {}),
});
const page = await context.newPage();

if (!(await context.cookies()).some((cookie) => cookie.name.includes("session"))) {
  const email = `qa-${Date.now()}@example.com`;
  await page.goto(`${BASE}/signup`, { waitUntil: "load" });
  await page.fill('input[name="name"]', "Camille Vasseur");
  await page.fill('input[name="workspace"]', "Atelier Vasseur");
  await page.fill('input[name="email"]', email);
  await page.fill('input[name="password"]', "mot-de-passe-QA-2026");
  await Promise.all([
    page.waitForURL(/\/app/, { timeout: 30_000 }),
    page.click('button[type="submit"]'),
  ]);
  await context.storageState({ path: "/tmp/app-auth.json" });
  console.log(`compte créé: ${email}`);
}

const errors = [];
page.on("console", (message) => {
  if (message.type() === "error") errors.push(message.text().slice(0, 200));
});

for (const route of routes) {
  await page.goto(`${BASE}${route}`, { waitUntil: "load" });
  await page.waitForTimeout(2200);
  const name = `/tmp/app${width}${route.replace(/\//g, "_")}.png`;
  await page.screenshot({ path: name, fullPage: width === 1440 });
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth
  );
  console.log(`${name} overflow=${overflow}`);
}

console.log(errors.length ? `console errors:\n${errors.join("\n")}` : "console errors: none");
await browser.close();
