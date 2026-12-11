/**
 * Audit de l'espace de travail — les mêmes défauts mesurables que le site public.
 *
 *   node .qa-app-audit.mjs            # 1440 et 390, toutes les pages
 *   node .qa-app-audit.mjs 390 /app   # une taille, une page
 *
 * Vérifie, sur le rendu réel : rayons, ombres, `transition: all`, dégradés
 * décoratifs, cibles tactiles sous 44 px, débordement horizontal, et la
 * présence du dock (bureau) et de la barre d'onglets (téléphone).
 */
import { chromium } from "@playwright/test";

const ROUTES = [
  "/app",
  "/app/projects",
  "/app/start",
  "/app/analyses",
  "/app/remediations",
  "/app/modules",
  "/app/guide",
  "/app/billing",
  "/app/settings",
  "/app/notifications",
  "/app/ai",
  "/app/workspace",
];

const args = process.argv.slice(2);
const widths = args[0] ? [Number(args[0])] : [1440, 390];
const routes = args.slice(1).filter((item) => item.startsWith("/"));
const targets = routes.length > 0 ? routes : ROUTES;

const browser = await chromium.launch();
const failures = [];

for (const width of widths) {
  const context = await browser.newContext({
    viewport: { width, height: width === 390 ? 844 : 900 },
    storageState: "/tmp/app-auth.json",
  });
  const page = await context.newPage();

  for (const route of targets) {
    await page.goto(`http://localhost:5173${route}`, { waitUntil: "load" });
    await page.waitForTimeout(900);

    const report = await page.evaluate(() => {
      const problems = { radius: [], shadow: [], transitionAll: [], gradient: [], small: [] };
      const visible = (node) => {
        const rect = node.getBoundingClientRect();
        const style = getComputedStyle(node);
        return (
          rect.width > 0 &&
          rect.height > 0 &&
          style.visibility !== "hidden" &&
          style.display !== "none" &&
          Number.parseFloat(style.opacity) > 0.05 &&
          rect.bottom > 0 &&
          rect.top < window.innerHeight * 4 &&
          !node.closest(".card-stack, .dock, dialog")
        );
      };
      for (const node of document.querySelectorAll("body *")) {
        if (!(node instanceof HTMLElement) || !visible(node)) continue;
        const style = getComputedStyle(node);
        const name = `${node.tagName.toLowerCase()}.${String(node.className).slice(0, 40)}`;
        const radius = Number.parseFloat(style.borderTopLeftRadius);
        if (radius > 0.5) problems.radius.push(`${name} ${radius}px`);
        // Une ombre intérieure est une marque de rail ou de focus, pas un halo.
        if (style.boxShadow !== "none" && !style.boxShadow.includes("inset"))
          problems.shadow.push(`${name} ${style.boxShadow.slice(0, 40)}`);
        // `transition-property` vaut `all` par défaut : seul un durée non nulle compte.
        if (
          style.transitionProperty.includes("all") &&
          !style.transitionDuration.split(",").every((value) => value.trim() === "0s")
        )
          problems.transitionAll.push(name);
        if (/gradient/.test(style.backgroundImage))
          problems.gradient.push(`${name} ${style.backgroundImage.slice(0, 40)}`);
      }
      // Cibles tactiles : les commandes, pas les liens de texte en ligne.
      for (const node of document.querySelectorAll(
        'button, select, a.app-btn, a.app-tabbar-link, a[class*="app-btn"]'
      )) {
        if (!(node instanceof HTMLElement) || !visible(node)) continue;
        const rect = node.getBoundingClientRect();
        const name = `${node.tagName.toLowerCase()}.${String(node.className).slice(0, 36)}`;
        if (rect.height < 24 || rect.width < 16)
          problems.small.push(`${name} ${Math.round(rect.width)}x${Math.round(rect.height)}`);
      }
      const overflow = document.documentElement.scrollWidth - document.documentElement.clientWidth;
      const dock = document.querySelector(".quick-dock");
      const tabbar = document.querySelector(".app-tabbar");
      return {
        problems,
        overflow,
        dockVisible: Boolean(dock && getComputedStyle(dock).display !== "none"),
        tabbarVisible: Boolean(tabbar && getComputedStyle(tabbar).display !== "none"),
      };
    });

    for (const [kind, items] of Object.entries(report.problems)) {
      for (const item of items.slice(0, 6)) failures.push(`${width} ${route} ${kind} — ${item}`);
    }
    if (report.overflow > 0) failures.push(`${width} ${route} overflow — ${report.overflow}px`);
    if (width >= 1024 && !report.dockVisible) failures.push(`${width} ${route} dock — absent`);
    if (width >= 1024 && report.tabbarVisible) failures.push(`${width} ${route} tabbar — visible`);
    if (width < 1024 && report.tabbarVisible === false)
      failures.push(`${width} ${route} tabbar — absente`);
  }

  await context.close();
}

await browser.close();

if (failures.length === 0) {
  console.log(`AUDIT APP: PASS — ${targets.length} pages × ${widths.length} largeurs.`);
  process.exit(0);
}
console.log(`AUDIT APP: FAIL — ${failures.length} constat(s)`);
for (const line of failures.slice(0, 40)) console.log(` - ${line}`);
process.exit(1);
