import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end configuration.
 *
 * The suite runs the real stack: the API on Node with an in-memory SQLite database, and
 * the web app served by Vite. Nothing is mocked, because the point of these tests is to
 * catch the class of bug that unit tests structurally cannot — a route that is not
 * registered, a cookie that is not sent, a CORS header that is missing.
 *
 * Two deliberate choices:
 *
 *   - **`localhost`, not `127.0.0.1`.** The API allows exactly one web origin. Using
 *     the other spelling makes every request fail CORS, which looks like a broken app
 *     rather than a misconfigured test.
 *   - **A fresh database per run.** `DATA_PATH=:memory:` means a test that creates an
 *     account cannot collide with a developer's local data, and a failed run leaves no
 *     residue.
 */
const WEB_PORT = Number(process.env.E2E_WEB_PORT ?? 5174);
const API_PORT = Number(process.env.E2E_API_PORT ?? 8788);

/**
 * The one address the suite owns.
 *
 * An end-to-end scan needs the API to reach a page. Pointing it at a real website would
 * make every run depend on the internet, on that site's availability and on its content.
 * The API therefore runs a test-only entrypoint (`scripts/e2e-server.ts`) that serves
 * `fixtures/site/` on `/__fixture/`, with `ALLOW_PRIVATE_SCANS` so the scanner accepts a
 * localhost address. The production server has no such route; the refusal of private
 * addresses keeps its coverage on the normal path.
 */
export const FIXTURE_ORIGIN = `http://localhost:${API_PORT}/__fixture/`;

/**
 * The deployment's managed model, pointed at the suite's own stub.
 *
 * Scans and reviews ask the model for a reading, and the layout of that reading is part of
 * what the suite must check. A real provider key cannot be in this repository, and a real
 * model cannot answer twice the same way. So the deployment-level provider — the same code
 * path a hosted install uses, with the same key handling — points at a scripted endpoint
 * the tests own through the browser context's router.
 */
export const MODEL_ORIGIN = `http://localhost:${API_PORT}/__model/v1`;

export default defineConfig({
  testDir: "./e2e",
  // A run that leaves a server behind is worse than a slow run.
  fullyParallel: false,
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : [["list"]],
  timeout: 45_000,
  expect: { timeout: 10_000 },

  use: {
    baseURL: `http://localhost:${WEB_PORT}`,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    video: "off",
  },

  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    // The dashboard has to work on a phone; billing and settings are the pages a
    // customer opens on one.
    { name: "mobile", use: { ...devices["Pixel 7"] } },
  ],

  webServer: [
    {
      command: `node --experimental-sqlite --import tsx/esm scripts/e2e-server.ts`,
      cwd: "../apps/api",
      port: API_PORT,
      reuseExistingServer: !process.env.CI,
      timeout: 60_000,
      env: {
        DATA_PATH: ":memory:",
        PORT: String(API_PORT),
        API_ORIGIN: `http://localhost:${API_PORT}`,
        WEB_ORIGIN: `http://localhost:${WEB_PORT}`,
        NODE_ENV: "test",
        ALLOW_PRIVATE_SCANS: "true",
        E2E_FIXTURE_ORIGIN: FIXTURE_ORIGIN,
        MANAGED_AI_PROVIDER: "openai",
        MANAGED_AI_API_KEY: "e2e-scripted-key",
        MANAGED_AI_MODEL: "e2e-model",
        MANAGED_AI_BASE_URL: MODEL_ORIGIN,
        E2E_MODEL_ORIGIN: MODEL_ORIGIN,
      },
    },
    {
      command: `npx vite --host localhost --port ${WEB_PORT} --strictPort`,
      cwd: "../apps/web",
      port: WEB_PORT,
      reuseExistingServer: !process.env.CI,
      timeout: 60_000,
      env: {
        PORT: String(WEB_PORT),
        // The dev proxy target: without it, a web process that receives PORT would
        // proxy /api back to itself.
        API_PORT: String(API_PORT),
        VITE_API_URL: `http://localhost:${API_PORT}`,
      },
    },
  ],
});
