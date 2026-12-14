import { expect, test } from "@playwright/test";
import { dismissConsent } from "./consent";

const REPORT = {
  scan: {
    url: "https://example.com/",
    finalUrl: "https://example.com/",
    status: 200,
    bytes: 577,
    durationMs: 345,
    scannedAt: "2026-12-14T06:59:24.155Z",
    title: "Example Domain",
    clientRendered: false,
    findings: [
      { module: "fail", id: "tls", status: "PASS", observed: "https" },
      { module: "fail", id: "csp", status: "FAIL", observed: "absent" },
      { module: "clean", id: "meta_description", status: "WARN", observed: "missing" },
    ],
  },
  preview: { shownCount: 3, totalCount: 5, locked: [{ module: "flow", id: "refund_path" }] },
  remaining: 7,
};

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => window.localStorage.setItem("proofcore.locale", "fr"));
});

test("a visitor scans a site from the home page, without an account", async ({ page }) => {
  let scans = 0;
  await page.route("**/api/public/scan", async (route) => {
    scans += 1;
    expect(route.request().postDataJSON()).toEqual({ url: "https://example.com/" });
    await route.fulfill({ json: REPORT });
  });
  await page.goto("/");
  await dismissConsent(page);
  await page.locator(".home-hero").getByLabel("L'adresse de votre site").fill("example.com");
  await page.locator(".home-hero").getByRole("button", { name: "Lancer le scan" }).click();

  const report = page.getByRole("dialog", { name: "example.com" });
  await expect(report).toContainText("1 point à corriger en premier.");
  expect(scans).toBe(1);
  // Worst first, and the word is written next to the shape.
  await expect(report.locator(".report-rows li").first()).toContainText("Échec");
  await report.getByRole("button", { name: /Alerte/ }).click();
  await expect(report.locator(".report-rows li")).toHaveCount(1);
  await expect(report.locator(".report-rows li")).toContainText("manquant");
  await page.keyboard.press("Escape");
  await expect(report).toHaveCount(0);
});

test("an incomplete address is refused in place", async ({ page }) => {
  await page.goto("/");
  await dismissConsent(page);
  const hero = page.locator(".home-hero");
  await hero.getByLabel("L'adresse de votre site").fill("pas une adresse");
  await hero.getByRole("button", { name: "Lancer le scan" }).click();
  await expect(hero.getByRole("alert")).toContainText("votresite.com");
  await expect(page.getByRole("dialog", { name: "example.com" })).toHaveCount(0);
});

test("a refused private address says what to do instead", async ({ page }) => {
  await page.route("**/api/public/scan", (route) =>
    route.fulfill({ status: 400, json: { error: { code: "url_not_scannable", message: "no" } } })
  );
  await page.goto("/");
  await dismissConsent(page);
  await page.locator(".home-hero").getByLabel("L'adresse de votre site").fill("10.0.0.1");
  await page.locator(".home-hero").getByRole("button", { name: "Lancer le scan" }).click();
  await expect(page.getByRole("dialog")).toContainText("utilisez la CLI sur votre machine");
});
