import { expect, type Page, test } from "@playwright/test";
import { dismissConsent } from "./consent";

/** Settings: an unconfirmed address can ask for its link, and the page says what happened. */

const REQUEST = "**/api/account/verify-email/request";

async function openSettings(page: Page): Promise<string> {
  const email = `confirm.${Date.now()}.${Math.floor(Math.random() * 1e6)}@example.test`;
  await page.addInitScript(() => window.localStorage.setItem("proofcore.locale", "fr"));
  await page.goto("/signup");
  await page.locator("#auth-name").fill("Ada Confirme");
  await page.locator("#auth-workspace").fill("Espace");
  await page.locator("#auth-email").fill(email);
  await page.locator("#auth-password").fill("correct-horse-battery-staple");
  await page.locator('form button[type="submit"]').click();
  await page.waitForURL(/\/app(\/|$)/, { timeout: 20_000 });
  await dismissConsent(page);
  await page.goto("/app/settings");
  return email;
}

test("a server without e-mail never claims a link was sent", async ({ page }) => {
  await openSettings(page);
  const account = page.locator("#account");
  await account.getByRole("button", { name: "Recevoir le lien" }).click();
  await expect(account.getByRole("status")).toContainText("Le lien n'est pas parti");
  await expect(account.getByRole("button", { name: "Recevoir le lien" })).toBeEnabled();
});

test("a sent link is announced with its address, and the row leaves once confirmed", async ({
  page,
}) => {
  const email = await openSettings(page);
  const account = page.locator("#account");
  // The suite has no mail server: only its answer is played here.
  await page.route(REQUEST, (route) =>
    route.fulfill({ json: { ok: true, alreadyVerified: false, delivered: true } })
  );
  await account.getByRole("button", { name: "Recevoir le lien" }).click();
  await expect(account.getByRole("status")).toContainText(`Lien envoyé à ${email}`);
  await expect(account.getByRole("button", { name: "Renvoyer le lien" })).toBeEnabled();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true
  );

  // The link was opened in another tab: coming back re-reads the account.
  await page.route("**/api/auth/session", async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    body.user.emailVerified = true;
    await route.fulfill({ response, json: body });
  });
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(account.getByText("Confirmez votre adresse")).toHaveCount(0);
  await expect(account.getByText("Vérifiée", { exact: true })).toBeVisible();
});

test("a dead link leads to a new one", async ({ page }) => {
  await page.addInitScript(() => window.localStorage.setItem("proofcore.locale", "fr"));
  await page.goto("/verify-email#token=this-token-was-already-used-once");
  await expect(page.getByText("Ce lien a expiré ou a déjà servi.")).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Demandez un nouveau lien dans vos paramètres" })
  ).toHaveAttribute("href", "/app/settings");
});
