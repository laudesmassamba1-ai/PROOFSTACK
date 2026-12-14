import { expect, type Page, test } from "@playwright/test";
import { dismissConsent } from "./consent";

/**
 * La fenêtre qui s'ouvre pendant une analyse.
 *
 * Trois choses doivent être vraies, et une seule suffirait à mentir :
 *
 *  - elle s'ouvre **au départ** de la requête, pas après la réponse ;
 *  - chaque étape affichée vient du flux du serveur (`POST /api/v1/audits/stream`),
 *    qui écrit un événement après avoir atteint l'étape ;
 *  - les sections et les dimensions sont comptées sur la page réellement reçue.
 *
 * Le site analysé est la fixture de la suite, servie par l'API : la page est
 * volontairement imparfaite (pas de `lang`, pas de viewport, pas de `h1`), donc les
 * comptes attendus sont connus d'avance et vérifiables à la main dans le fichier.
 */

const PASSWORD = "correct-horse-battery-staple";
const API_ORIGIN = `http://localhost:${process.env.E2E_API_PORT ?? 8788}`;
const FIXTURE = `${API_ORIGIN}/__fixture/`;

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

/** Le nombre affiché à côté d'un titre de compteur (h1, h2…), sans dépendre du français. */
async function countOf(page: Page, label: string): Promise<string | null> {
  return page.evaluate((wanted) => {
    const chips = [...document.querySelectorAll(".analysis-count")];
    const chip = chips.find(
      (entry) => entry.querySelector(".analysis-count-label")?.textContent?.trim() === wanted
    );
    return chip?.querySelector(".analysis-count-value")?.textContent?.trim() ?? null;
  }, label);
}

test.describe("la fenêtre d'analyse", () => {
  test("s'ouvre au départ, lit le flux du serveur, et compte la page reçue", async ({ page }) => {
    test.setTimeout(120_000);
    await signUp(page, `fenetre.${Date.now()}@example.test`);
    await page.goto("/app/start");
    await page.locator("#start-url").fill(FIXTURE);

    // Le flux est la source des étapes : on le suit pour prouver qu'il a servi.
    const streamRequest = page.waitForRequest(
      (request) => request.url().endsWith("/api/v1/audits/stream") && request.method() === "POST",
      { timeout: 20_000 }
    );

    await page.getByRole("button", { name: /^(run the scan|lancer le scan)$/i }).click();

    const request = await streamRequest;
    expect(request.postDataJSON().url).toBe(FIXTURE);

    // La fenêtre est montée dès le clic. La fixture répond en une seconde, donc on ne
    // peut pas affirmer ici qu'elle est visible *avant* la réponse : le test du refus
    // (plus bas) couvre ce cas, où la requête échoue et la fenêtre reste en place.
    const window = page.locator(".analysis-window");
    await expect(window).toBeVisible({ timeout: 10_000 });

    // Le site s'ouvre dans le cadre, en même temps que la mesure.
    const frame = page.locator("iframe.analysis-frame");
    await expect(frame).toHaveAttribute("src", FIXTURE);

    // Les étapes sont celles du serveur, avec leur détail mesuré.
    await expect(
      window.locator(".analysis-step-detail").filter({ hasText: /HTTP 200/ })
    ).toBeVisible({ timeout: 60_000 });

    // Les comptes viennent de la fixture : 0 `h1`, 1 `h2`, 1 image avec son `alt`.
    await expect(window.getByText(/structure/i).first()).toBeVisible();
    expect(await countOf(page, "h1")).toBe("0");
    expect(await countOf(page, "h2")).toBe("1");
    expect(await countOf(page, "images")).toBe("1");
    expect(await countOf(page, "images with alt")).toBe("1");

    // Pas de viewport dans la fixture : la fenêtre le dit, sans le maquiller.
    await expect(window.locator(".analysis-checks li[data-ok='false']").first()).toBeVisible();

    // La fermeture ne touche pas au rapport : il est déjà là, au-dessus.
    await window.locator(".analysis-close").click();
    await expect(page.locator(".analysis-window")).toHaveCount(0);
    await expect(page.locator(".ws-report-head h2")).toContainText(/à corriger|to fix/i);
  });

  test("montre ce que le navigateur voit, garde chaque image, et refuse une image étrangère", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await signUp(page, `images.${Date.now()}@example.test`);

    // Deux vrais JPEG, pris par le navigateur du test : celui de la suite n'en a pas côté
    // serveur. Le reste du flux est celui du serveur, sans modification.
    const shot = async () =>
      `data:image/jpeg;base64,${(await page.screenshot({ type: "jpeg", quality: 30 })).toString("base64")}`;
    const desktop = await shot();
    await page.goto("/app/start");
    const phone = await shot();
    const view = (message: object) => `data: ${JSON.stringify({ type: "view", ...message })}\n\n`;
    await page.route("**/api/v1/audits/stream", async (route) => {
      const response = await route.fetch();
      const body = (await response.text()).replace('"browser":false', '"browser":true');
      const at = body.lastIndexOf("data: ", body.indexOf('"type":"result"'));
      const pictures =
        view({ picture: desktop, url: FIXTURE, device: "desktop" }) +
        view({ picture: phone, url: FIXTURE, device: "phone" }) +
        view({ picture: "https://elsewhere.example/spy.png", url: FIXTURE, device: "desktop" });
      await route.fulfill({ response, body: body.slice(0, at) + pictures + body.slice(at) });
    });

    await page.locator("#start-url").fill(FIXTURE);
    await page.getByRole("button", { name: /^(run the scan|lancer le scan)$/i }).click();

    const window = page.locator(".analysis-window");
    const picture = window.locator("img.analysis-shot");
    await expect(picture).toHaveAttribute("src", phone, { timeout: 60_000 });
    await expect(window.locator(".analysis-device")).toHaveAttribute("data-device", "phone");
    expect(await picture.evaluate((node: HTMLImageElement) => node.naturalWidth)).toBeGreaterThan(
      0
    );
    await expect(window.locator("iframe")).toHaveCount(0);

    // Deux images, pas trois : une adresse distante n'entre jamais dans la fenêtre.
    const film = window.locator(".analysis-film button");
    await expect(film).toHaveCount(2);
    await expect(page.locator(".ws-report-head h2")).toBeVisible();
    await film.first().click();
    await expect(picture).toHaveAttribute("src", desktop);

    // Le scan est fini et la fenêtre est toujours là.
    await expect(window).toBeVisible();
  });

  test("un refus du serveur s'affiche dans la fenêtre, pas seulement dans la page", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await signUp(page, `fenetre-refus.${Date.now()}@example.test`);
    await page.goto("/app/start");
    // `file://` n'est pas une adresse scannable : le serveur refuse avant tout accès.
    await page.locator("#start-url").fill("http://localhost:1/nowhere");
    await page.getByRole("button", { name: /^(run the scan|lancer le scan)$/i }).click();

    const window = page.locator(".analysis-window");
    await expect(window).toBeVisible({ timeout: 10_000 });
    await expect(window.locator(".analysis-error")).toBeVisible({ timeout: 60_000 });
    // La fenêtre reste ouverte : fermer un refus avant qu'il soit lu serait le cacher.
    await expect(window.locator(".analysis-close")).toBeVisible();
  });
});
