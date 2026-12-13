import { expect, type Page, test } from "@playwright/test";
import { dismissConsent } from "./consent";

/**
 * L'audit de fichiers : le dossier donné, analysé dans la page.
 *
 * Ce que ces tests tiennent :
 *
 *  - un dossier réel déposé produit des constats qui nomment le fichier, la ligne et la
 *    raison, et ce verdict s'appuie sur les octets choisis, pas sur une promesse ;
 *  - un binaire est compté comme ignoré, jamais deviné ;
 *  - **aucun fichier n'est envoyé** : aucune requête vers les routes d'analyse ne part
 *    après la sélection. C'est la promesse de l'écran, donc elle se vérifie.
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

const BROKEN_HTML = [
  "<!doctype html>",
  "<html>",
  "<head><title>Accueil</title></head>",
  "<body>",
  '<img src="logo.png">',
  '<script src="http://cdn.example.com/app.js"></script>',
  "</body>",
  "</html>",
].join("\n");

const CLEAN_HTML = [
  "<!doctype html>",
  '<html lang="fr">',
  '<head><meta name="viewport" content="width=device-width, initial-scale=1"></head>',
  "<body><h1>Bonjour</h1>",
  '<img src="logo.png" alt="Logo de la maison">',
  "</body>",
  "</html>",
].join("\n");

test.describe("un dossier analysé sans serveur", () => {
  test("produit des constats nommés, et n'envoie aucun fichier", async ({ page }) => {
    test.setTimeout(90_000);
    await signUp(page, `files.${Date.now()}@example.test`);
    await page.goto("/app/files");

    // La promesse est affichée avant tout choix.
    await expect(page.locator(".files-drop")).toBeVisible();
    await expect(page.getByText(/aucune requête réseau|no network request/i)).toBeVisible();

    // Après la sélection, aucune de ces routes ne doit être appelée.
    const sent: string[] = [];
    page.on("request", (request) => {
      const url = request.url();
      if (/\/api\/v1\/(?:audits|runs|analyses|ai|controls)/.test(url)) sent.push(url);
    });

    await page.locator("#files-input").setInputFiles([
      { name: "index.html", mimeType: "text/html", buffer: Buffer.from(BROKEN_HTML) },
      { name: ".env", mimeType: "text/plain", buffer: Buffer.from("TOKEN=secret-de-test\n") },
      {
        name: "logo.bin",
        mimeType: "application/octet-stream",
        buffer: Buffer.from([0, 1, 2, 3, 0, 255, 0, 7]),
      },
    ]);

    // La synthèse compte ce qui a été lu et ce qui a été ignoré.
    const summary = page.locator(".files-summary");
    await expect(summary).toBeVisible();
    await expect(summary.locator(".files-summary-value").nth(0)).toHaveText("2");
    await expect(summary.locator(".files-summary-value").nth(3)).toHaveText("1");

    // Chaque constat nomme sa règle, son fichier et sa raison.
    const findings = page.locator(".files-finding");
    expect(await findings.count()).toBeGreaterThanOrEqual(4);
    for (const label of [
      /langue non déclarée|no language declared/i,
      /image sans alt|image without alt/i,
      /fichier d'environnement|environment file/i,
    ]) {
      await expect(page.getByText(label).first()).toBeVisible();
    }
    // La ligne de l'image est celle du fichier donné.
    await expect(page.getByText(/ligne 5|line 5/i).first()).toBeVisible();
    await expect(page.locator(".files-verdict")).toHaveAttribute("data-blocked", "true");

    await page.waitForTimeout(600);
    expect(sent, `requêtes parties : ${sent.join(", ")}`).toHaveLength(0);
  });

  test("ne signale rien sur des fichiers corrects, et le dit sans promettre l'absence de défaut", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await signUp(page, `files-clean.${Date.now()}@example.test`);
    await page.goto("/app/files");

    await page
      .locator("#files-input")
      .setInputFiles([
        { name: "clean.html", mimeType: "text/html", buffer: Buffer.from(CLEAN_HTML) },
      ]);

    await expect(page.locator(".files-summary")).toBeVisible();
    await expect(page.locator(".files-verdict")).toHaveAttribute("data-blocked", "false");
    await expect(page.locator(".files-finding")).toHaveCount(0);
    // L'écran refuse de conclure au-delà de ses règles.
    await expect(page.getByText(/pas une preuve d'absence|not proof there is none/i)).toBeVisible();
  });

  test("trouve un secret dans du code, avec le fichier et la ligne", async ({ page }) => {
    test.setTimeout(90_000);
    await signUp(page, `files-secret.${Date.now()}@example.test`);
    await page.goto("/app/files");

    await page.locator("#files-input").setInputFiles([
      {
        name: "src/config.ts",
        mimeType: "text/typescript",
        buffer: Buffer.from("export const key = 'sk_live_abcdefghijklmnop';\n"),
      },
    ]);

    // Le libellé apparaît deux fois : le titre de la règle et le fait observé. C'est
    // le premier que la personne lit.
    await expect(page.getByText(/clé stripe de production|stripe live key/i).first()).toBeVisible();
    await expect(page.getByText(/ligne 1|line 1/i).first()).toBeVisible();
    await expect(page.getByText("src/config.ts").first()).toBeVisible();
  });
});
