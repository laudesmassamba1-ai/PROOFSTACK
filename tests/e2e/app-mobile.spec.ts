import { stat } from "node:fs/promises";
import { expect, type Page, test } from "@playwright/test";
import { dismissConsent } from "./consent";

/**
 * The simple mobile shell.
 *
 * A phone user has no visible top navigation: the menu is the only route to the guide
 * and to expert mode. This test fixes the language to French so a regression that
 * reintroduces an English label is caught at the same time as a broken link.
 */

const PASSWORD = "correct-horse-battery-staple";

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (!window.sessionStorage.getItem("e2e.localePinned")) {
      window.localStorage.setItem("proofcore.locale", "fr");
      window.sessionStorage.setItem("e2e.localePinned", "1");
    }
  });
});

async function signUp(page: Page): Promise<void> {
  const email = `mobile.${Date.now()}.${Math.floor(Math.random() * 1e6)}@example.test`;
  await page.goto("/signup");
  await page.locator("#auth-name").fill("Ada Mobile");
  await page.locator("#auth-workspace").fill("Espace mobile");
  await page.locator("#auth-email").fill(email);
  await page.locator("#auth-password").fill(PASSWORD);
  await page.locator('form button[type="submit"]').click();
  await page.waitForURL(/\/app(\/|$)/, { timeout: 20_000 });
  await dismissConsent(page);
}

test("mobile menu opens the guide in French and exposes expert mode", async ({
  page,
  isMobile,
}) => {
  test.skip(!isMobile, "phone navigation only");
  await page.setViewportSize({ width: 390, height: 844 });
  await signUp(page);
  // A new account lands on the scan page, which is the product's first step. The
  // dashboard is a click away, and this test is about the dashboard's phone layout.
  await page.goto("/app");
  // The shell is mounted only after the post-signup session refresh. Clicking during
  // that transition opens the sheet and the pathname effect immediately closes it.
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.waitForLoadState("networkidle");

  // No stacked deck on a phone: the facts are a 2×2 grid and every module is
  // listed whole, so nothing overlaps, wastes height or hides a tap target.
  await expect(page.locator(".app-kpi-stack")).toHaveCount(0);
  await expect(page.locator(".app-module-stack")).toHaveCount(0);
  await expect(page.locator(".app-kpi-grid .kpi-card")).toHaveCount(4);
  await expect(page.locator(".app-module-list")).toBeVisible();

  // Two controls legitimately say "Menu" on a phone: the topbar trigger and the
  // tabbar entry (announced "Menu"). The journey starts at the topbar.
  const menu = page.getByRole("banner").getByRole("button", { name: "Menu" });
  await menu.click();
  await expect(menu).toHaveAttribute("aria-expanded", "true");
  const sheet = page.getByRole("dialog", { name: "Menu" });
  await expect(sheet).toBeVisible();

  // French labels, not the English route names.
  for (const label of ["Accueil", "Mes sites", "Nouveau scan", "Aide"]) {
    await expect(sheet.getByRole("link", { name: label, exact: true })).toBeVisible();
  }
  await expect(sheet.getByRole("link", { name: "Scan", exact: true })).toHaveCount(0);
  await expect(sheet.getByRole("link", { name: "Overview", exact: true })).toHaveCount(0);

  await sheet.getByRole("link", { name: "Aide", exact: true }).click();
  await expect(page).toHaveURL(/\/app\/guide$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Aide");

  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth
  );
  expect(overflow, `guide overflows by ${overflow}px`).toBeLessThanOrEqual(2);

  await menu.click();
  const reopened = page.getByRole("dialog", { name: "Menu" });
  const expert = reopened.getByRole("button", { name: "Afficher les outils avancés" });
  await expect(expert).toBeVisible();
  await expert.click();
  await expect(reopened.getByRole("button", { name: "Masquer les outils avancés" })).toBeVisible();
});

