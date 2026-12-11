import { expect, type Page, test } from "@playwright/test";
import { dismissConsent } from "./consent";

/**
 * Premium interaction guarantees, proven in a real browser.
 *
 * Two behaviours are easy to fake and therefore worth pinning here:
 *
 *  - **Reconnect.** The offline banner must appear from a real failed request, and the
 *    online banner must *not* appear merely because the network came back. Only a
 *    successful re-read may claim the connection is back.
 *  - **Haptics follow the account.** The switch is account-scoped now; a second browser
 *    context (no shared localStorage) must receive the stored value from the session.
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

async function signIn(page: Page, email: string): Promise<void> {
  await page.goto("/signin");
  await page.locator("#auth-email").fill(email);
  await page.locator("#auth-password").fill(PASSWORD);
  await page.locator('form button[type="submit"]').click();
  await page.waitForURL(/\/app(\/|$)/, { timeout: 20_000 });
  await dismissConsent(page);
}

test("a failed request goes offline, and the online banner waits for a real re-read", async ({
  page,
  context,
}) => {
  test.setTimeout(90_000);
  await signUp(page, `reconnect.${Date.now()}@example.test`);
  await page.goto("/app/billing");
  await expect(page.getByRole("heading", { name: /billing/i })).toBeVisible();

  await context.setOffline(true);
  await page.getByRole("button", { name: "Refresh" }).click();
  await expect(page.getByText("Offline.", { exact: false })).toBeVisible();

  // The network is back, but no request has succeeded: claiming "Back online." here
  // would be exactly the false success this test exists to prevent.
  await context.setOffline(false);
  await expect(page.getByText("Back online.", { exact: false })).toHaveCount(0);

  await page.getByRole("button", { name: "Reconnect" }).click();
  await expect(page.getByText("Back online.", { exact: false })).toBeVisible();
  // The notice is transient by design; a permanent toast is noise.
  await expect(page.getByText("Back online.", { exact: false })).toBeHidden({ timeout: 6_000 });
});

test("a device without vibration says so instead of silently accepting the switch", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await page.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, "vibrate", {
      value: undefined,
      configurable: true,
    });
  });
  await signUp(page, `no-vibrate.${Date.now()}@example.test`);
  await page.goto("/app/settings");

  await expect(page.getByTestId("haptics-support")).toContainText(
    "This device does not expose haptic feedback"
  );
  await expect(page.getByRole("button", { name: /haptic feedback.*on/i })).toBeVisible();
});

test("the haptics switch is stored on the account, not only in this browser", async ({
  page,
  browser,
}) => {
  // Two browser contexts, a sign-up and a sign-in: a cold CI machine can spend most of
  // the default 45 s on navigation alone. The assertions themselves stay strict.
  test.setTimeout(90_000);
  const email = `haptics.${Date.now()}@example.test`;
  await signUp(page, email);
  await page.goto("/app/settings");

  const haptics = page.getByRole("button", { name: /haptic feedback.*on/i });
  await expect(haptics).toHaveAttribute("aria-pressed", "true");
  await haptics.click();
  // The button only flips in the API success handler, so seeing "Off" proves the write.
  await expect(page.getByRole("button", { name: /haptic feedback.*off/i })).toHaveAttribute(
    "aria-pressed",
    "false"
  );
  expect(await page.evaluate(() => localStorage.getItem("proofcore.haptics.v1"))).toBe("off");

  const other = await browser.newContext();
  const otherPage = await other.newPage();
  try {
    await otherPage.addInitScript(() => {
      window.localStorage.setItem("proofcore.locale", "en");
      window.localStorage.setItem("proofcore.da", "dark");
    });
    await signIn(otherPage, email);
    // Session apply writes the account value into this context's localStorage.
    await expect
      .poll(() => otherPage.evaluate(() => localStorage.getItem("proofcore.haptics.v1")))
      .toBe("off");
    await otherPage.goto("/app/settings");
    await expect(otherPage.getByRole("button", { name: /haptic feedback.*off/i })).toHaveAttribute(
      "aria-pressed",
      "false"
    );
  } finally {
    await other.close();
  }
});
