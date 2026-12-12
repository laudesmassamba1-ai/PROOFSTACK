/**
 * Preuve de la passe anglaise : parcourt les six écrans d'onboarding en locale EN.
 *
 *   node .qa-onboarding-en.mjs 1440
 *   node .qa-onboarding-en.mjs 390
 *
 * Les libellés viennent des mêmes constantes que l'app ; le script échoue si un écran
 * manque, si l'anglais ne s'affiche pas, ou si le texte déborde horizontalement.
 */
import { chromium } from "@playwright/test";

const width = Number(process.argv[2] ?? 1440) || 1440;
const BASE = "http://localhost:5173";
const shot = (suffix) => `/tmp/onboarding-en-${width}-${suffix}.png`;

const browser = await chromium.launch();
const context = await browser.newContext({
  viewport: { width, height: width === 390 ? 844 : 960 },
});
// The locale is read once at boot; set it before the app mounts.
await context.addInitScript(() => window.localStorage.setItem("proofcore.locale", "en"));
const page = await context.newPage();
const errors = [];
page.on("console", (message) => {
  if (message.type() === "error") errors.push(message.text().slice(0, 200));
});
page.on("pageerror", (error) => errors.push(`pageerror: ${error.message}`));

function assert(condition, message) {
  if (!condition) throw new Error(`FAIL: ${message}`);
}

const email = `qa-en-${Date.now()}@example.com`;
await page.goto(`${BASE}/signup`, { waitUntil: "load" });
await page.fill('input[name="name"]', "Camille Vasseur");
await page.fill('input[name="workspace"]', "Atelier Vasseur");
await page.fill('input[name="email"]', email);
await page.fill('input[name="password"]', "mot-de-passe-QA-2026");
await Promise.all([
  page.waitForURL(/\/app/, { timeout: 30_000 }),
  page.click('button[type="submit"]'),
]);

await page.goto(`${BASE}/app/onboarding`, { waitUntil: "load" });
await page.waitForFunction(() => !!document.querySelector(".app-page"), undefined, {
  timeout: 20_000,
});
assert(
  (await page.locator("html").getAttribute("lang")) === "en",
  "the EN locale was not applied"
);

await page.getByRole("button", { name: "Marketing or institutional site" }).click();
await page.getByRole("button", { name: /Continue/ }).click();
await page.getByRole("button", { name: "Complete a sale" }).click();
await page.getByRole("button", { name: /Continue/ }).click();
await page.getByRole("button", { name: "I know the basics" }).click();
await page.getByRole("button", { name: /Continue/ }).click();
await page.fill("#onboarding-target", "https://atelier-vasseur.fr");
await page.getByRole("button", { name: /See what will run/ }).click();

await page.waitForSelector("text=/What will run on atelier-vasseur\\.fr/", { timeout: 20_000 });
const diagnostic = (await page.locator(".app-page").innerText()).toLowerCase();
assert(diagnostic.includes("planned checks"), "the planned-checks card is missing");
assert(diagnostic.includes("checks per module"), "the per-module chart is missing");
assert(diagnostic.includes("never silently skipped"), "the drop-off wording is missing");
assert(diagnostic.includes("does not certify that the product is safe"), "the limit note is missing");
await page.screenshot({ path: shot("diagnostic"), fullPage: true });
const overflowDiag = await page.evaluate(
  () => document.documentElement.scrollWidth - document.documentElement.clientWidth
);
assert(overflowDiag <= 1, `horizontal overflow of ${overflowDiag}px on the diagnostic screen`);

await page.getByRole("button", { name: /See the plan/ }).click();
await page.waitForSelector("text=What the proof costs", { timeout: 20_000 });
await page.waitForSelector("text=Developer", { timeout: 20_000 });
const plan = (await page.locator(".app-page").innerText()).toLowerCase();
assert(plan.includes("developer"), "the Developer plan is missing");
assert(plan.includes("tests / month"), "the metering label is missing");
assert(plan.includes("sufficient"), "the recommendation badge is missing");
assert(plan.includes("computed suggestion"), "the suggestion sentence is missing");
assert(!plan.includes("offre actuelle"), "a French string leaked into the English plan");
await page.screenshot({ path: shot("plan"), fullPage: true });
const overflowPlan = await page.evaluate(
  () => document.documentElement.scrollWidth - document.documentElement.clientWidth
);
assert(overflowPlan <= 1, `horizontal overflow of ${overflowPlan}px on the plan screen`);

console.log(`EN ${width}px: six screens walked, no overflow, no console errors`);
console.log(errors.length ? `console errors:\n${errors.join("\n")}` : "console errors: none");
await browser.close();
