import { expect, type Page, test } from "@playwright/test";
import { dismissConsent } from "./consent";

/**
 * One check on its own, and the assistant at hand.
 *
 * "The modules cannot be run separately" was true: every scan ran all of them. These
 * tests follow the request to the wire, because a screen that only hides the other
 * results would look exactly the same.
 */

const PASSWORD = "correct-horse-battery-staple";
const API_ORIGIN = `http://localhost:${process.env.E2E_API_PORT ?? 8788}`;
const FIXTURE = `${API_ORIGIN}/__fixture/`;

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (window.top === window) window.localStorage.setItem("proofcore.locale", "fr");
  });
});

async function signUp(page: Page, label: string): Promise<void> {
  await page.goto("/signup");
  await page.locator("#auth-name").fill("Ada Lovelace");
  await page.locator("#auth-workspace").fill("Espace Ada");
  await page.locator("#auth-email").fill(`${label}.${Date.now()}@example.test`);
  await page.locator("#auth-password").fill(PASSWORD);
  await page.locator('form button[type="submit"]').click();
  await page.waitForURL(/\/app(\/|$)/, { timeout: 20_000 });
  await dismissConsent(page);
}

test("a module page runs that module only, and the fix list follows", async ({ page }) => {
  test.setTimeout(120_000);
  await signUp(page, "one-module");
  await page.goto("/app/modules/clean");
  await expect(page.getByText("Ce contrôle n'a jamais tourné")).toBeVisible();

  const request = page.waitForRequest(
    (item) => item.url().endsWith("/api/v1/audits/stream") && item.method() === "POST"
  );
  await page.getByLabel("Lancer ce contrôle seul").fill(FIXTURE);
  await page.getByRole("button", { name: "Lancer le scan" }).click();
  expect((await request).postDataJSON().modules).toEqual(["clean"]);
  await expect(page.locator(".ws-report-head h2")).toBeVisible({ timeout: 40_000 });
  // A single module needs no tiles to choose between.
  await expect(page.locator(".ws-report-module")).toHaveCount(0);

  await page.goto("/app/modules");
  const card = (code: string) => page.locator(".ws-module-item").filter({ hasText: code });
  await expect(card("CLEAN")).not.toContainText("Non testé");
  await expect(card("EXIT")).toContainText("Non testé");

  // The home counter and the fix list count the same failures.
  await page.goto("/app/remediations");
  const failures = page.locator('.ws-findings .v2-status[data-verdict="fail"]');
  await expect(failures.first()).toBeVisible();
  const count = await failures.count();
  await page.goto("/app");
  await expect(page.locator(".kpi-card").first().locator(".kpi-value")).toHaveText(String(count));
});

test("the assistant opens on any screen and answers there", async ({ page }) => {
  test.setTimeout(90_000);
  await signUp(page, "assistant");
  await page.goto("/app/projects");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Mes sites");

  await page.keyboard.press("Control+j");
  const panel = page.locator(".ws-assistant");
  await expect(panel).toHaveAttribute("data-open", /.*/);
  const field = panel.getByRole("textbox");
  await field.fill("Que dois-je corriger en premier ?");
  await field.press("Enter");
  await expect(panel.locator('.ws-message[data-role="user"]')).toHaveText(
    "Que dois-je corriger en premier ?"
  );
  await expect(panel.locator('.ws-message[data-role="assistant"]')).toBeVisible({
    timeout: 30_000,
  });
  await expect(page).toHaveURL(/\/app\/projects$/);

  await page.keyboard.press("Escape");
  await expect(panel).not.toHaveAttribute("data-open", /.*/);
});
