import { expect, type Page, test } from "@playwright/test";
import { dismissConsent } from "./consent";

/**
 * A scan must move the dashboards, and its reading must be readable.
 *
 * The three complaints this file answers, as a customer meets them:
 *
 *  - "the counters do not update when I scan" — the overview said "no run yet" over a scan
 *    that had just been paid for, and the history stayed empty;
 *  - "the AI's answer is not laid out" — the reading arrived with `##` in the text and
 *    lists flattened into one paragraph;
 *  - "the history is unreadable" — every scan conversation was named by the first line of
 *    its pasted report.
 *
 * The stack is real: the API on Node, an in-memory database, the web app on Vite, a real
 * browser, cookies included. Two exteriors are replaced, and nothing else:
 *
 *  - the scanned site, by a fixture served through `page.route`, so the test measures the
 *    scanner on a page it controls instead of the internet's availability;
 *  - the model provider, by a scripted OpenAI-compatible response. It is not a mock of our
 *    code: it is the far end of the wire our code really calls.
 */

const PASSWORD = "correct-horse-battery-staple";

/** The reading a good provider returns: sections, an ordered list, the finding ids. */
const ANSWER = [
  "## Ce que le scan montre",
  "La page se dessine sans `lang` ni `viewport` : l'écran mobile et la synthèse vocale partent du mauvais pied.",
  "",
  "## Les trois problèmes, dans l'ordre",
  "1. **Langue non déclarée** — `clean:html_lang` : aucun `lang` sur `<html>`.",
  "2. **Viewport absent** — `clean:viewport` : aucune balise `meta viewport`.",
  "3. **Aucun titre principal** — `clean:headings` : 0 `h1`, 2 titres.",
  "",
  "## Ce que le scan n'a pas pu mesurer",
  "- `clean:image_alt_quality` : aucune image exploitable.",
].join("\n");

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

/**
 * The page under test, served by the API itself.
 *
 * `tests/e2e-support/api.ts` serves `fixtures/site/` on `/__fixture/`, so the scan really
 * reaches a page — through the API's own `fetch`, its own validation, its own parse — and
 * still never depends on the internet or on a third party's availability.
 */
const API_ORIGIN = `http://localhost:${process.env.E2E_API_PORT ?? 8788}`;
const FIXTURE = `${API_ORIGIN}/__fixture/`;
const SCANNED = "localhost";

/** The model provider: one answer that carries its own usage counts. */
async function routeProvider(page: Page): Promise<void> {
  const answer = (): string =>
    JSON.stringify({
      id: "chatcmpl-test",
      choices: [
        { index: 0, message: { role: "assistant", content: ANSWER }, finish_reason: "stop" },
      ],
      usage: { prompt_tokens: 1200, completion_tokens: 260 },
    });
  await page.route(`${API_ORIGIN}/__model/**`, (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: answer() })
  );
}

async function scanFromStart(page: Page): Promise<void> {
  await page.goto("/app/start");
  await page.locator("#start-url").fill(FIXTURE);
  // The form's submit, not a key press: the result is what the button promises.
  await page.getByRole("button", { name: /^(run the scan|lancer le scan)$/i }).click();
  // The result card appears with the verdict line; the AI reading follows.
  await expect(page.locator(".ws-report-head h2")).toBeVisible({ timeout: 40_000 });
}

