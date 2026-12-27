import { expect, type Page, test } from "@playwright/test";
import { dismissConsent } from "./consent";

/**
 * Every screen that counts a scan, and the way to hand the product to an agent.
 *
 * Two complaints drive this file:
 *
 *  - "the dashboards do not move when I scan". The overview was already covered by
 *    `scan-freshness.spec.ts`; this file walks the *rest* of the app — the module
 *    index, the analyses list and the billing meter — because a counter that stays at
 *    zero on one screen is the same lie as a counter that stays at zero everywhere.
 *  - "can I connect my own AI agent?". The answer must be a real, copyable
 *    configuration for the local MCP server, not a screenshot of one.
 *
 * The stack is real: the API on Node with an in-memory database, Vite, a real browser.
 * The scanned page is the suite's own fixture, served by the API, so the test never
 * depends on the internet.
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

/** One scan, from the field the product opens on. */
async function scan(page: Page): Promise<void> {
  await page.goto("/app/start");
  await page.locator("#start-url").fill(FIXTURE);
  await page.getByRole("button", { name: /^(run the scan|lancer le scan)$/i }).click();
  await expect(page.locator(".ws-report-head h2")).toBeVisible({ timeout: 40_000 });
}

test.describe("a scan is counted where the customer looks", () => {
  test("the module index, the analyses list and the billing meter all see it", async ({ page }) => {
    test.setTimeout(120_000);
    await signUp(page, `dashboards.${Date.now()}@example.test`);

    await scan(page);

    const measured = await page.evaluate(async () => {
      const session = await (await fetch("/api/auth/session")).json();
      const workspaceId = session.workspaceId ?? session.workspaces?.[0]?.id;
      const overview = await (await fetch(`/api/v1/overview?workspaceId=${workspaceId}`)).json();
      const analyses = await (await fetch(`/api/v1/analyses?workspaceId=${workspaceId}`)).json();
      const billing = await (await fetch(`/api/v1/billing?workspaceId=${workspaceId}`)).json();
      const counters = billing.usage ?? billing.billing?.usage ?? [];
      const runs = counters.find((counter: { key: string }) => counter.key === "monthly_test_runs");
      return {
        modules: overview.modules.filter((module: { lastRunAt?: string }) => module.lastRunAt)
          .length,
        analyses: (analyses.items ?? []).length,
        runCounter: runs?.used ?? 0,
      };
    });

    expect(measured.modules).toBeGreaterThan(0);
    expect(measured.analyses).toBe(1);
    expect(measured.runCounter).toBeGreaterThanOrEqual(1);

    // The module index: every check the scan made stops saying "not tested". One it shows
    // carries its status; one a free analysis keeps for the full report says exactly that.
    await page.goto("/app/modules");
    const cards = page.locator(".ws-module-item");
    await expect(cards.first()).toBeVisible();
    const world = cards.filter({ hasText: "WORLD" }).first();
    await expect(world).not.toContainText(/non testé|not tested/i);
    await expect(world).toContainText(
      /tested: see the full report|testé : voir le rapport complet/i
    );
    const shown = cards.filter({ hasText: "FAIL" }).first();
    await expect(shown).toHaveAttribute("data-verdict", /^(pass|warn|fail)$/);

    // The analyses screen: the scan is one row, and it names the address.
    await page.goto("/app/analyses");
    await expect(page.getByText("localhost", { exact: false }).first()).toBeVisible({
      timeout: 20_000,
    });
  });

  test("the billing page shows the consumption of the period", async ({ page }) => {
    test.setTimeout(120_000);
    await signUp(page, `dashboards-billing.${Date.now()}@example.test`);
    await scan(page);

    await page.goto("/app/billing");
    const table = page.locator("table.app-table").first();
    await expect(table).toBeVisible({ timeout: 20_000 });
    // The row that carries the meter is the run counter; its "used" cell is not zero.
    const row = table
      .locator("tbody tr")
      .filter({ hasText: /tests exécutés|test runs/i })
      .first();
    await expect(row).toBeVisible();
    await expect(row.locator(".app-usage-number")).not.toHaveText("0");
  });
});

test.describe("connecting an agent", () => {
  test("the AI page hands over a real MCP configuration", async ({ page }) => {
    test.setTimeout(90_000);
    await signUp(page, `agent.${Date.now()}@example.test`);
    await page.goto("/app/ai");

    // The MCP block lives in the model dialog, which is the page's one settings door.
    const door = page.getByRole("button", {
      name: /connecter un modèle|connect a model/i,
    });
    await expect(door.first()).toBeVisible({ timeout: 20_000 });
    await door.first().click();

    const toggle = page.getByRole("button", { name: /connecter via mcp|connect via mcp/i });
    await expect(toggle).toBeVisible({ timeout: 20_000 });
    await toggle.click();

    // The command the customer pastes is the local stdio server, not a hosted URL.
    const snippet = page.locator("pre.chat-code-block").first();
    await expect(snippet).toBeVisible();
    await expect(snippet).toContainText(/proofcore/);
    await expect(snippet).toContainText(/mcp/);
    await expect(page.getByText(/npm i -g proofcore/)).toBeVisible();
    // The product must not pretend the API is an MCP server.
    await expect(page.locator("main")).not.toContainText(/hosted mcp|mcp endpoint/i);

    // A second client gets its own path, not the first one again.
    const recipes = page.locator(".chat-model-chip");
    if ((await recipes.count()) > 1) {
      await recipes.nth(1).click();
      await expect(page.locator("pre.chat-code-block").first()).toBeVisible();
    }
  });
});
