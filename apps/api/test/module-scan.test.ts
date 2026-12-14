import { scanPage } from "@proofcore/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { compareScans } from "../src/scan-service.js";
import { bootstrap, paidWorkspace } from "./harness.js";

/** Running one module on its own, and comparing scans that did not cover the same ground. */

const PAGE = `<!doctype html><html lang="fr"><head><title>Boutique de test</title>
<script src="/app.js"></script></head><body><main><h1>Bonjour</h1>
<a href="/panier">Panier</a></main></body></html>`;

function site() {
  const asked: string[] = [];
  const stub = vi.fn(async (input: RequestInfo | URL) => {
    asked.push(new URL(String(input instanceof Request ? input.url : input)).pathname);
    return new Response(PAGE, { status: 200, headers: { "content-type": "text/html" } });
  });
  return { asked, stub: stub as unknown as typeof fetch };
}

afterEach(() => vi.unstubAllGlobals());

describe("module-scoped scan", () => {
  it("reports only the module asked for, and sends only its requests", async () => {
    const { asked, stub } = site();
    const result = await scanPage("https://example.com/", {
      fetchImpl: stub,
      modules: ["clean"],
    });
    expect(new Set(result.findings.map((item) => item.module))).toEqual(new Set(["clean"]));
    expect(result.modules.map((item) => item.module)).toEqual(["clean"]);
    // No checkout entry, no bundle: those belong to FLOW and OFFENSE.
    expect(asked).toEqual(["/"]);
  });

  it("still probes the journey entry when FLOW is the module asked for", async () => {
    const { asked, stub } = site();
    const result = await scanPage("https://example.com/", { fetchImpl: stub, modules: ["flow"] });
    expect(result.findings.every((item) => item.module === "flow")).toBe(true);
    expect(asked).toEqual(["/", "/panier"]);
  });

  it("runs one module through the app, and records that module only", async () => {
    vi.stubGlobal("fetch", site().stub);
    const h = await bootstrap();
    const { workspaceId, cookie } = await h.signUp("one-module@example.test");
    const response = await h.request("/api/v1/audits", {
      method: "POST",
      cookie,
      body: JSON.stringify({ workspaceId, url: "https://example.com/", modules: ["fail"] }),
    });
    expect(response.status).toBe(201);
    const body = (await response.json()) as { audit: { findings: { module: string }[] } };
    expect(body.audit.findings.length).toBeGreaterThan(0);
    expect(body.audit.findings.every((item) => item.module === "fail")).toBe(true);

    const refused = await h.request("/api/v1/audits", {
      method: "POST",
      cookie,
      body: JSON.stringify({ workspaceId, url: "https://example.com/", modules: ["everything"] }),
    });
    expect(refused.status).toBe(400);
  });
});

describe("open points", () => {
  it("counts the latest measurement of each control, per module, and never an old failure", async () => {
    let secure = false;
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(PAGE, {
            status: 200,
            headers: {
              "content-type": "text/html",
              ...(secure ? { "strict-transport-security": "max-age=31536000" } : {}),
            },
          })
      )
    );
    const h = await bootstrap();
    const { workspaceId, cookie } = await paidWorkspace(h);
    const scan = async (modules: string[]) => {
      // Two scans never share a millisecond in real life; keep it so here.
      await new Promise((resolve) => setTimeout(resolve, 5));
      const response = await h.request("/api/v1/audits", {
        method: "POST",
        cookie,
        body: JSON.stringify({ workspaceId, url: "https://example.com/", modules }),
      });
      expect(response.status).toBe(201);
    };
    const open = async (module?: string) =>
      (await (
        await h.request(
          `/api/v1/findings?workspaceId=${workspaceId}&open=1${module ? `&module=${module}` : ""}`,
          { cookie }
        )
      ).json()) as {
        total: number;
        items: { module: string; status: string; fingerprint: string }[];
      };

    await scan(["fail", "clean"]);
    const first = await open("fail");
    expect(first.total).toBeGreaterThan(0);
    expect(first.items.every((item) => item.module === "fail")).toBe(true);
    expect(first.items.every((item) => item.status !== "PASSED")).toBe(true);
    expect(first.items.map((item) => item.fingerprint)).toContain("fail:hsts");

    // The same scan again: the same points, not twice as many.
    await scan(["fail"]);
    expect((await open("fail")).total).toBe(first.total);

    secure = true;
    await scan(["fail"]);
    const after = await open("fail");
    expect(after.items.map((item) => item.fingerprint)).not.toContain("fail:hsts");

    // CLEAN did not run again: what it found is still open.
    expect((await open("clean")).total).toBeGreaterThan(0);

    const overview = (await (
      await h.request(`/api/v1/overview?workspaceId=${workspaceId}`, { cookie })
    ).json()) as { openFailures: number };
    const all = await open();
    expect(overview.openFailures).toBe(all.items.filter((item) => item.status === "FAILED").length);

    const unknown = await h.request(
      `/api/v1/findings?workspaceId=${workspaceId}&module=everything`,
      { cookie }
    );
    expect(unknown.status).toBe(422);
  });
});

describe("compareScans", () => {
  const item = (module: string, id: string, status: string) => ({
    module,
    id,
    status,
    observed: "",
    why: "",
  });
  const compare = (before: unknown[], after: unknown[]) =>
    compareScans("a", { findings: before }, "b", { findings: after });

  it("calls a point resolved when it goes from FAIL to PASS, and ignores what always passed", () => {
    const result = compare(
      [item("fail", "csp", "FAIL"), item("fail", "tls", "PASS"), item("fail", "hsts", "WARN")],
      [item("fail", "csp", "PASS"), item("fail", "tls", "PASS"), item("fail", "hsts", "WARN")]
    );
    expect(result.resolved.map((entry) => entry.id)).toEqual(["csp"]);
    expect(result.persisting.map((entry) => entry.id)).toEqual(["hsts"]);
    expect(result.counts.appeared).toBe(0);
  });

  it("says nothing about a module the later scan did not run", () => {
    const result = compare(
      [item("fail", "csp", "FAIL"), item("clean", "title", "FAIL")],
      [item("clean", "title", "SKIPPED")]
    );
    expect(result.counts).toEqual({ resolved: 0, persisting: 0, appeared: 0 });
  });
});
