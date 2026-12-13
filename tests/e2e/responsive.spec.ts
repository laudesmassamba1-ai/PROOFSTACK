import { expect, type Page, test } from "@playwright/test";
import { dismissConsent } from "./consent";

/**
 * Le moteur de redimensionnement : les écrans à toutes les largeurs, et après un vrai
 * changement de taille.
 *
 * Deux classes de défaut sont cherchées, et ce sont elles qui ont motivé le fichier :
 *
 *  1. **La page déborde.** Une page qui déborde de quelques pixels sur un téléphone
 *     oblige à faire défiler horizontalement, et c'est tout l'écran qui paraît cassé.
 *  2. **La mise en page ne se remet pas.** Une page juste au chargement qui se casse
 *     quand la fenêtre rétrécit — le cas du poste de travail redimensionné, d'un
 *     téléphone tourné, ou d'un panneau de développeur ouvert.
 *
 * Le test ne juge pas l'esthétique : il juge qu'on peut lire et cliquer.
 */

const PASSWORD = "correct-horse-battery-staple";

/** Les largeurs réelles : petits téléphones, téléphones, tablette, portables, grands. */
/**
 * Neuf largeurs couvrent la réalité des écrans, mais 72 chargements d'affilée font
 * tomber la limite anti-abus de l'API (30 requêtes par seconde et par adresse) : le
 * test mesurerait alors des pages vides. La matrice est donc resserrée sur les quatre
 * seuils où une mise en page change, et le reste de l'échelle est couvert par le test
 * de redimensionnement, qui ne recharge pas.
 */
const WIDTHS = [320, 390, 768, 1440];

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

/** Crée un projet réel, pour tester sa fiche et non un écran vide. */
async function createProject(page: Page): Promise<string> {
  return page.evaluate(async () => {
    const session = await (await fetch("/api/auth/session")).json();
    const workspaceId = session.workspaceId ?? session.workspaces?.[0]?.id;
    const response = await fetch("/api/v1/projects", {
      method: "POST",
      headers: { "content-type": "application/json", "x-csrf-token": "1" },
      credentials: "include",
      body: JSON.stringify({
        workspaceId,
        name: "Boutique Vasseur",
        baseUrl: "https://shop.example.com",
        environment: "production",
        enabledModules: ["world", "flow", "exit", "fail", "clean", "offense"],
      }),
    });
    const body = await response.json();
    return body.project?.id ?? body.id ?? "";
  });
}

const overflowOf = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test.describe("les écrans tiennent à toutes les largeurs", () => {
  test("les pages du produit ne débordent à aucune largeur, avec un projet réel", async ({
    page,
  }) => {
    test.setTimeout(300_000);
    await signUp(page, `responsive.${Date.now()}@example.test`);
    const projectId = await createProject(page);
    expect(projectId).not.toBe("");

    const pages = [
      "/app",
      "/app/projects",
      `/app/projects/${projectId}`,
      "/app/files",
      "/app/analyses",
      "/app/remediations",
      "/app/billing",
      "/app/ai",
    ];

    const failures: string[] = [];
    // Un étaggio qui répond 500 est un écran qu'on mesure vide : on le compte. Les deux
    // routes de stockage de projet (`sources`, `ai-audits`) répondent 503 sur un
    // déploiement sans stockage configuré, ce qui est un état d'installation prévu, pas
    // une mise en page cassée — elles sont nommées séparément pour ne pas cacher les
    // autres.
    const storageRoutes = /\/(?:sources|ai-audits)$/;
    const serverErrors: string[] = [];
    page.on("response", (response) => {
      if (response.status() < 500) return;
      const path = new URL(response.url()).pathname;
      if (storageRoutes.test(path)) return;
      serverErrors.push(`${response.status()} ${path}`);
    });

    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 900 });
      for (const path of pages) {
        await page.goto(path, { waitUntil: "domcontentloaded" });
        // Une pause courte : les écrans lisent plusieurs routes au chargement, et
        // enchaîner 32 chargements sans répit déclenche la protection anti-abus.
        await page.waitForTimeout(250);
        await page
          .waitForFunction(
            () => (document.querySelector("main")?.textContent?.trim().length ?? 0) > 40,
            { timeout: 12_000 }
          )
          .catch(() => {});
        const delta = await overflowOf(page);
        if (delta > 1) failures.push(`${path} à ${width}px déborde de ${delta}px`);
      }
    }

    expect(failures, failures.join(" · ")).toHaveLength(0);
    expect(serverErrors, serverErrors.join(" · ")).toHaveLength(0);
  });

  test("un redimensionnement réel, sans rechargement, se remet en place", async ({ page }) => {
    test.setTimeout(180_000);
    await signUp(page, `resize.${Date.now()}@example.test`);
    const projectId = await createProject(page);

    // De bureau à téléphone, puis l'inverse : la page ne doit jamais rester coincée
    // dans la mise en page de la taille précédente.
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`/app/projects/${projectId}`, { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

    const sequence: { width: number; delta: number }[] = [];
    for (const width of [1024, 768, 390, 320, 390, 768, 1440, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      // Une seule frame pour laisser le CSS s'appliquer, pas d'attente arbitraire.
      await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => done(null))));
      sequence.push({ width, delta: await overflowOf(page) });
    }

    const broken = sequence.filter((step) => step.delta > 1);
    expect(
      broken,
      `redimensionnements en défaut : ${broken.map((step) => `${step.width}px (+${step.delta})`).join(", ")}`
    ).toHaveLength(0);

    // Le contenu reste lisible après le retour à la largeur de départ.
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  });

  test("la grille des projets se redistribue sans chevaucher", async ({ page }) => {
    test.setTimeout(120_000);
    await signUp(page, `cards.${Date.now()}@example.test`);
    for (let index = 0; index < 3; index += 1) await createProject(page);

    await page.goto("/app/projects");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page.waitForLoadState("networkidle");

    for (const width of [320, 390, 768, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => done(null))));
      const grid = await page.evaluate(() => {
        const cards = Array.from(
          document.querySelectorAll(".app-project-card, .app-object-card, .app-door")
        ).filter((card) => card.getBoundingClientRect().width > 0);
        const boxes = cards.map((card) => card.getBoundingClientRect());
        let overlaps = 0;
        for (let a = 0; a < boxes.length; a += 1) {
          for (let b = a + 1; b < boxes.length; b += 1) {
            const first = boxes[a];
            const second = boxes[b];
            if (!first || !second) continue;
            const intersects =
              first.left < second.right - 1 &&
              second.left < first.right - 1 &&
              first.top < second.bottom - 1 &&
              second.top < first.bottom - 1;
            if (intersects) overlaps += 1;
          }
        }
        return { cards: boxes.length, overlaps };
      });
      expect(grid.overlaps, `${grid.overlaps} chevauchement(s) à ${width}px`).toBe(0);
    }
  });
});
