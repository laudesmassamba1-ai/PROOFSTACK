import { afterEach, describe, expect, it, vi } from "vitest";
import { PROBE_TIMEOUT_MS, type Probe, probeApi, resolveApiBase } from "./api.js";

/**
 * The health probe decides whether the sign-in form says the app is up.
 *
 * It ran with a 1500 ms deadline while production `/health` needs 250–950 ms for its
 * two databases; one slow round trip turned the page into "the server connection did
 * not complete" for a server that answered the very next request. These tests pin the
 * deadline and the three verdicts so the regression cannot come back silently.
 */

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

function respond(body: unknown, ok = true, status = 200) {
  globalThis.fetch = vi.fn(async () => ({
    ok,
    status,
    json: async () => body,
  })) as unknown as typeof fetch;
}

describe("probeApi", () => {
  it("waits long enough for /health's two remote databases", async () => {
    expect(PROBE_TIMEOUT_MS).toBeGreaterThanOrEqual(5000);
  });

  it("reports a healthy API as reachable", async () => {
    respond({ status: "ok" });
    const verdict: Probe = { status: "reachable", detail: "ok" };
    await expect(probeApi()).resolves.toEqual(verdict);
  });

  it("reports a degraded API as reachable, naming its state", async () => {
    respond({ status: "degraded", version: "1" });
    await expect(probeApi()).resolves.toEqual({ status: "reachable", detail: "degraded 1" });
  });

  it("treats a non-2xx answer as unreachable", async () => {
    respond({}, false, 503);
    await expect(probeApi()).resolves.toEqual({ status: "unreachable", detail: "HTTP 503" });
  });

  it("treats a dead network as unreachable instead of throwing", async () => {
    globalThis.fetch = vi.fn(async () => {
      throw new TypeError("Failed to fetch");
    }) as unknown as typeof fetch;
    await expect(probeApi()).resolves.toEqual({ status: "unreachable", detail: "Failed to fetch" });
  });

  it("gives up on a hung request after the deadline", async () => {
    globalThis.fetch = vi.fn((_url: string, init: { signal?: AbortSignal }) => {
      return new Promise((_resolve, reject) => {
        init.signal?.addEventListener("abort", () => reject(new Error("aborted")));
      });
    }) as unknown as typeof fetch;
    await expect(probeApi("", 20)).resolves.toEqual({ status: "unreachable", detail: "aborted" });
  });
});

describe("resolveApiBase", () => {
  it("keeps production same-origin instead of falling back to localhost", () => {
    expect(resolveApiBase({})).toBe("");
    expect(resolveApiBase({ DEV: false })).toBe("");
  });

  it("uses the dev server while developing", () => {
    expect(resolveApiBase({ DEV: true })).toBe("http://localhost:8787");
  });

  it("honours VITE_API_URL and strips its trailing slashes", () => {
    expect(resolveApiBase({ VITE_API_URL: "https://api.example.com//" })).toBe(
      "https://api.example.com"
    );
    expect(resolveApiBase({ VITE_API_URL: "https://api.example.com/", DEV: true })).toBe(
      "https://api.example.com"
    );
  });
});
