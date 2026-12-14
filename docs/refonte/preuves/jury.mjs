import { createRequire } from "node:module";

const { chromium } = createRequire(`${process.env.ROOT}/package.json`)("@playwright/test");
const b = await chromium.launch();
const base = `http://localhost:${process.argv[2]}`;
const c = await b.newContext({ viewport: { width: 390, height: 844 }, locale: "fr-FR" });
const p = await c.newPage();
const S = (n) => p.screenshot({ path: `${process.env.OUT}/jury-${n}.png`, fullPage: true });
const t = Date.now();
const T = () => `${((Date.now() - t) / 1000).toFixed(1)}s`;
await p.goto(`${base}/`);
await p
  .getByRole("link", { name: /analyser mon site/i })
  .first()
  .click();
await p.waitForTimeout(1500);
console.log(T(), "CTA accueil →", new URL(p.url()).pathname);
await p.goto(`${base}/signup`);
await p.locator("#auth-name").fill("Jury");
await p.locator("#auth-workspace").fill("Jury");
await p.locator("#auth-email").fill(`j${Date.now()}@example.test`);
await p.locator("#auth-password").fill("correct-horse-battery-staple");
await p.locator("form button[type=submit]").click();
await p.waitForURL(/\/app/);
console.log(T(), "compte →", new URL(p.url()).pathname);
await p.waitForTimeout(2500);
const ck = p.getByRole("dialog", { name: /cookies/i });
if (await ck.isVisible().catch(() => false)) await ck.getByRole("button").first().click();
for (const [i, u] of [
  `http://localhost:${process.argv[3]}/__fixture/`,
  "https://example.com",
  "https://example.org",
].entries()) {
  await p.goto(`${base}/app/start`);
  await p.locator("#start-url").fill(u);
  const t0 = Date.now();
  await p.getByRole("button", { name: /voir le résultat/i }).click();
  await p
    .waitForFunction(
      () =>
        /bloquant|correct|erreur|impossible|limite|gratuit|abonne/i.test(
          document.querySelector("main")?.textContent ?? ""
        ) && !/en cours/i.test(document.querySelector("main")?.textContent ?? ""),
      null,
      { timeout: 60000 }
    )
    .catch(() => {});
  await p.waitForTimeout(9000);
  console.log(u, `${((Date.now() - t0) / 1000).toFixed(1)}s`, p.url());
  await S(`scan${i}`);
  console.log((await p.locator("main").textContent()).slice(0, 2600));
  console.log("=========");
}
await b.close();