test.describe("a scan, from the field to the dashboards", () => {
  test("lands in the counters, the history and the module cards", async ({ page }) => {
    test.setTimeout(120_000);
    await signUp(page, `scan-runs.${Date.now()}@example.test`);

    const before = await page.evaluate(async () => {
      const session = await (await fetch("/api/auth/session")).json();
      const workspaceId = session.workspaceId ?? session.workspaces?.[0]?.id;
      const overview = await (await fetch(`/api/v1/overview?workspaceId=${workspaceId}`)).json();
      return { workspaceId, runs: overview.recentRuns.length };
    });
    // A brand-new workspace has no execution: the bug was that it still had none after a
    // scan, so the starting point is asserted, not assumed.
    expect(before.runs).toBe(0);

    await scanFromStart(page);

    const after = await page.evaluate(async (workspaceId) => {
      const overview = await (await fetch(`/api/v1/overview?workspaceId=${workspaceId}`)).json();
      const list = await (await fetch(`/api/v1/analyses?workspaceId=${workspaceId}`)).json();
      return { overview, analyses: list.items ?? [] };
    }, before.workspaceId);

    expect(after.overview.recentRuns.length).toBe(1);
    const run = after.overview.recentRuns[0];
    expect(run.projectName).toContain(SCANNED);
    // The scan found real defects on the fixture: the run cannot be an empty shell.
    expect(Object.keys(run.totals).length).toBeGreaterThan(0);
    expect(run.findingCount).toBeGreaterThan(0);
    // The module cards read the same run instead of announcing "nothing verified".
    expect(
      after.overview.modules.some(
        (module: { lastRunAt?: string }) => module.lastRunAt !== undefined
      )
    ).toBe(true);
    // One scan, one history entry, pointing at one execution.
    expect(after.analyses.length).toBe(1);
    expect(after.analyses[0].runId).toBe(run.id);

    // And the screen a person actually reads says it, without a reload.
    await page.goto("/app");
    await expect(page.locator(".app-situation-headline")).not.toContainText(
      /rien n'a encore|aucun scan|nothing|no scan yet/i
    );
    await expect(page.getByText(SCANNED, { exact: false }).first()).toBeVisible();
    await expect(
      page.locator(".kpi-grid").getByText(/points à corriger|points to fix/i)
    ).toBeVisible();
  });

  test("lays the AI reading out as sections, not as one paragraph of markdown", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await routeProvider(page);
    await signUp(page, `scan-reading.${Date.now()}@example.test`);
    await scanFromStart(page);

    const card = page.locator(".scan-ai").first();
    await expect(card).toBeVisible({ timeout: 60_000 });
    // Headings are real headings: `##` must never reach the screen.
    await expect(card.locator(".chat-prose h4").first()).toBeVisible();
    await expect(card).not.toContainText(/^##\s/m);
    // The ordered list keeps its three items, and the ids stay in monospace.
    await expect(card.locator(".chat-prose ol li")).toHaveCount(3);
    await expect(card.locator(".chat-prose code").first()).toContainText("clean:");
    // The raw paste is gone: a section title is not a fused paragraph.
    const paragraphs = await card.locator(".chat-prose > p.chat-p").allInnerTexts();
    expect(paragraphs.every((text) => !text.includes("##"))).toBe(true);
  });

  test("names the conversation by its question, in the history", async ({ page }) => {
    test.setTimeout(120_000);
    await routeProvider(page);
    await signUp(page, `scan-history.${Date.now()}@example.test`);
    await scanFromStart(page);
    await expect(page.locator(".scan-ai .chat-prose h4").first()).toBeVisible({
      timeout: 60_000,
    });

    await page.goto("/app/ai");
    // On a phone the history is closed by default: a test that does not open it is
    // testing its own assumption, not the product.
    const historyToggle = page.getByRole("button", {
      name: /afficher l'historique|show history/i,
    });
    if (
      await historyToggle
        .first()
        .isVisible()
        .catch(() => false)
    ) {
      await historyToggle.first().click();
    }
    // The narrow layout keeps the history in a collapsible panel: the desktop project
    // checks that a person sees the list, and this one checks what the list contains,
    // open or closed. Reading the text is not the same as trusting a hidden panel.
    const list = page.locator(".chat-list").first();
    await expect(list).toBeAttached();
    // The title names the address, not the first forty characters of a pasted report.
    const titles = await list.locator(".chat-row-title").allTextContents();
    expect(titles.length).toBeGreaterThan(0);
    expect(titles[0]).toMatch(new RegExp(`scan de ${SCANNED}|scan of ${SCANNED}`, "i"));
    await expect(list).not.toContainText(/here is the raw result|voici le résultat brut/i);
  });
});
