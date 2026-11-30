import { expect, type Page, test } from "@playwright/test";
import { dismissConsent } from "./consent";

/**
 * The assistant is scoped to a project, shows what tools observed apart from what the
 * model concluded, and reports the month's usage without a price.
 *
 * The API side is covered by `apps/api/test/ai.test.ts`. What only a browser proves is
 * the page: the selector starts on the project the person opened, the send carries that
 * project, the answer is split, and the usage line exists. The AI routes are mocked so
 * the test needs no provider key; the shapes are the routes' real responses.
 */

const PASSWORD = "correct-horse-battery-staple";
const PROJECT_ID = "prj_scope_e2e";

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    window.localStorage.setItem("proofcore.locale", "en");
    window.localStorage.setItem("proofcore.da", "dark");
  });
});

async function signUp(page: Page, email: string): Promise<void> {
  await page.goto("/signup");
  await page.locator("#auth-name").fill("Scope Tester");
  await page.locator("#auth-workspace").fill("Scope workspace");
  await page.locator("#auth-email").fill(email);
  await page.locator("#auth-password").fill(PASSWORD);
  await page.locator('form button[type="submit"]').click();
  await page.waitForURL(/\/app(\/|$)/, { timeout: 20_000 });
  await dismissConsent(page);
}

test("the assistant speaks for one project, splits facts from reading, and shows usage", async ({
  page,
}) => {
  await signUp(page, `scope.${Date.now()}@example.test`);

  await page.route(/\/api\/v1\/projects\?/, (route) =>
    route.fulfill({
      json: {
        items: [
          {
            id: PROJECT_ID,
            name: "Shop refonte",
            workspaceId: "ws_e2e",
            createdAt: new Date().toISOString(),
          },
          {
            id: "prj_other_e2e",
            name: "Blog",
            workspaceId: "ws_e2e",
            createdAt: new Date().toISOString(),
          },
        ],
      },
    })
  );
  await page.route(/\/api\/v1\/ai\/profile$/, (route) =>
    route.fulfill({
      json: {
        configured: true,
        providerId: "custom",
        baseUrl: "https://llm.example.test/v1",
        model: "test-model",
      },
    })
  );
  await page.route(/\/api\/v1\/ai\/usage\?/, (route) =>
    route.fulfill({
      json: {
        period: { from: "2026-11-01T00:00:00.000Z", to: "2026-11-29T09:00:00.000Z" },
        managed: { calls: 12, input: 0, output: 0, turns: 4, callsPerMonth: 300 },
        personal: { calls: 0, input: 0, output: 0, turns: 0 },
        pricing: "non tarifé",
      },
    })
  );

  const memoryUrls: string[] = [];
  await page.route(/\/api\/v1\/ai\/memory\?/, (route) => {
    memoryUrls.push(route.request().url());
    return route.fulfill({ json: { facts: [] } });
  });

  const chatBodies: Record<string, unknown>[] = [];
  await page.route(/\/api\/v1\/ai\/chat$/, (route) => {
    chatBodies.push(route.request().postDataJSON() as Record<string, unknown>);
    return route.fulfill({
      json: {
        conversationId: "conv_scope_e2e",
        title: "Shop",
        message: "Le tunnel HTTPS est à reprendre.",
        trace: [],
        answer: {
          facts: [
            {
              text: "Strict-Transport-Security absent sur shop.example",
              source: "analysis_read",
            },
          ],
          interpretation: "Le tunnel HTTPS est à reprendre.",
        },
        usage: { input: 120, output: 40 },
      },
    });
  });

  // Arrived from a project card: the selector must already point at that project.
  await page.goto(`/app/ai?context=project&project=${PROJECT_ID}&label=Shop`);

  // The project selector lives in the history sidebar, which a phone starts closed.
  const showHistory = page.getByRole("button", { name: "Show history" });
  const phoneLayout = await showHistory
    .waitFor({ state: "visible", timeout: 5_000 })
    .then(() => true)
    .catch(() => false);
  if (phoneLayout) await showHistory.click();

  const selector = page.getByRole("combobox", { name: "Project", exact: true });
  await expect(selector).toHaveValue(PROJECT_ID);
  await expect(selector.locator(`option[value="${PROJECT_ID}"]`)).toHaveText("Shop refonte");

  // Usage is shown as a count against the ceiling, never as money.
  await expect(page.getByText("12 / 300 calls this month")).toBeVisible();
  await expect(page.getByText("Cost: not priced")).toBeVisible();

  // The memory list is read for this project only.
  await expect
    .poll(() => memoryUrls.some((url) => url.includes(`projectId=${PROJECT_ID}`)))
    .toBe(true);

  // On a phone the open history panel covers the chat: close it as a user would.
  if (phoneLayout) {
    await page.keyboard.press("Escape");
    await expect(page.getByRole("button", { name: "Close conversations" })).toHaveCount(0);
  }

  await page
    .getByLabel("Message to send to the assistant")
    .fill("Que faut-il corriger en priorité ?");
  await page.getByRole("button", { name: "Send" }).click();

  // The request names the project, so the server scopes memory and the reply to it.
  await expect.poll(() => chatBodies.length).toBe(1);
  expect(chatBodies[0]).toMatchObject({ projectId: PROJECT_ID });

  // Tool observations and the model's reading are two labelled blocks.
  await expect(page.getByRole("heading", { name: "Facts (tool outputs)" })).toBeVisible();
  await expect(page.getByText("Strict-Transport-Security absent sur shop.example")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Interpretation (model)" })).toBeVisible();
  await expect(page.getByText("Le tunnel HTTPS est à reprendre.")).toBeVisible();

  // Changing the selector moves the scope: the memory list is asked again for the new one.
  if (phoneLayout) await showHistory.click();
  await selector.selectOption("prj_other_e2e");
  await expect
    .poll(() => memoryUrls.some((url) => url.includes("projectId=prj_other_e2e")))
    .toBe(true);
});
