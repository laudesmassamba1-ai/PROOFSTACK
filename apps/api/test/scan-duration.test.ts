import { afterEach, describe, expect, it, vi } from "vitest";
import { bootstrap, type Harness, paidWorkspace } from "./harness.js";

/**
 * The history says how long a scan took, not how long the page took to answer.
 *
 * A page that answers at once can be examined for twenty seconds. The stored duration used
 * to be the page's alone, so a long visit read "122 ms" in the history and the dashboards.
 */
const WAIT_MS = 400;
let harness: Harness;

afterEach(() => vi.unstubAllGlobals());

/** The page answers at once; the script the scan reads next takes its time. */
function slowScript(): void {
  vi.stubGlobal("fetch", (async (input: string | URL | Request) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.includes("app.js")) {
      await new Promise((resolve) => setTimeout(resolve, WAIT_MS));
      return new Response("void 0;", { headers: { "content-type": "text/javascript" } });
    }
    return new Response(
      '<!doctype html><html lang="en"><head><title>Fixture</title><script src="/app.js"></script></head><body><main><h1>Bonjour</h1><p>Une page ordinaire, avec assez de texte pour être lue.</p></main></body></html>',
      { headers: { "content-type": "text/html; charset=utf-8" } }
    );
  }) as unknown as typeof fetch);
}

describe("a scan of an address, without choosing a site", () => {
  for (const route of ["/api/v1/audits", "/api/v1/audits/stream"]) {
    it(`is listed on the page of its site for ${route}`, async () => {
      harness = await bootstrap();
      slowScript();
      const paid = await paidWorkspace(harness);
      const response = await harness.request(route, {
        method: "POST",
        cookie: paid.cookie,
        body: JSON.stringify({ workspaceId: paid.workspaceId, url: "https://example.com/" }),
      });
      await response.text();

      const site = (await harness.services.store.listProjects(paid.workspaceId)).find(
        (project) => project.baseUrl === "https://example.com"
      );
      const read = async (path: string) =>
        (await (
          await harness.request(
            `${path}?workspaceId=${paid.workspaceId}&projectId=${site?.id}&limit=10`,
            { cookie: paid.cookie }
          )
        ).json()) as { items: { url?: string }[] };
      expect((await read("/api/v1/audits")).items).toHaveLength(1);
      expect((await read("/api/v1/analyses")).items).toHaveLength(1);
    });
  }
});

describe("the duration of a scan", () => {
  for (const route of ["/api/v1/audits", "/api/v1/audits/stream"]) {
    it(`covers the whole scan for ${route}`, async () => {
      harness = await bootstrap();
      slowScript();
      const paid = await paidWorkspace(harness);
      const response = await harness.request(route, {
        method: "POST",
        cookie: paid.cookie,
        body: JSON.stringify({ workspaceId: paid.workspaceId, url: "https://example.com/" }),
      });
      expect(response.status).toBeLessThan(300);
      await response.text();

      const { rows } = await harness.services.store.listPageAudits(paid.workspaceId, {
        limit: 5,
        offset: 0,
      });
      const row = rows[0];
      expect(Number(row?.duration_ms)).toBeGreaterThanOrEqual(WAIT_MS - 5);
      // The page's own answer stays in the report, where it is named as such.
      const audit = await harness.services.store.getPageAudit(paid.workspaceId, String(row?.id));
      const payload = JSON.parse(String(audit?.payload)) as { durationMs: number };
      expect(payload.durationMs).toBeLessThan(WAIT_MS);

      const { items } = (await (
        await harness.request(`/api/v1/runs?workspaceId=${paid.workspaceId}`, {
          cookie: paid.cookie,
        })
      ).json()) as { items: { durationMs: number }[] };
      expect(items[0]?.durationMs).toBeGreaterThanOrEqual(WAIT_MS - 5);
    });
  }
});
