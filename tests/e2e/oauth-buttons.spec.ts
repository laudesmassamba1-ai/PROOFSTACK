import { type ChildProcess, spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { expect, type Page, test } from "@playwright/test";

/**
 * "Continuer avec Google" and "Continuer avec GitHub", as a person meets them.
 *
 * The suite's API has no provider credentials: there, no button may appear. The journeys
 * run against a second API (`scripts/e2e-oauth-server.ts`), the same application with
 * made-up credentials and a local consent page. Google and GitHub themselves are never
 * reached: what they really answer stays unproven here.
 */
const WEB_PORT = Number(process.env.E2E_WEB_PORT ?? 5174);
const API = `http://localhost:${process.env.E2E_API_PORT ?? 8788}`;
const OAUTH_PORT = Number(process.env.E2E_OAUTH_PORT ?? 8791);
const OAUTH_API = `http://localhost:${OAUTH_PORT}`;

async function speak(page: Page, locale: "fr" | "en") {
  await page.addInitScript((value) => {
    window.localStorage.setItem("proofcore.locale", value);
    window.localStorage.setItem("proofcore.cookies", "declined");
  }, locale);
}

test.describe("without credentials", () => {
  for (const path of ["/signin", "/signup"]) {
    test(`${path} shows both buttons, and a click says the sign-in is not open yet`, async ({
      page,
    }) => {
      await speak(page, "fr");
      const answer = await page.request.get(`${API}/api/auth/providers`);
      expect((await answer.json()).providers).toEqual({ google: false, github: false });
      // The page has asked and been answered: the absence below is not a request in flight.
      const asked = page.waitForResponse(
        (response) => response.url() === `${API}/api/auth/providers` && response.ok()
      );
      await page.goto(path);
      await asked;
      await page.waitForLoadState("networkidle");
      await expect(page.locator("#auth-email")).toBeVisible();
      // Decided on 2026-12-19: the buttons are always shown. Without keys none of them is a
      // link, so nothing leads to an error page: the click answers in place.
      await expect(page.getByRole("link", { name: /Google|GitHub/ })).toHaveCount(0);
      const google = page.getByRole("button", { name: "Continuer avec Google", exact: true });
      await expect(google).toBeVisible();
      await expect(
        page.getByRole("button", { name: "Continuer avec GitHub", exact: true })
      ).toBeVisible();
      await google.click();
      await expect(
        page.getByRole("status").getByText(/Google n'est pas encore ouverte/)
      ).toBeVisible();
      await expect(page).toHaveURL(new RegExp(`${path}$`));
    });
  }

  test("a failure is said in plain words, never in the words of the address", async ({ page }) => {
    await speak(page, "fr");
    await page.goto("/signin?oauth_error=access_denied");
    await expect(page.getByRole("status").getByText("Vous avez refusé l'accès.")).toBeVisible();
    await page.goto("/signin?oauth_error=Appelez-le-0600");
    await expect(page.getByRole("status").getByText("La connexion n'a pas abouti.")).toBeVisible();
    await expect(page.getByText("0600")).toHaveCount(0);
  });

  for (const width of [360, 390]) {
    test(`the fields stay inside the sheet at ${width} px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 780 });
      for (const locale of ["fr", "en"] as const) {
        await speak(page, locale);
        for (const path of ["/signin", "/signup", "/signup?plan=team"]) {
          await page.goto(path);
          await page.locator("#auth-password").waitFor();
          await page.evaluate(() => document.fonts.ready);
          expect(await outside(page), `${path} ${locale}`).toEqual([]);
        }
      }
    });
  }
});

/** Whatever crosses the inner edges of the sheet, or of the box that frames it. */
async function outside(page: Page): Promise<string[]> {
  // The entrance moves things on purpose: the question is where they come to rest.
  await page.waitForFunction(() =>
    (document.querySelector(".st-auth-body")?.getAnimations({ subtree: true }) ?? []).every(
      (animation) => animation.playState === "finished"
    )
  );
  return page.evaluate(() => {
    const found: string[] = [];
    const body = document.querySelector(".st-auth-body")?.getBoundingClientRect();
    if (!body) return ["no form"];
    for (const element of document.querySelectorAll(".st-auth-body *")) {
      const box = element.getBoundingClientRect();
      if (box.width < 2) continue;
      const name = `${element.tagName.toLowerCase()}#${element.id}.${element.getAttribute("class")}`;
      const over = Math.max(box.right - body.right, body.left - box.left);
      if (over > 1) found.push(`${name} leaves the form by ${over.toFixed(1)} px`);
    }
    for (const control of document.querySelectorAll<HTMLElement>(".st-control, .v2-btn")) {
      const spill = control.scrollWidth - control.clientWidth;
      if (spill > 1) found.push(`${control.className} holds ${spill} px too many`);
    }
    const slide = document.documentElement.scrollWidth - document.documentElement.clientWidth;
    if (slide > 0) found.push(`page slides by ${slide} px`);
    return found;
  });
}

test.describe("with both providers", () => {
  let server: ChildProcess;

  test.beforeAll(async () => {
    server = spawn(
      process.execPath,
      ["--experimental-sqlite", "--import", "tsx/esm", "scripts/e2e-oauth-server.ts"],
      {
        cwd: fileURLToPath(new URL("../../apps/api", import.meta.url)),
        env: {
          ...process.env,
          PORT: String(OAUTH_PORT),
          WEB_ORIGIN: `http://localhost:${WEB_PORT}`,
        },
        stdio: "ignore",
      }
    );
    await expect
      .poll(
        () =>
          fetch(`${OAUTH_API}/health`).then(
            (response) => response.ok,
            () => false
          ),
        { timeout: 40_000 }
      )
      .toBe(true);
  });

  test.afterAll(() => {
    server.kill();
  });

  test.beforeEach(async ({ page }) => {
    // The page keeps its build-time API address; this sends those calls to the second API.
    await page.route(`${API}/**`, (route) =>
      route.continue({ url: route.request().url().replace(API, OAUTH_API) })
    );
  });

  for (const [provider, email] of [
    ["Google", "google.e2e@example.com"],
    ["GitHub", "github.e2e@example.com"],
  ] as const) {
    test(`${provider}: a new person reaches the onboarding, then comes back in`, async ({
      page,
      context,
    }) => {
      await speak(page, "fr");
      await page.goto("/signup");
      const button = page.getByRole("link", { name: `Continuer avec ${provider}`, exact: true });
      await expect(button).toHaveText(`Continuer avec ${provider}`);
      // From the keyboard: the button takes focus and Enter starts the journey.
      await button.focus();
      await expect(button).toBeFocused();
      await page.keyboard.press("Enter");
      await page.getByRole("link", { name: "Allow" }).click();
      await page.waitForURL(/\/app(\/|$|\?)/);

      const session = await context.request.get(`${OAUTH_API}/api/auth/session`);
      const body = await session.json();
      expect(body.user.email).toBe(email);
      expect(body.workspaces).toHaveLength(1);

      await context.clearCookies();
      await page.goto("/signin?next=/app/settings");
      await page.getByRole("link", { name: `Continuer avec ${provider}`, exact: true }).click();
      await page.getByRole("link", { name: "Allow" }).click();
      await page.waitForURL(/\/app\/settings/);
      const again = await (await context.request.get(`${OAUTH_API}/api/auth/session`)).json();
      expect(again.user.id).toBe(body.user.id);
    });
  }

  test("a click before the server has answered waits for it, instead of saying no", async ({
    page,
  }) => {
    await speak(page, "fr");
    let answer = () => {};
    const answered = new Promise<void>((resolve) => {
      answer = resolve;
    });
    await page.route(`${API}/api/auth/providers`, async (route) => {
      await answered;
      await route.continue({ url: route.request().url().replace(API, OAUTH_API) });
    });
    await page.goto("/signin");
    await page.getByRole("button", { name: "Continuer avec Google", exact: true }).click();
    await expect(page.getByText(/pas encore ouverte/)).toHaveCount(0);
    answer();
    await expect(page.getByRole("link", { name: "Allow" })).toBeVisible();
  });

  test("declining brings back to sign-in with a sentence and no session", async ({
    page,
    context,
  }) => {
    await speak(page, "en");
    await page.goto("/signin");
    await page.getByRole("link", { name: "Continue with Google", exact: true }).click();
    await page.getByRole("link", { name: "Deny" }).click();
    await page.waitForURL(/\/signin\?oauth_error=access_denied/);
    await expect(page.getByRole("status").getByText("You declined access.")).toBeVisible();
    const session = await (await context.request.get(`${OAUTH_API}/api/auth/session`)).json();
    expect(session.user).toBeNull();
  });

  for (const width of [360, 390]) {
    test(`the buttons fit at ${width} px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 780 });
      for (const locale of ["fr", "en"] as const) {
        await speak(page, locale);
        for (const path of ["/signin", "/signup"]) {
          await page.goto(path);
          await expect(page.locator(".oauth-btn")).toHaveCount(2);
          await page.evaluate(() => document.fonts.ready);
          expect(await outside(page), `${path} ${locale}`).toEqual([]);
        }
      }
      await page.screenshot({ path: test.info().outputPath("signup.png"), fullPage: true });
    });
  }
});
