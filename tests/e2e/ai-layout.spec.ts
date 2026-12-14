import { expect, type Page, test } from "@playwright/test";
import { dismissConsent } from "./consent";

/**
 * AI chat layout: the two controls a person needs on that page live at the bottom
 * of their containers — the composer in the main column, the model-connection
 * button in the sidebar footer. A shell taller than the viewport clips both
 * (the shell has `overflow: hidden` and deliberately no inner scrollbar), so this
 * test pins their geometry: each must sit fully inside the viewport.
 */

const PASSWORD = "correct-horse-battery-staple";

async function signUp(page: Page, email: string): Promise<void> {
  await page.goto("/signup");
  await page.locator("#auth-name").fill("Ada Lovelace");
  await page.locator("#auth-workspace").fill("Ada workspace");
  await page.locator("#auth-email").fill(email);
  await page.locator("#auth-password").fill(PASSWORD);
  await page.locator('form button[type="submit"]').click();
  await page.waitForURL(/\/app(\/|$)/, { timeout: 20_000 });
  await dismissConsent(page);
}

async function inViewport(page: Page, selector: string, name: string): Promise<void> {
  const box = await page.locator(selector).boundingBox();
  expect(box, `${name} has no box`).not.toBeNull();
  const viewport = page.viewportSize();
  expect(viewport, "viewport size is unknown").not.toBeNull();
  if (!box || !viewport) return;
  expect(box.y, `${name} starts above the viewport`).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height, `${name} ends below the viewport`).toBeLessThanOrEqual(
    viewport.height + 1
  );
}

test("the AI page keeps its composer and model connection inside the viewport", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await signUp(page, `ai-layout.${Date.now()}@example.test`);
  await page.goto("/app/ai");

  // The composer is the place a person writes; it must be fully visible.
  const composer = page.locator(".chat-composer textarea").first();
  await expect(composer).toBeVisible();
  await inViewport(page, ".chat-composer", "composer");
  await composer.fill("Bonjour");
  await expect(composer).toHaveValue("Bonjour");

  // The only door to connecting a model is the sidebar footer.
  const small = (page.viewportSize()?.width ?? 1400) <= 900;
  if (small) {
    await page.getByRole("button", { name: /show history/i }).click();
  }
  const connect = page
    .locator(".chat-sidebar-foot button")
    .filter({ hasText: /connect a model|connecter un modèle/i });
  await expect(connect).toBeVisible();
  await inViewport(page, ".chat-sidebar-foot", "sidebar footer");

  // And the dialog it opens must expose its form: provider grid, key field and
  // actions all reachable (the dialog itself scrolls, the page must not clip it).
  await connect.click();
  const dialog = page.locator(".chat-dialog");
  await expect(dialog).toBeVisible();
  await inViewport(page, ".chat-dialog", "model dialog");
  await expect(dialog.locator(".keyguide-grid")).toBeVisible();

  // The bottom of the dialog holds the key field and the Connect button. Both must
  // be reachable by scrolling inside the dialog, and land inside the viewport.
  const keyInput = dialog.locator('input[type="password"]');
  await keyInput.scrollIntoViewIfNeeded();
  await expect(keyInput).toBeVisible();
  await inViewport(page, ".chat-dialog input[type=password]", "key field");

  const connectButton = dialog.getByRole("button", { name: /^connect$|^connecter$/i });
  await connectButton.scrollIntoViewIfNeeded();
  await expect(connectButton).toBeVisible();
  const buttonBox = await connectButton.boundingBox();
  const viewport = page.viewportSize();
  expect(buttonBox).not.toBeNull();
  expect(viewport).not.toBeNull();
  if (buttonBox && viewport) {
    expect(buttonBox.y + buttonBox.height).toBeLessThanOrEqual(viewport.height + 1);
  }
});

