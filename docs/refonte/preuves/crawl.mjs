// usage: node crawl.mjs <name> <webPort> <set: pub|app|all> [widths] [locale]
import fs from "node:fs";
import { createRequire } from "node:module";

const root = process.env.ROOT;
const req = createRequire(`${root}/package.json`);
const { chromium } = req("@playwright/test");
const axeSrc = fs.readFileSync(req.resolve("axe-core/axe.min.js"), "utf8");
const [, , name, port, set = "all", widths = "1440,390", locale = "fr-FR"] = process.argv;
const base = `http://localhost:${port}`;
const PUB =
  "/ /product /world /flow /exit /fail /clean /offense /pricing /download /docs /changelog /security /support /legal/terms /legal/privacy /legal/cookies /signin /signup /forgot-password /reset-password /verify-email /device /nexistepas".split(
    " "
  );
const APP =
  "/app /app/start /app/projects /app/workspace /app/modules /app/modules/world /app/modules/flow /app/modules/exit /app/modules/fail /app/modules/clean /app/modules/offense /app/scan /app/analyses /app/remediations /app/files /app/onboarding /app/funnel /app/interact /app/flow /app/guide /app/cli /app/cli/docs /app/terminal /app/notifications /app/billing /app/settings /app/ai /app/ai/local /app/admin /app/nexistepas".split(
    " "
  );
const out = `${process.env.OUT}/${name}`;
fs.mkdirSync(out, { recursive: true });
const rows = [];
const b = await chromium.launch({ args: ["--use-gl=swiftshader"] });
for (const w of widths.split(",").map(Number)) {
  const ctx = await b.newContext({
    viewport: { width: w, height: w < 500 ? 844 : w < 900 ? 1024 : 900 },
    locale,
    reducedMotion: process.env.RM ? "reduce" : "no-preference",
  });
  const page = await ctx.newPage();
  let errs = [],
    net = [];
  page.on("console", (m) => {
    if (m.type() === "error") errs.push(m.text().slice(0, 220));
  });
  page.on("pageerror", (e) => errs.push(`PAGEERROR ${e.message.slice(0, 220)}`));
  page.on("response", (r) => {
    if (r.status() >= 400) net.push(`${r.status()} ${r.url().replace(base, "")}`);
  });
  const visit = async (p) => {
    errs = [];
    net = [];
    let axe = [],
      info = {};
    try {
      await page.goto(base + p, { waitUntil: "load", timeout: 40000 });
      await page.waitForTimeout(1600);
      const c = page.getByRole("dialog", { name: /cookies/i });
      if (await c.isVisible().catch(() => false))
        await c
          .getByRole("button")
          .first()
          .click()
          .catch(() => {});
      info = await page.evaluate(() => ({
        url: location.pathname,
        title: document.title,
        h1: [...document.querySelectorAll("h1")]
          .map((x) => x.textContent.replace(/\s+/g, " "))
          .join(" | ")
          .slice(0, 160),
        over: document.documentElement.scrollWidth - innerWidth,
        h: document.documentElement.scrollHeight,
        small: [...document.querySelectorAll("button,a,input")].filter((e) => {
          const r = e.getBoundingClientRect();
          return r.width && r.height && r.height < 24;
        }).length,
      }));
      await page.evaluate(axeSrc);
      axe = await page.evaluate(async () =>
        (
          await axe.run(document, { runOnly: ["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"] })
        ).violations.map(
          (v) => `${v.impact}:${v.id}×${v.nodes.length} ${v.nodes[0].target.join(" ").slice(0, 70)}`
        )
      );
      const f = `${out}/${w}${p.replace(/\//g, "_")}`;
      await page.screenshot({ path: `${f}.png` });
      if (info.h < 14000) await page.screenshot({ path: `${f}.full.png`, fullPage: true });
      fs.writeFileSync(`${f}.txt`, await page.evaluate(() => document.body.textContent));
    } catch (e) {
      errs.push(`CRAWL ${e.message.slice(0, 200)}`);
    }
    rows.push({ w, p, ...info, errs: [...new Set(errs)], net: [...new Set(net)], axe });
    const r = rows.at(-1);
    console.log(
      [
        w,
        p,
        info.url !== p ? `→${info.url}` : "",
        `h=${info.h}`,
        `over=${info.over}`,
        `err=${r.errs.length}`,
        `net=${r.net.length}`,
        `axe=${axe.filter((a) => /^(serious|critical)/.test(a)).length}`,
        info.h1,
      ].join(" · ")
    );
  };
  if (set !== "app") for (const p of PUB) await visit(p);
  if (set !== "pub") {
    await page.goto(`${base}/signup`);
    await page.locator("#auth-name").fill("Ada Lovelace");
    await page.locator("#auth-workspace").fill("Atelier Ada");
    await page.locator("#auth-email").fill(`a${Date.now()}@example.test`);
    await page.locator("#auth-password").fill("correct-horse-battery-staple");
    await page.locator('form button[type="submit"]').click();
    await page
      .waitForURL(/\/app/, { timeout: 25000 })
      .catch((e) => console.log("SIGNUP FAIL", e.message.slice(0, 100)));
    await page.waitForTimeout(1500);
    await page.screenshot({ path: `${out}/${w}_after-signup.png` });
    for (const p of APP) await visit(p);
  }
  await ctx.close();
  fs.writeFileSync(`${out}/rows-${set}-${w}.json`, JSON.stringify(rows, null, 1));
}
await b.close();
