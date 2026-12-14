import { expect, type Page, test } from "@playwright/test";
import { dismissConsent } from "./consent";

/**
 * The welcome, walked in a real browser.
 *
 * Four screens: what this is, what you have, what matters, go. What must hold: an answer
 * is required before moving on, the priority really chooses the checks, those checks are
 * the only ones the first scan asks for, and the whole thing can be skipped.
 */

const PASSWORD = "correct-horse-battery-staple";
const API_ORIGIN = `http://localhost:${process.env.E2E_API_PORT ?? 8788}`;
const FIXTURE = `${API_ORIGIN}/__fixture/`;

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (window.top !== window) return;
    if (!window.sessionStorage.getItem("e2e.localePinned")) {
      window.localStorage.setItem("proofcore.locale", "en");
      window.sessionStorage.setItem("e2e.localePinned", "1");
    }
  });
});

/** A new account, left on the screen the product opens by itself. */
async function signUp(page: Page, label: string): Promise<void> {
  await page.goto("/signup");
  await page.locator("#auth-name").fill("Ada Lovelace");
  await page.locator("#auth-workspace").fill("Ada workspace");
  await page
    .locator("#auth-email")
    .fill(`${label}.${Date.now()}.${Math.floor(Math.random() * 1e6)}@example.test`);
  await page.locator("#auth-password").fill(PASSWORD);
  await page.locator('form button[type="submit"]').click();
  await page.waitForURL(/\/app\/onboarding$/, { timeout: 20_000 });
  await dismissConsent(page);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Welcome, Ada");
}

const next = (page: Page) => page.getByRole("button", { name: "Continue", exact: true });

test.describe("welcome", () => {
  test("a new account is shown the product, and the priority chooses the first scan", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await signUp(page, "welcome-walk");
    await page.getByRole("button", { name: "Get started" }).click();

    // No answer, no next screen: a stored profile nobody chose would be a lie.
    await expect(next(page)).toBeDisabled();
    await page.getByRole("button", { name: /^A website/ }).click();
    await next(page).click();

    await expect(page.getByRole("heading", { level: 1 })).toContainText("What matters most?");
    await expect(next(page)).toBeDisabled();
    await page.getByRole("button", { name: "Protect my users" }).click();
    const security = page.getByRole("checkbox", { name: /Security/ });
    await expect(security).toBeChecked();
    await expect(page.getByRole("checkbox", { name: /Page quality/ })).not.toBeChecked();
    // The recommendation is a start, not a verdict.
    await page.getByRole("checkbox", { name: /Portable data/ }).uncheck();
    await next(page).click();

    await page.getByLabel("Site address").fill("not an address");
    await page.getByRole("button", { name: "Run the scan" }).click();
    await expect(page.getByRole("alert")).toBeVisible();

    await page.getByLabel("Site address").fill(FIXTURE);
    const request = page.waitForRequest(
      (item) => item.url().endsWith("/api/v1/audits/stream") && item.method() === "POST"
    );
    await page.getByRole("button", { name: "Run the scan" }).click();
    expect((await request).postDataJSON()).toMatchObject({ url: FIXTURE, modules: ["fail"] });
    await expect(page.locator(".ws-report-head h2")).toBeVisible({ timeout: 40_000 });
  });

  test("the answers are kept by the server", async ({ page }) => {
    await signUp(page, "welcome-kept");
    await page.getByRole("button", { name: "Get started" }).click();
    await page.getByRole("button", { name: /^A shop/ }).click();
    await next(page).click();
    await expect(page.getByRole("heading", { level: 1 })).toContainText("What matters most?");
    await page.reload();
    await page.getByRole("button", { name: "Get started" }).click();
    await expect(page.getByRole("button", { name: /^A shop/ })).toHaveAttribute(
      "aria-pressed",
      "true"
    );
  });

  test("code on a machine gets the command line, not a scan that cannot run", async ({ page }) => {
    await signUp(page, "welcome-local");
    await page.getByRole("button", { name: "Get started" }).click();
    await page.getByRole("button", { name: /^Code on my machine/ }).click();
    await next(page).click();
    await page.getByRole("button", { name: "Check everything" }).click();
    await next(page).click();
    await expect(page.getByRole("heading", { level: 1 })).toContainText("from your machine");
    await expect(page.getByText(/proofcore check http:\/\/localhost/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Run the scan" })).toHaveCount(0);
  });

  test("skip leaves without answering, and the way back stays open", async ({ page }) => {
    await signUp(page, "welcome-skip");
    await page.getByRole("link", { name: "Skip", exact: true }).click();
    await page.waitForURL(/\/app\/?$/);
    await page.goto("/app/onboarding");
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Welcome");
  });
});
