import { expect, type Page, test } from "@playwright/test";
import { dismissConsent } from "./consent";

/** A site behind an account: the scan asks for it, signs in, and reads every page. */
const SITE = `http://localhost:${process.env.E2E_API_PORT ?? 8788}/__private/`;

async function signUp(page: Page): Promise<void> {
  await page.goto("/signup");
  await page.locator("#auth-name").fill("Ada Lovelace");
  await page.locator("#auth-workspace").fill("Ada workspace");
  await page.locator("#auth-email").fill(`sitelogin.${Date.now()}@example.test`);
  await page.locator("#auth-password").fill("correct-horse-battery-staple");
  await page.locator('form button[type="submit"]').click();
  await page.waitForURL(/\/app(\/|$)/, { timeout: 20_000 });
  await dismissConsent(page);
}

async function subscribe(page: Page): Promise<void> {
  await page.goto("/app/billing");
  await page.getByRole("button", { name: /Upgrade to Developer/i }).click();
  await page.getByRole("checkbox", { name: /terms of sale/i }).check();
  await page.getByRole("button", { name: "Pay by card on the secure page" }).click();
  await page.getByRole("button", { name: /^success$/i }).click();
  await page.getByRole("link", { name: "View billing" }).click({ timeout: 15_000 });
  await expect(page.getByText(/Paid access is active/i)).toBeVisible({ timeout: 15_000 });
}

async function askForScan(page: Page): Promise<void> {
  await page.goto("/app/start");
  await page.locator("#start-url").fill(SITE);
  await page.getByRole("button", { name: "Run the scan" }).click();
}

test("a subscriber signs in to the site and gets a result for each private page", async ({
  page,
}) => {
  test.setTimeout(240_000);
  await signUp(page);
  await subscribe(page);
  const bodies: string[] = [];
  page.on("request", (request) => {
    if (/\/audits\/(?:stream|questions\/)/.test(request.url())) {
      bodies.push(request.postData() ?? "");
    }
  });
  await askForScan(page);

  const dialog = page.getByRole("dialog", { name: "This site asks you to sign in" });
  // The public pages are read first; the scan then asks, and waits.
  await expect(dialog).toBeVisible({ timeout: 90_000 });
  await expect(dialog).toContainText("2 public pages are read");
  expect(bodies).toHaveLength(1);

  // Nothing typed: the dialog says what is missing and sends nothing.
  await dialog.getByRole("button", { name: "Sign in and continue" }).click();
  await expect(dialog.getByRole("alert")).toBeVisible();
  expect(bodies).toHaveLength(1);

  // A wrong password is said, and asked again.
  await dialog.getByLabel("Email or username").fill("member@example.test");
  await dialog.getByLabel("Password", { exact: true }).fill("wrong");
  await dialog.getByRole("button", { name: "Sign in and continue" }).click();
  await expect(dialog.getByRole("alert")).toContainText("refused", { timeout: 60_000 });

  await dialog.getByLabel("Password", { exact: true }).fill("open sesame");
  await dialog.getByRole("button", { name: "Sign in and continue" }).click();
  const pages = page.locator(".site-pages");
  await expect(pages.getByText("/__private/invoices", { exact: true })).toBeVisible({
    timeout: 120_000,
  });
  await expect(pages.getByText("/__private/clients", { exact: true })).toBeVisible();
  await expect(pages.getByText("/__private/dashboard", { exact: true })).toBeVisible();
  await expect(dialog).toBeHidden();
  await expect(pages).toContainText("Before signing in: 2. After signing in: 3.");
  // One scan, three messages: the question, a wrong answer, the right one. None readable.
  expect(bodies).toHaveLength(3);
  expect(bodies.join()).not.toContain("open sesame");

  // What is wrong on one page opens under that page.
  const invoices = pages.locator("details", {
    has: page.locator("summary", { hasText: "/__private/invoices" }),
  });
  await invoices.locator("summary").click();
  await expect(invoices.locator(".site-page-findings")).toContainText("alternative text");

  // What every page shares is said once, above the pages.
  await expect(pages.getByText("On every page")).toBeVisible();

  // The password went with the scan and stays nowhere in the browser.
  const kept = await page.evaluate(() =>
    JSON.stringify([{ ...localStorage }, { ...sessionStorage }, location.href])
  );
  expect(kept).not.toContain("open sesame");
});

test("without a subscription, the dialog says so and the public page is still scanned", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await signUp(page);
  await askForScan(page);
  const dialog = page.getByRole("dialog", { name: "This site asks you to sign in" });
  await expect(dialog).toBeVisible({ timeout: 30_000 });
  await expect(dialog.getByLabel("Email or username")).toHaveCount(0);
  await expect(dialog.getByRole("link", { name: "See the plans" })).toBeVisible();
  await dialog.getByRole("button", { name: "Public pages only" }).click();
  await expect(page.locator(".ws-report-head h2")).toBeVisible({ timeout: 60_000 });
});
