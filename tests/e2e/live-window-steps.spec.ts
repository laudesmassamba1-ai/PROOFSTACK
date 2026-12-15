import { expect, type Page, test } from "@playwright/test";
import { dismissConsent } from "./consent";

/**
 * The live window of a site scan says what is done, step by step: the sign-in, then each
 * page. This suite's server has no browser, so the trail is text and the window says why
 * there is no picture.
 */
const SITE = `http://localhost:${process.env.E2E_API_PORT ?? 8788}/__private/`;
const PASSWORD = "open sesame";

async function subscriber(page: Page): Promise<void> {
  await page.goto("/signup");
  await page.locator("#auth-name").fill("Ada Lovelace");
  await page.locator("#auth-workspace").fill("Ada workspace");
  await page.locator("#auth-email").fill(`livesteps.${Date.now()}@example.test`);
  await page.locator("#auth-password").fill("correct-horse-battery-staple");
  await page.locator('form button[type="submit"]').click();
  await page.waitForURL(/\/app(\/|$)/, { timeout: 20_000 });
  await dismissConsent(page);
  await page.goto("/app/billing");
  await page.getByRole("button", { name: /Upgrade to Developer/i }).click();
  await page.getByRole("checkbox", { name: /terms of sale/i }).check();
  await page.getByRole("button", { name: "Pay by card on the secure page" }).click();
  await page.getByRole("button", { name: /^success$/i }).click();
  await page.getByRole("link", { name: "View billing" }).click({ timeout: 15_000 });
  await expect(page.getByText(/Paid access is active/i)).toBeVisible({ timeout: 15_000 });
}

async function signInAndScan(page: Page, password: string): Promise<void> {
  const dialog = page.getByRole("dialog", { name: "This site asks you to sign in" });
  await expect(dialog).toBeVisible({ timeout: 90_000 });
  await dialog.getByLabel("Email or username").fill("member@example.test");
  await dialog.getByLabel("Password", { exact: true }).fill(password);
  await dialog.getByRole("button", { name: "Sign in and continue" }).click();
}

test("the window shows the sign-in, then each page, and stays", async ({ page }) => {
  test.setTimeout(150_000);
  await subscriber(page);
  await page.goto("/app/start");
  await page.locator("#start-url").fill(SITE);
  await page.getByRole("button", { name: "Run the scan" }).click();
  await signInAndScan(page, PASSWORD);

  const window = page.locator(".analysis-window");
  const trail = window.getByRole("list", { name: "Path taken" });
  await expect(trail.getByText("Report ready")).toBeVisible({ timeout: 90_000 });

  // In the order it happened: the public pages, the form, the page reached, the private pages.
  const lines = await trail.locator(".scan-trail-name").allTextContents();
  const form = lines.indexOf("Opens the sign-in page");
  expect(lines.indexOf("Opens /__private/login")).toBeLessThan(form);
  expect(lines.indexOf("Opens /__private/login")).toBeGreaterThanOrEqual(0);
  expect(lines.slice(form, form + 4)).toEqual([
    "Opens the sign-in page",
    "Fills in the username and password (masked)",
    "Submits the form",
    "Signed in: lands on /__private/dashboard",
  ]);
  for (const path of ["dashboard", "clients", "invoices"]) {
    expect(lines.indexOf(`Opens /__private/${path}`), path).toBeGreaterThan(form + 3);
  }
  expect(lines.at(-2)).toBe("Checks every page");
  expect(lines.at(-1)).toBe("Report ready");
  await expect(trail.getByText("Clients", { exact: true })).toBeAttached();
  await expect(trail.locator('[data-status="running"], [data-status="failed"]')).toHaveCount(0);
  await expect(window.locator(".scan-trail-progress")).toHaveText(/^\d pages opened$/);

  // No browser here: said, and nothing pretends to be a picture.
  await expect(window.getByText("Pictures need the local engine")).toBeVisible();
  await expect(window.locator("img, iframe")).toHaveCount(0);
  await expect(trail.getByRole("button")).toHaveCount(0);

  // The report is below and the window is still there: only the person closes it.
  await expect(page.locator(".ws-report-head h2")).toBeVisible();
  await page.waitForTimeout(3_000);
  await expect(window).toBeVisible();
  const above = await page.evaluate(() => {
    const end = document.querySelector(".analysis-window")?.getBoundingClientRect().bottom ?? 0;
    const report = document.querySelector(".ws-report-head")?.getBoundingClientRect().top ?? 0;
    return end <= report;
  });
  expect(above, "the window covers nothing of the report").toBe(true);

  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({ width, height: 844 });
    const over = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth
    );
    expect(over, `overflow at ${width}`).toBeLessThanOrEqual(0);
    const cut = await window.evaluate((box) =>
      [...box.querySelectorAll(".scan-trail-box, .scan-trail, .scan-trail li > *")].some(
        (node) => node.scrollWidth > node.clientWidth + 1
      )
    );
    expect(cut, `cut text at ${width}`).toBe(false);
  }

  const held = await page.evaluate(
    (secret) =>
      [...document.querySelectorAll("*")]
        .filter(
          (node) =>
            [...node.attributes].some((item) => item.value.includes(secret)) ||
            [...node.childNodes].some(
              (child) => child.nodeType === 3 && child.textContent?.includes(secret)
            )
        )
        .map((node) => node.outerHTML.slice(0, 300)),
    PASSWORD
  );
  expect(held, "nothing on the page holds the password").toEqual([]);
  expect(await page.content()).not.toContain(PASSWORD);
  await window.getByRole("button", { name: "Close the analysis window" }).click();
  await expect(window).toHaveCount(0);
});

test("a refused sign-in is a failed step, not a page reached", async ({ page }) => {
  test.setTimeout(120_000);
  await subscriber(page);
  await page.goto("/app/start");
  await page.locator("#start-url").fill(SITE);
  await page.getByRole("button", { name: "Run the scan" }).click();
  await signInAndScan(page, "wrong");

  const trail = page.locator(".analysis-window .scan-trail");
  await expect(trail.locator('[data-key="login:result"]')).toHaveText(
    "Sign-in refused: for now, only the public pages are read",
    { timeout: 90_000 }
  );
  await expect(trail.locator('[data-key="login:result"]')).toHaveAttribute("data-status", "failed");
  await expect(trail.locator('[data-key="login:landed"]')).toHaveCount(0);
});
