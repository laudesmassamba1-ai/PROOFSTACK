import type { scanPage } from "@proofcore/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import { migrate } from "../src/db/d1.js";
import { migrationFiles, NodeSqliteDatabase } from "../src/db/node-sqlite.js";
import { clientAddress } from "../src/http/errors.js";
import { PUBLIC_SCANS_PER_ADDRESS, PUBLIC_SCANS_PER_HOST } from "../src/routes/public-scan.js";
import { bootstrap } from "./harness.js";

/** The scan a visitor runs from the home page, before any account exists. */

const PAGE =
  '<!doctype html><html lang="fr"><head><title>Une page de test</title></head><body><main><h1>Bonjour</h1><p>Du contenu lisible.</p></main></body></html>';

function servePage() {
  const fetchStub = vi.fn(
    async () => new Response(PAGE, { status: 200, headers: { "content-type": "text/html" } })
  );
  vi.stubGlobal("fetch", fetchStub);
  return fetchStub;
}

const post = (url: unknown, ip = "203.0.113.10") => ({
  method: "POST",
  body: JSON.stringify({ url }),
  headers: { "cf-connecting-ip": ip },
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("public scan", () => {
  it("returns a real, partial report without a session", async () => {
    servePage();
    const h = await bootstrap();
    const response = await h.request("/api/public/scan", post("https://example.com"));
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      scan: { findings: Array<{ id: string; module: string; status: string }> };
      preview: { shownCount: number; totalCount: number; locked: Array<{ id: string }> };
      remaining: number;
    };
    expect(body.scan.findings.length).toBe(body.preview.shownCount);
    expect(body.preview.totalCount).toBeGreaterThan(body.preview.shownCount);
    expect(body.remaining).toBe(PUBLIC_SCANS_PER_ADDRESS - 1);
    // Withheld tests are named, never answered.
    expect(body.preview.locked.every((item) => !("status" in item))).toBe(true);
  });

  it("refuses private targets, bad input and extra fields before any request leaves", async () => {
    const fetchStub = servePage();
    const h = await bootstrap();
    for (const url of [
      "http://169.254.169.254/",
      "http://127.0.0.1/",
      "file:///etc/passwd",
      "",
      12,
    ]) {
      const response = await h.request("/api/public/scan", post(url));
      expect(response.status, String(url)).toBe(400);
    }
    const extra = await h.request("/api/public/scan", {
      method: "POST",
      body: JSON.stringify({ url: "https://example.com", headers: { cookie: "x" } }),
    });
    expect(extra.status).toBe(400);
    expect(fetchStub).not.toHaveBeenCalled();
  });

  it("limits one visitor without blocking the next one", async () => {
    servePage();
    const h = await bootstrap();
    for (let index = 0; index < PUBLIC_SCANS_PER_ADDRESS; index += 1) {
      const ok = await h.request("/api/public/scan", post(`https://site-${index}.example.com`));
      expect(ok.status).toBe(200);
    }
    const refused = await h.request("/api/public/scan", post("https://example.com"));
    expect(refused.status).toBe(429);
    expect(Number(refused.headers.get("retry-after"))).toBeGreaterThan(0);
    const other = await h.request("/api/public/scan", post("https://example.com", "203.0.113.11"));
    expect(other.status).toBe(200);
  });

  it("limits how often one site can be aimed at", async () => {
    servePage();
    const h = await bootstrap();
    let last = 0;
    for (let index = 0; index <= PUBLIC_SCANS_PER_HOST; index += 1) {
      // A different page each time: the same page is read once and shared (next test).
      last = (
        await h.request(
          "/api/public/scan",
          post(`https://example.com/page-${index}`, `198.18.0.${index}`)
        )
      ).status;
    }
    expect(last).toBe(429);
  });

  it("reads a page once for everyone who asks about it, and still counts each visitor", async () => {
    const fetchStub = servePage();
    const h = await bootstrap();
    const asked = Array.from({ length: 200 }, (_, index) =>
      h.request(
        "/api/public/scan",
        post("https://example.com/", `198.19.${index >> 8}.${index & 255}`)
      )
    );
    const statuses = (await Promise.all(asked)).map((response) => response.status);
    expect(statuses.filter((status) => status === 200).length).toBeGreaterThanOrEqual(20);
    const pageVisits = fetchStub.mock.calls.filter(
      ([input]) => new URL(String(input)).pathname === "/"
    ).length;
    expect(pageVisits).toBeLessThanOrEqual(2);

    let last = 0;
    for (let index = 0; index <= PUBLIC_SCANS_PER_ADDRESS; index += 1) {
      last = (await h.request("/api/public/scan", post("https://example.com/", "203.0.113.77")))
        .status;
    }
    expect(last).toBe(429);
  });

  it("says the site is unreachable instead of inventing a report", async () => {
    const db = NodeSqliteDatabase.open(":memory:");
    const scan = vi.fn(async () => {
      throw new Error("ECONNREFUSED");
    }) as unknown as typeof scanPage;
    vi.stubGlobal("fetch", async () => {
      throw new Error("ECONNREFUSED");
    });
    const { app, services } = createApp({ db, scan, env: { NODE_ENV: "test" } });
    await migrate(services.db, migrationFiles());
    const response = await app.request("/api/public/scan", {
      ...post("https://example.com"),
      headers: { "content-type": "application/json" },
    });
    expect(response.status).toBe(502);
  });
});

describe("clientAddress behind our own proxy", () => {
  const headers = (values: Record<string, string>) => ({ get: (name: string) => values[name] });

  it("separates visitors that arrive through a trusted proxy", () => {
    vi.stubEnv("TRUSTED_PROXY_IPS", "192.0.2.1");
    expect(
      clientAddress(
        headers({
          "cf-connecting-ip": "192.0.2.1",
          "x-forwarded-for": "6.6.6.6, 203.0.113.7, 192.0.2.1",
        })
      )
    ).toBe("203.0.113.7");
  });

  it("ignores a forwarded header sent by anyone else", () => {
    vi.stubEnv("TRUSTED_PROXY_IPS", "192.0.2.1");
    expect(
      clientAddress(headers({ "cf-connecting-ip": "203.0.113.9", "x-forwarded-for": "6.6.6.6" }))
    ).toBe("203.0.113.9");
  });
});
