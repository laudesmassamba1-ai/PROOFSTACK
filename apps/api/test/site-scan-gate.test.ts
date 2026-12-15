import { afterEach, describe, expect, it, vi } from "vitest";
import { bootstrap } from "./harness.js";

/**
 * Signing in to a site and reading all of it are paid work. The screen says so, but the
 * screen is not the barrier: the server refuses before it reads anything, and the refusal
 * does not spend the free scan.
 */
afterEach(() => vi.unstubAllGlobals());

describe("a whole-site scan on the free plan", () => {
  for (const [name, extra] of [
    ["a sign-in", { login: { url: "https://example.com/login", email: "a@b.c", password: "x" } }],
    ["the whole site", { crawl: { maxPages: 10 } }],
  ] as const) {
    it(`is refused by the server for ${name}, before any request to the site`, async () => {
      const harness = await bootstrap();
      const reads: string[] = [];
      vi.stubGlobal("fetch", (async (input: string | URL | Request) => {
        reads.push(String(input instanceof Request ? input.url : input));
        return new Response(
          '<!doctype html><html lang="en"><head><title>Page</title></head><body><main><h1>Page</h1></main></body></html>',
          { headers: { "content-type": "text/html; charset=utf-8" } }
        );
      }) as unknown as typeof fetch);
      const free = await harness.signUp(`gate-${name.replace(/\W/g, "")}@example.com`);
      const body = { workspaceId: free.workspaceId, url: "https://example.com/" };

      const refused = await harness.request("/api/v1/audits/stream", {
        method: "POST",
        cookie: free.cookie,
        body: JSON.stringify({ ...body, ...extra }),
      });
      expect(refused.status).toBe(403);
      expect(((await refused.json()) as { error: { code: string } }).error.code).toBe(
        "plan_required"
      );
      expect(reads).toEqual([]);

      // The free scan of one public page is still there.
      const allowed = await harness.request("/api/v1/audits/stream", {
        method: "POST",
        cookie: free.cookie,
        body: JSON.stringify(body),
      });
      expect(allowed.status).toBe(200);
      expect(await allowed.text()).toContain('"type":"result"');
    });
  }
});
