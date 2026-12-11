import { expect, type Page, test } from "@playwright/test";
import { dismissConsent } from "./consent";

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
  const email = `visual.${Date.now()}.${Math.floor(Math.random() * 1e6)}@example.test`;
  await page.goto("/signup");
  await page.locator("#auth-name").fill("Ada Visuelle");
  await page.locator("#auth-workspace").fill("Espace visuel");
  await page.locator("#auth-email").fill(email);
  await page.locator("#auth-password").fill(PASSWORD);
  await page.locator('form button[type="submit"]').click();
  await page.waitForURL(/\/app(\/|$)/, { timeout: 20_000 });
  await dismissConsent(page);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
}

test("the desktop module deck controls keep their layout", async ({ page, isMobile }) => {
  test.skip(isMobile, "desktop deck only");
  await page.setViewportSize({ width: 1440, height: 900 });
  await signUp(page);
  await page.waitForLoadState("networkidle");

  const bar = page.locator(".app-module-deck-bar");
  await expect(bar).toBeVisible();
  await expect(bar).toHaveScreenshot("module-deck-bar.png", {
    animations: "disabled",
    maxDiffPixelRatio: 0.01,
  });
});

test("the 320px remaining-tokens popover opens above the composer", async ({
  page,
  isMobile,
}) => {
  test.skip(!isMobile, "phone layout only");
  await page.setViewportSize({ width: 320, height: 700 });
  await signUp(page);
  await page.goto("/app/ai");
  await expect(page.locator(".chat-composer-input")).toBeVisible({ timeout: 20_000 });

  const toggle = page.getByTestId("token-remaining-toggle");
  await expect(toggle).toBeVisible();
  await toggle.click();
  await expect(page.getByTestId("token-remaining-pop")).toBeVisible();

  const composer = page.locator(".chat-composer");
  const box = await composer.boundingBox();
  expect(box).not.toBeNull();
  const y = Math.max(0, box!.y - 64);
  await expect(page).toHaveScreenshot("token-popover-320.png", {
    animations: "disabled",
    clip: { x: 0, y, width: 320, height: 700 - y },
    maxDiffPixelRatio: 0.01,
  });
});
