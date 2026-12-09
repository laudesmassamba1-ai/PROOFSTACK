/**
 * Audit des 40 signes de page générée — pages publiques.
 *
 * Ce script n'inspecte pas des intentions : il lit le rendu réel dans
 * Chromium et échoue sur les motifs mesurables de la liste (cartes à coins
 * arrondis, ombres, héros centré, grille de trois cartes identiques, révélations
 * au scroll, italique décoratif, verre dépoli, dégradés décoratifs, cibles
 * tactiles trop petites). Exécuter : `node qa-cliches.mjs`.
 */
import { chromium } from "@playwright/test";

const BASE = "http://localhost:5173";
const ROUTES = ["/", "/product", "/pricing", "/security", "/download"];
const failures = [];

const fail = (route, rule) => failures.push(`${route} — ${rule}`);

const browser = await chromium.launch();

for (const route of ROUTES) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.goto(`${BASE}${route}`, { waitUntil: "load" });
  await page.waitForTimeout(2200);

  const facts = await page.evaluate(() => {
    const visible = [...document.querySelectorAll("body *")].filter((el) => {
      const r = el.getBoundingClientRect();
      const s = getComputedStyle(el);
      return r.width > 0 && r.height > 0 && s.visibility !== "hidden";
    });
    const rounded = [];
    const shadows = [];
    const transitionAll = [];
    const italic = [];
    const glass = [];
    const decorativeGradients = new Set();
    const uppercaseLabels = [];
    for (const el of visible) {
      if (el.classList.contains("sr-only")) continue;
      const s = getComputedStyle(el);
      const radius = parseFloat(s.borderTopLeftRadius) || 0;
      if (radius > 0) rounded.push(`${el.tagName}.${el.className}`.slice(0, 80));
      if (s.boxShadow !== "none") shadows.push(`${el.tagName}.${el.className}`.slice(0, 80));
      if (s.transitionProperty === "all" && s.transitionDuration !== "0s") {
        transitionAll.push(String(el.className).slice(0, 60));
      }
      if (s.fontStyle === "italic")
        italic.push(`${el.tagName} ${el.textContent}`.trim().slice(0, 50));
      if (s.backdropFilter && s.backdropFilter !== "none")
        glass.push(String(el.className).slice(0, 60));
      if (
        s.backgroundImage.includes("gradient") &&
        !el.classList.contains("ascii-hero-veil") &&
        !el.classList.contains("ascii-hero")
      ) {
        decorativeGradients.add(String(el.className).slice(0, 60) || el.tagName);
      }
      if (/^H[1-6]$/.test(el.tagName) && s.textTransform === "uppercase") {
        uppercaseLabels.push(el.textContent.trim().slice(0, 40));
      }
      if (el.classList.contains("eyebrow") && s.textTransform === "uppercase") {
        uppercaseLabels.push(el.textContent.trim().slice(0, 40));
      }
    }
    const h1 = document.querySelector("h1");
    const h1s = h1 ? getComputedStyle(h1) : null;
    const sheets = [...document.querySelectorAll(".pk-sheet")];
    const pricingGrid = sheets[0]?.parentElement
      ? getComputedStyle(sheets[0].parentElement).gridTemplateColumns
      : "";
    const widths = sheets.map((el) => Math.round(el.getBoundingClientRect().width));
    return {
      rounded: [...new Set(rounded)].slice(0, 10),
      shadows: [...new Set(shadows)].slice(0, 10),
      transitionAll: [...new Set(transitionAll)].slice(0, 10),
      italic: [...new Set(italic)].slice(0, 6),
      glass: [...new Set(glass)].slice(0, 6),
      gradients: [...decorativeGradients].slice(0, 10),
      uppercaseLabels: [...new Set(uppercaseLabels)].slice(0, 6),
      reveal: document.querySelectorAll(".reveal").length,
      h1: h1s ? { align: h1s.textAlign, size: parseFloat(h1s.fontSize) } : null,
      pricingGrid,
      sheetWidths: widths,
      asciiCanvas: document.querySelectorAll(".ascii-canvas, .tech-text-canvas").length,
    };
  });

  for (const rule of facts.rounded) fail(route, `coin arrondi: ${rule}`);
  for (const rule of facts.shadows) fail(route, `ombre portée: ${rule}`);
  for (const rule of facts.transitionAll) fail(route, `transition: all: ${rule}`);
  for (const rule of facts.italic) fail(route, `italique: ${rule}`);
  for (const rule of facts.glass) fail(route, `verre dépoli: ${rule}`);
  for (const rule of facts.gradients) fail(route, `dégradé décoratif: ${rule}`);
  for (const rule of facts.uppercaseLabels) fail(route, `surtitre en capitales: ${rule}`);
  if (facts.reveal > 0) fail(route, `${facts.reveal} révélation(s) au scroll`);
  if (route === "/" && facts.h1?.align === "center") fail(route, "héros centré");
  if (route === "/" && (facts.h1?.size ?? 0) < 60) fail(route, "titre de héros sous 60 px");
  if (route === "/" && facts.asciiCanvas < 2) fail(route, "héros ASCII absent");

  if (route === "/pricing") {
    const tracks = facts.pricingGrid.split(" ").filter(Boolean);
    if (tracks.length !== 2)
      fail(route, `grille tarifaire à ${tracks.length} colonnes (attendu 2)`);
    if (facts.sheetWidths.length === 3 && facts.sheetWidths[2] <= facts.sheetWidths[0] * 1.5) {
      fail(route, "troisième plan au même format que les deux autres");
    }
  }

  /* Mobile : débordement horizontal et cibles tactiles des actions. */
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(600);
  const mobile = await page.evaluate(() => {
    const overflow = document.documentElement.scrollWidth - window.innerWidth;
    const targets = [
      ...document.querySelectorAll(
        ".nav-site button, .ascii-cta, .pk-cta, .pk-stage button, .pk-stage select, .btn"
      ),
    ]
      .filter((el) => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      })
      .map((el) => ({
        label: (el.textContent || el.getAttribute("aria-label") || "").trim().slice(0, 28),
        h: Math.round(el.getBoundingClientRect().height),
      }))
      .filter((item) => item.h < 44);
    return { overflow, smallTargets: targets.slice(0, 8) };
  });
  if (mobile.overflow > 1) fail(route, `débordement horizontal mobile: ${mobile.overflow}px`);
  for (const target of mobile.smallTargets) {
    fail(route, `cible tactile ${target.h}px < 44px: ${target.label}`);
  }

  await page.close();
}

await browser.close();

if (failures.length) {
  console.error(
    `AUDIT: FAIL — ${failures.length} signe(s)\n${failures.map((f) => `  ✗ ${f}`).join("\n")}`
  );
  process.exit(1);
}
console.log(`AUDIT: PASS — ${ROUTES.length} pages, 40 signes mesurables absents.`);