test("after a first message the docked composer stays inside the viewport", async ({ page }) => {
  test.setTimeout(90_000);
  await signUp(page, `ai-docked.${Date.now()}@example.test`);
  await page.goto("/app/ai");

  // Sending without a connected model keeps the question and opens the model
  // dialog — the exact path the complaint describes. Close it and look at the
  // conversation state: the composer is now docked at the bottom of the column.
  await page.locator(".chat-composer textarea").first().fill("Quel est l'état du projet ?");
  await page.locator(".chat-send").click();
  const dialog = page.locator(".chat-dialog");
  await expect(dialog).toBeVisible();
  await page.locator(".chat-dialog .chat-icon-btn").first().click();
  await expect(dialog).toHaveCount(0);

  await expect(page.locator(".chat-msg-user").first()).toBeVisible();
  await expect(page.locator(".chat-composer-zone.is-docked")).toBeVisible();
  await inViewport(page, ".chat-composer-zone.is-docked", "docked composer");
  await page.locator(".chat-composer-zone.is-docked textarea").fill("Encore");
  await expect(page.locator(".chat-composer-zone.is-docked textarea")).toHaveValue("Encore");
});

test("a short window does not clip the composer or the model connection", async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1280, height: 560 });
  await signUp(page, `ai-short.${Date.now()}@example.test`);
  await page.goto("/app/ai");

  await inViewport(page, ".chat-composer", "composer");
  await inViewport(page, ".chat-sidebar-foot", "sidebar footer");
});

test("the chat shell fills the frame instead of leaving its bottom strip dead", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await signUp(page, `ai-fill.${Date.now()}@example.test`);
  await page.goto("/app/ai");

  await expect(page.locator(".chat-shell")).toBeVisible();
  const boxes = await page.evaluate(() => {
    const frame = document.querySelector(".app-frame")?.getBoundingClientRect();
    const body = document.querySelector(".app-body")?.getBoundingClientRect();
    const shell = document.querySelector(".chat-shell")?.getBoundingClientRect();
    return frame && body && shell
      ? { frameBottom: frame.bottom, bodyBottom: body.bottom, shellBottom: shell.bottom }
      : null;
  });
  expect(boxes).not.toBeNull();
  if (boxes) {
    // The shell must end exactly where the content column ends: no dead strip
    // from .app-main padding, and nothing pushed under the mobile tabbar.
    expect(Math.abs(boxes.bodyBottom - boxes.shellBottom)).toBeLessThanOrEqual(1);
    expect(boxes.bodyBottom).toBeLessThanOrEqual(boxes.frameBottom + 1);
  }
});

test("a landscape phone can reach the composer and the connect action", async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 740, height: 360 });
  await signUp(page, `ai-landscape.${Date.now()}@example.test`);
  // The suite runs with an included model, where nobody needs this action. A deployment
  // without one is where the greeting must offer it.
  await page.route(/\/api\/v1\/ai\/usage\?/, (route) =>
    route.fulfill({
      json: {
        period: { from: "2026-11-01T00:00:00.000Z", to: "2026-11-29T09:00:00.000Z" },
        managed: { calls: 0, input: 0, output: 0, turns: 0, callsPerMonth: null },
        personal: { calls: 0, input: 0, output: 0, turns: 0 },
        pricing: "non tarifé",
      },
    })
  );
  await page.goto("/app/ai");

  // The greeting may be taller than a 360px landscape viewport; it must scroll
  // rather than clip. The composer and the connect CTA are the two controls at
  // issue, so each must be reachable and land fully inside the viewport.
  await page.locator(".chat-composer").scrollIntoViewIfNeeded();
  await inViewport(page, ".chat-composer", "composer");

  const cta = page.locator(".chat-connect-cta");
  await expect(cta).toBeVisible();
  await cta.scrollIntoViewIfNeeded();
  const box = await cta.boundingBox();
  const viewport = page.viewportSize();
  expect(box).not.toBeNull();
  if (box && viewport) {
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.y + box.height).toBeLessThanOrEqual(viewport.height + 1);
  }

  await cta.click();
  await expect(page.locator(".chat-dialog")).toBeVisible();
});
