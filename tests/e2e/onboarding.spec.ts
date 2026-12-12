import { expect, type Page, test } from "@playwright/test";
import { dismissConsent } from "./consent";

/**
 * The seven-step protocol, walked in a real browser.
 *
 * The unit tests pin the derivation (risk → goal, role → level) and the API pins the
 * persistence, but neither can see what the person sees: a step that renders, a button
 * that is enabled only once the answers exist, a "later" that actually leaves. The
 * walk below uses a `local` target on purpose — that path has no page to scan, so the
 * test asserts the protocol's own logic without depending on an outbound fetch.
 */

const PASSWORD = "correct-horse-battery-staple";

function uniqueEmail(label: string): string {
  return `${label}.${Date.now()}.${Math.floor(Math.random() * 1e6)}@example.test`;
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (!window.sessionStorage.getItem("e2e.localePinned")) {
      window.localStorage.setItem("proofcore.locale", "en");
      window.localStorage.setItem("proofcore.da", "dark");
      window.sessionStorage.setItem("e2e.localePinned", "1");
    }
  });
});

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

/** The primary button of the current step, scoped to the step panel. */
function next(page: Page) {
  return page.locator(".ob-cta").first();
}

async function openProtocol(page: Page, email: string): Promise<void> {
  await signUp(page, email);
  await page.goto("/app/onboarding");
  await expect(page.getByRole("heading", { level: 1 })).toContainText(/open the dossier/i);
}

test.describe("onboarding protocol", () => {
  test("a probe with no answers cannot leave the first step", async ({ page }) => {
    await openProtocol(page, uniqueEmail("ob-empty"));

    // The seat question is unanswered, so the step refuses to move: a "Continue" that
    // works on an empty answer stores a profile nobody chose.
    await expect(next(page)).toBeDisabled();
    await page.locator("#ob-workspace-name").fill("A");
    await expect(next(page)).toBeDisabled();
    await page.locator("#ob-workspace-name").fill("Ada workspace");
    await expect(next(page)).toBeDisabled();
    await page.getByRole("button", { name: /just me/i }).click();
    await expect(next(page)).toBeEnabled();
  });

  test("the risk is derived into a goal, and the role into a level", async ({ page }) => {
    await openProtocol(page, uniqueEmail("ob-derive"));

    await page.getByRole("button", { name: /just me/i }).click();
    await next(page).click();

    // Step 2 is the only place the risk is asked; the engine's vocabulary must appear
    // as a consequence, never as a question.
    await expect(page.getByRole("heading", { level: 1 })).toContainText(/role in the decision/i);
    await expect(next(page)).toBeDisabled();

    await page.getByRole("button", { name: /i build it/i }).click();
    await expect(next(page)).toBeDisabled();
    await page.getByRole("button", { name: /the agent/i }).click();

    // "The agent" maps to the security goal in packages/core. The UI shows the
    // derivation so a person can see what will be measured, not guess it.
    await expect(page.locator(".ob-derived")).toContainText(/security/i);
    await page.getByRole("button", { name: /this month/i }).click();
    await expect(next(page)).toBeEnabled();

    // The server keeps its own copy: the protocol resumes where it was left, and the
    // answers are still the ones given.
    await next(page).click();
    await expect(page.getByRole("heading", { level: 1 })).toContainText(/where should the proof/i);
    await page.reload();
    await expect(page.getByRole("heading", { level: 1 })).toContainText(/where should the proof/i);
    await page.locator(".ob-back").click();
    await expect(page.getByRole("button", { name: /i build it/i })).toHaveAttribute(
      "aria-pressed",
      "true"
    );
    await expect(page.getByRole("button", { name: /the agent/i })).toHaveAttribute(
      "aria-pressed",
      "true"
    );
  });

  test("a local target walks the whole protocol without pretending to analyse a page", async ({
    page,
  }) => {
    await openProtocol(page, uniqueEmail("ob-walk"));

    // 1 — workspace
    await page.getByRole("button", { name: /a team/i }).click();
    await next(page).click();

    // 2 — role and risk
    await page.getByRole("button", { name: /i review quality/i }).click();
    await page.getByRole("button", { name: /money/i }).click();
    await page.getByRole("button", { name: /this week/i }).click();
    await next(page).click();

    // 3 — address. A local target has no page, so the protocol must say so instead of
    // offering a scan that cannot run.
    await expect(page.getByRole("heading", { level: 1 })).toContainText(/where should the proof/i);
    await page.getByRole("button", { name: /local/i }).click();
    await page.locator("#ob-target").fill("http://localhost:8787");
    await next(page).click();

    // 4 — analysis: no page, no invented result.
    await expect(page.getByRole("heading", { level: 1 })).toContainText(/no page to read/i);
    await expect(page.getByText(/no problem/i)).toHaveCount(0);
    await next(page).click();

    // 5 — impact: the risk chosen above decides the copy shown here.
    await expect(page.getByRole("heading", { level: 1 })).toContainText(
      /payment that completes/i
    );
    await expect(page.locator(".ob-dossier-card")).toContainText(/localhost:8787/i);
    await next(page).click();

    // 6 — the 90-day arithmetic uses the sliders' values, not a fixed number.
    await expect(page.getByRole("heading", { level: 1 })).toContainText(/same quarter/i);
    await page.locator("#ob-hours").fill("2");
    await page.locator("#ob-cost").fill("500");
    await expect(page.locator(".ob-total")).toContainText(/2 h/);
    await next(page).click();

    // 7 — the plan. The sandbox path must lead to a workspace, never to a fake success.
    await expect(page.getByRole("heading", { level: 1 })).toContainText(/what the proof costs/i);
    await page.getByRole("link", { name: /continue without a plan/i }).click();
    await page.waitForURL(/\/app(\/|$)/);
    await expect(page).not.toHaveURL(/onboarding/);
  });

  test("later leaves the protocol without answering anything", async ({ page }) => {
    await openProtocol(page, uniqueEmail("ob-later"));
    await page.getByRole("link", { name: /^later$/i }).click();
    await page.waitForURL(/\/app\/?$/);
    // The return path stays open: leaving early must not close the dossier.
    await page.goto("/app/onboarding");
    await expect(page.getByRole("heading", { level: 1 })).toContainText(/open the dossier/i);
  });
});
