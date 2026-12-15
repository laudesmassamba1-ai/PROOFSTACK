import { mkdirSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import { dismissConsent } from "./consent";

/**
 * Paying for a plan, with the test payment provider.
 *
 * Two promises are at stake: a plan is active only after the server verified the payment,
 * and no page of ours ever asks for a card number.
 */

// Each test signs up first, which is slow on a loaded machine.
test.describe.configure({ timeout: 120_000 });

const PASSWORD = "correct-horse-battery-staple";
/** Anything a browser, or a person, would take for a card field. */
const CARD_FIELDS =
  'input[autocomplete^="cc-"], input[name*="cardnumber" i], input[name*="cvv" i], input[name*="cvc" i], input[name*="expiry" i], iframe[src*="card" i]';

async function open(page: Page, label: string, locale: "fr" | "en"): Promise<void> {
  await page.addInitScript((value) => {
    window.localStorage.setItem("proofcore.locale", value);
    window.localStorage.setItem("proofcore.da", "dark");
  }, locale);
  await page.goto("/signup");
  await page.locator("#auth-name").fill("Ada Lovelace");
  await page.locator("#auth-workspace").fill("Ada workspace");
  await page
    .locator("#auth-email")
    .fill(`${label}.${Date.now()}.${Math.floor(Math.random() * 1e6)}@example.test`);
  await page.locator("#auth-password").fill(PASSWORD);
  await page.locator('form button[type="submit"]').click();
  await page.waitForURL(/\/app(\/|$)/, { timeout: 20_000 });
  await dismissConsent(page);
}

async function noCardField(page: Page): Promise<void> {
  await expect(page.locator(CARD_FIELDS)).toHaveCount(0);
  await expect(page.getByLabel(/numéro de carte|card number|cvv|cvc|expir/i)).toHaveCount(0);
}

/** Nobody pays without ticking the terms of sale: the button stays closed until then. */
async function acceptTerms(page: Page): Promise<void> {
  const submit = page.locator(".pay-submit");
  await expect(submit).toBeDisabled();
  await page.getByRole("checkbox", { name: /conditions de vente|terms of sale/ }).check();
  await expect(submit).toBeEnabled();
}

async function noOverflow(page: Page): Promise<void> {
  const extra = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth
  );
  expect(extra).toBeLessThanOrEqual(0);
}