test("the assistant fits a 320px phone and shows the real catalogue", async ({
  page,
  isMobile,
}) => {
  test.skip(!isMobile, "phone layout only");
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 320, height: 700 });
  await signUp(page);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.goto("/app/ai");
  await expect(page.locator(".chat-composer-input")).toBeVisible({ timeout: 20_000 });

  // The context gauge is visible, and it is a gauge, not a sentence the reader has to
  // parse: the progressbar carries the value for assistive technology.
  const meter = page.getByRole("progressbar", { name: "Contexte utilisé" });
  await expect(meter).toBeVisible();
  const used = Number(await meter.getAttribute("aria-valuenow"));
  expect(used).toBeGreaterThanOrEqual(0);
  expect(used).toBeLessThanOrEqual(100);

  // At 320px the inline remaining count would push the tool row under the send
  // button. It becomes a tap target that opens the same value in a popover; the
  // information is deferred, not removed.
  await expect(page.locator(".chat-tokens-left")).toBeHidden();
  const remainingToggle = page.getByTestId("token-remaining-toggle");
  await expect(remainingToggle).toBeVisible();
  await expect(remainingToggle).toHaveAttribute("aria-expanded", "false");
  await expect(page.getByTestId("token-remaining-pop")).toHaveCount(0);
  await remainingToggle.click();
  const remainingPop = page.getByTestId("token-remaining-pop");
  await expect(remainingPop).toBeVisible();
  await expect(remainingPop).toContainText(/reste \d/);
  await expect(remainingToggle).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("Escape");
  await expect(remainingPop).toHaveCount(0);

  // The catalogue comes from the server: a tool added there must be visible on a phone.
  await page.getByRole("button", { name: "Outils de l'assistant" }).click();
  const dialog = page.getByRole("dialog", { name: "Outils" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText("browser_open", { exact: true })).toBeVisible();
  await expect(dialog.getByText("browser_act", { exact: true })).toBeVisible();
  await expect(dialog.getByText("analyse", { exact: true }).first()).toBeVisible();
  await dialog.getByRole("button", { name: "Fermer", exact: true }).click();
  await expect(dialog).toHaveCount(0);

  // A page can hand the assistant the object it is looking at. The banner names the
  // context and stays on one line at 320px; the composer opens with the request.
  await page.goto(
    "/app/ai?context=module&module=flow&label=FLOW&prompt=Propose%20un%20sc%C3%A9nario%20FLOW"
  );
  const banner = page.locator(".chat-context");
  await expect(banner).toBeVisible({ timeout: 20_000 });
  await expect(banner).toContainText("Contexte de la page · FLOW");
  await expect(page.locator(".chat-composer-input")).toHaveValue(/Propose un scénario FLOW/);
  await banner.getByRole("button", { name: "Retirer le contexte de la page" }).click();
  await expect(banner).toHaveCount(0);

  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth
  );
  expect(overflow, `assistant overflows by ${overflow}px`).toBeLessThanOrEqual(2);
});

test("a non-technical phone user follows the guide and analyses a site in French", async ({
  page,
  isMobile,
}) => {
  test.skip(!isMobile, "phone journey only");
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await signUp(page);
  // A new account lands on the welcome, which has no menu: the workspace is one step away.
  await page.goto("/app");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.waitForLoadState("networkidle");

  const menu = page.getByRole("banner").getByRole("button", { name: "Menu" });
  await menu.click();
  await page
    .getByRole("dialog", { name: "Menu" })
    .getByRole("link", { name: "Aide", exact: true })
    .click();
  await expect(page).toHaveURL(/\/app\/guide$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Aide");

  // The guide's own call to action is the path a beginner follows; no route knowledge
  // or CLI command is needed.
  await page
    .getByRole("link", { name: /^Vérifier une adresse/ })
    .first()
    .click();
  await expect(page).toHaveURL(/\/app\/start$/);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Nouveau scan");
  // The page title used to climb to ~50px at this width and push the URL field
  // off the first screen. It must stay a heading, not a poster.
  const titleSize = await page
    .getByRole("heading", { level: 1 })
    .evaluate((el) => Number.parseFloat(getComputedStyle(el).fontSize));
  expect(titleSize, `page title is ${titleSize}px`).toBeLessThanOrEqual(36);

  await page.locator("#start-url").fill("https://example.com");
  await page.getByRole("button", { name: "Lancer le scan" }).click();

  // A real server-side scan of a public site, not a mocked response. The result must
  // arrive in French and offer the full report; AI interpretation is optional and may
  // legitimately say that no provider is configured.
  await expect(page.getByText(/HTTP \d{3}/).first()).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("link", { name: "Voir le rapport complet" })).toBeVisible();
  await expect(page.getByText("Run the scan", { exact: true })).toHaveCount(0);
  await expect(page.getByText("Scanning", { exact: true })).toHaveCount(0);

  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth
  );
  expect(overflow, `scan result overflows by ${overflow}px`).toBeLessThanOrEqual(2);

  // The PDF code is loaded on demand. A real click must still produce a real file,
  // and the button must come back so the person knows the work finished.
  const downloadStarted = page.waitForEvent("download", { timeout: 45_000 });
  await page.getByRole("button", { name: "Télécharger le PDF" }).click();
  const download = await downloadStarted;
  expect(download.suggestedFilename()).toMatch(/\.pdf$/);
  const filePath = await download.path();
  expect(filePath).toBeTruthy();
  expect((await stat(filePath as string)).size).toBeGreaterThan(1_000);
  await expect(page.getByRole("button", { name: "Télécharger le PDF" })).toBeEnabled();

  // Billing and settings are the pages a customer opens on a phone. The member
  // table has to become a stacked list (label above value) instead of a 460px
  // table the reader has to drag sideways.
  await page.goto("/app/settings");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  const members = page.locator("table.app-table-stack").first();
  await expect(members).toBeVisible();
  expect(await members.evaluate((el) => getComputedStyle(el).display)).toBe("block");
  const cellLabel = await members
    .locator("td")
    .first()
    .evaluate((el) => getComputedStyle(el, "::before").content);
  expect(cellLabel).toContain("Membre");

  const settingsOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth
  );
  expect(settingsOverflow, `settings overflows by ${settingsOverflow}px`).toBeLessThanOrEqual(2);
});
