import { expect, type Page, test } from "@playwright/test";
import { dismissConsent } from "./consent";

/** The search field acts: an address starts a scan, a question reaches the assistant. */
const API_ORIGIN = `http://localhost:${process.env.E2E_API_PORT ?? 8788}`;

async function signUp(page: Page): Promise<void> {
  await page.goto("/signup");
  await page.locator("#auth-name").fill("Ada Lovelace");
  await page.locator("#auth-workspace").fill("Ada workspace");
  await page.locator("#auth-email").fill(`search.${Date.now()}@example.test`);
  await page.locator("#auth-password").fill("correct-horse-battery-staple");
  await page.locator('form button[type="submit"]').click();
  await page.waitForURL(/\/app(\/|$)/, { timeout: 20_000 });
  await dismissConsent(page);
}

test("the search opens a screen, starts a scan and reaches the assistant", async ({ page }) => {
  test.setTimeout(90_000);
  await signUp(page);
  await page.goto("/app");
  const field = page.locator(".app-command-search input");
  const open = async (text: string) => {
    await expect(page.locator(".app-command-trigger")).toBeVisible();
    await page.keyboard.press("Control+k");
    await expect(field).toBeFocused();
    await field.fill(text);
  };

  await open("sett");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/app\/settings$/);

  await open("what should I fix first");
  await page.keyboard.press("Enter");
  await expect(page.locator(".app-command-dialog")).toBeHidden();
  // Written for the person, not sent in their place.
  await expect(page.locator("textarea").last()).toHaveValue("what should I fix first");
  await page.keyboard.press("Control+j");

  await open(`${API_ORIGIN}/__fixture/`);
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/app\/start/);
  await expect(page.locator(".ws-report-head h2")).toBeVisible({ timeout: 60_000 });
});