test("card: test notice, secure-page wording, settle, plan active", async ({ page }) => {
  await open(page, "pay-card", "fr");
  await page.goto("/app/billing");
  await page.getByRole("button", { name: "Passer à Developer" }).click();
  await expect(page).toHaveURL(/\/app\/billing\/checkout\?plan=developer&period=monthly/);

  await expect(page.getByRole("radio", { name: /Carte bancaire/ })).toBeChecked();
  await expect(page.getByText("Paiement de test.")).toBeVisible();
  await expect(page.getByText(/PROOFCORE ne les voit jamais/)).toBeVisible();
  await noCardField(page);

  // The amount follows the period, from the catalogue.
  const amount = page.getByTestId("pay-amount");
  const monthly = await amount.innerText();
  await page.getByRole("button", { name: "Un an" }).click();
  await expect(amount).not.toHaveText(monthly);
  await page.getByRole("button", { name: "Un mois" }).click();
  await expect(amount).toHaveText(monthly);

  await acceptTerms(page);
  await page.getByRole("button", { name: "Payer par carte sur la page sécurisée" }).click();
  await expect(page).toHaveURL(/\/checkout\/return\?intent=/);
  await expect(page.getByRole("heading", { name: "Paiement en attente" })).toBeVisible();
  // Coming back from a payment page proves nothing: nothing is active yet.
  await expect(page.getByText(/est active/)).toHaveCount(0);
  await noCardField(page);

  await page.getByRole("button", { name: "réussi", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Paiement confirmé" })).toBeVisible();
  await expect(page.getByText("L'offre Developer est active.")).toBeVisible();
  await page.getByRole("link", { name: "Voir la facturation" }).click();
  await expect(page.getByText("L'accès payant est actif")).toBeVisible();

  // The same plan cannot be paid twice.
  await page.goto("/app/billing/checkout?plan=developer&period=monthly");
  await expect(page.getByText(/Vous n'avez rien à payer/)).toBeVisible();
  await expect(page.getByRole("button", { name: /Payer par carte/ })).toBeDisabled();
});

test("card: a cancelled payment grants nothing and can be started again", async ({ page }) => {
  await open(page, "pay-cancel", "en");
  await page.goto("/app/billing/checkout?plan=developer&period=monthly");
  const pay = page.getByRole("button", { name: "Pay by card on the secure page" });
  await acceptTerms(page);
  await pay.click();
  await page.getByRole("button", { name: "cancelled", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Payment cancelled" })).toBeVisible();
  await expect(page.getByText(/plan activated/)).toHaveCount(0);

  await page.getByRole("link", { name: "Start the payment again" }).click();
  await acceptTerms(page);
  await pay.click();
  await expect(page.getByRole("heading", { name: "Payment pending" })).toBeVisible();
  await page.getByRole("button", { name: "success", exact: true }).click();
  await expect(page.getByText("Developer plan activated.")).toBeVisible();
});

test("mobile money: keyboard choice, phone errors, then a request to the phone", async ({
  page,
}) => {
  await open(page, "pay-momo", "fr");
  await page.goto("/app/billing/checkout?plan=developer&period=monthly");
  await page.getByRole("radio", { name: /Carte bancaire/ }).focus();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("radio", { name: /Mobile Money/ })).toBeChecked();

  const send = page.getByRole("button", { name: "Envoyer la demande sur mon téléphone" });
  const phone = page.getByLabel("Numéro de téléphone");
  await acceptTerms(page);
  await send.click();
  await expect(page.getByText("Saisissez le numéro du compte Mobile Money.")).toBeVisible();
  await expect(phone).toBeFocused();
  await expect(phone).toHaveAttribute("aria-invalid", "true");
  await phone.fill("12ab");
  await send.click();
  await expect(page.getByText(/Ce numéro n'est pas valide/)).toBeVisible();
  await expect(page).toHaveURL(/\/checkout\?plan=/);
  await noCardField(page);

  // The wallet's country decides the currency.
  await page.getByLabel("Pays").selectOption("CG");
  await expect(page.getByTestId("pay-amount")).toContainText(/FCFA/);
  await phone.fill("+242 06 000 00 00");
  const request = page.waitForRequest("**/api/v1/checkout/start");
  await send.click();
  expect((await request).postDataJSON()).toMatchObject({
    method: "mobile_money",
    currency: "XAF",
    country: "CG",
    network: "sandbox_mobile_cg",
  });
  await expect(page.getByRole("heading", { name: "Paiement en attente" })).toBeVisible();
});

test("a non-empty provider URL is followed; an unsafe one is not", async ({ page }) => {
  await open(page, "pay-redirect", "en");
  let redirectUrl = "javascript:alert(1)";
  await page.route("**/api/v1/checkout/start", (route) =>
    route.fulfill({ status: 201, json: { intent: { id: "int_unknown" }, redirectUrl } })
  );
  await page.route("https://pay.saspay.me/**", (route) =>
    route.fulfill({ contentType: "text/html", body: "<h1>Hosted page stub</h1>" })
  );
  const pay = page.getByRole("button", { name: "Pay by card on the secure page" });
  await page.goto("/app/billing/checkout?plan=developer&period=monthly");
  await acceptTerms(page);
  await pay.click();
  await expect(page.getByRole("heading", { name: "Payment not found" })).toBeVisible();

  redirectUrl = "https://pay.saspay.me/checkout/stub";
  await page.goto("/app/billing/checkout?plan=developer&period=monthly");
  await acceptTerms(page);
  await pay.click();
  await expect(page.getByRole("heading", { name: "Hosted page stub" })).toBeVisible();
});

test("no page asks for a card, and signed-in pricing leads to the checkout", async ({ page }) => {
  await open(page, "pay-nocard", "en");
  for (const path of ["/app/billing", "/app/settings", "/app/billing/checkout?plan=team"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await noCardField(page);
  }
  await page.goto("/pricing");
  await noCardField(page);
  await page.locator('a[href^="/app/billing/checkout?plan=developer"]').click();
  await expect(page.getByRole("heading", { name: "Pay for Developer" })).toBeVisible();
});

test("the checkout holds at 1440, 768 and 390 px", async ({ page }, info) => {
  await open(page, "pay-sizes", "fr");
  const shots = process.env.CHECKOUT_SHOTS;
  if (shots) mkdirSync(shots, { recursive: true });
  const shoot = async (name: string, width: number) => {
    await noOverflow(page);
    if (shots && info.project.name === "desktop")
      await page.screenshot({
        path: `${shots}/${name}-${width}.png`,
        fullPage: true,
        animations: "disabled",
      });
  };
  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/app/billing/checkout?plan=developer&period=monthly");
    await expect(page.getByRole("radio", { name: /Carte bancaire/ })).toBeChecked();
    await shoot("carte", width);
    await page.getByRole("radio", { name: /Mobile Money/ }).check();
    await acceptTerms(page);
    await page.getByRole("button", { name: /Envoyer la demande/ }).click();
    await expect(page.getByText("Saisissez le numéro du compte Mobile Money.")).toBeVisible();
    await shoot("mobile-money", width);
  }
  await page.getByRole("radio", { name: /Carte bancaire/ }).check();
  await page.getByRole("button", { name: /Payer par carte/ }).click();
  await expect(page.getByRole("heading", { name: "Paiement en attente" })).toBeVisible();
  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await shoot("attente", width);
  }
  await page.getByRole("button", { name: "réussi", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Paiement confirmé" })).toBeVisible();
  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await shoot("confirme", width);
  }
});
