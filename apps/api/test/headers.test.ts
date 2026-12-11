import { describe, expect, it } from "vitest";
import { bootstrap } from "./harness.js";

/**
 * Which headers each kind of response earns.
 *
 * The API used to set `Content-Security-Policy: default-src 'none'` on `*`. When the Node
 * production server serves the SPA from the same app, the app's own scripts, stylesheets,
 * fonts and images were blocked by that header: the site arrived as an empty page. nginx
 * strips it today, which treats the symptom — these tests keep the cause fixed.
 */

describe("response headers", () => {
  it("locks the JSON API down to no resources at all", async () => {
    const h = await bootstrap();
    const response = await h.request("/health");
    expect(response.headers.get("content-security-policy")).toBe(
      "default-src 'none'; frame-ancestors 'none'"
    );
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("x-frame-options")).toBe("DENY");
    expect(response.headers.get("cross-origin-resource-policy")).toBe("same-site");
  });

  it("covers every API write the same way, not only /health", async () => {
    const h = await bootstrap();
    const response = await h.request("/api/v1/plans");
    expect(response.status).toBe(200);
    expect(response.headers.get("content-security-policy")).toContain("default-src 'none'");
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("never sends the API's lockdown policy to the app shell", async () => {
    const h = await bootstrap();
    // No build in the test environment, but the header must already be right on the
    // responses that are not the API.
    for (const path of ["/", "/signin", "/app/ai"]) {
      const response = await h.request(path);
      expect(response.headers.get("content-security-policy")).toBeNull();
      expect(response.headers.get("x-frame-options")).toBeNull();
      expect(response.headers.get("cache-control")).not.toBe("no-store");
    }
  });

  it("keeps the headers that matter on both", async () => {
    const h = await bootstrap();
    for (const path of ["/health", "/signin"]) {
      const response = await h.request(path);
      expect(response.headers.get("x-content-type-options")).toBe("nosniff");
      expect(response.headers.get("strict-transport-security")).toContain("max-age=");
      expect(response.headers.get("x-request-id")).toMatch(/^req_[0-9a-f]{16}$/);
    }
  });
});
