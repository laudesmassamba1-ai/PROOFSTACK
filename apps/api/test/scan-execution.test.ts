import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import { migrate } from "../src/db/d1.js";
import { migrationFiles, NodeSqliteDatabase } from "../src/db/node-sqlite.js";
import { readConfig } from "../src/env.js";

/**
 * A scan must be an execution the tracker counts.
 *
 * Every counter, module card, history list and quota reads `test_runs`; the web scan used
 * to write only `page_audits`/`analyses`. A person could scan their site and still see
 * "no run", "nothing verified" and an empty history. These tests hold the projection: one
 * scan in, one countable run out, in a project that represents the address.
 */

const PASSWORD = "correct horse battery";

async function bootstrap() {
  const db = NodeSqliteDatabase.open(":memory:");
  await migrate(db, migrationFiles());
  const env = { NODE_ENV: "test", ADMIN_EMAILS: "ops@example.com" };
  const config = readConfig(env);
  const built = createApp({ db, env });
  const request = (path: string, init: RequestInit = {}) =>
    built.app.request(`http://localhost${path}`, {
      ...init,
      headers: {
        "content-type": "application/json",
        origin: config.webOrigin,
        ...(init.method && init.method !== "GET" ? { "sec-fetch-site": "same-origin" } : {}),
        ...init.headers,
      },
    });
  const signUp = async (email: string) => {
    const response = await request("/api/auth/sign-up/email", {
      method: "POST",
      body: JSON.stringify({ email, password: PASSWORD, name: "Tester" }),
    });
    expect(response.status).toBe(201);
    const cookie = (response.headers.get("set-cookie") ?? "").split(";")[0];
    const session = (await (
      await request("/api/auth/session", { headers: { cookie } })
    ).json()) as {
      workspaceId: string;
    };
    const now = new Date().toISOString();
    await built.services.billing.saveCustomer({
      id: `cus_${email}`,
      email,
      emailNormalized: email.toLowerCase(),
      name: "Tester",
      country: null,
      createdAt: now,
    });
    await built.services.billing.saveSubscription({
      id: `sub_${email}`,
      workspaceId: session.workspaceId,
      customerId: `cus_${email}`,
      planKey: "developer",
      currency: "USD",
      period: "monthly",
      state: "ACTIVE",
      currentPeriodStart: now,
      currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000).toISOString(),
      cancelAtPeriodEnd: false,
      trialEndsAt: null,
      provider: "sandbox",
      pendingPlanKey: null,
      fundedByIntentIds: [],
      createdAt: now,
      updatedAt: now,
    });
    return { cookie, workspaceId: session.workspaceId };
  };
  return {
    request,
    store: built.services.store,
    services: built.services,
    signUp,
    close: () => db.close(),
  };
}

/** A site with one failing control and one that could not be measured. */
const SITE = `<!doctype html><html><head><title>A page without a language, viewport or heading</title>
</head><body><main><p>${"Texte réel. ".repeat(40)}</p><a href="/patate">Patate</a></main>
<img src="/logo.txt"></body></html>`;

function stubSite(): typeof fetch {
  return async (input) => {
    const url = String(input);
    if (url.endsWith("/.well-known/proofcore-verification.txt")) {
      return new Response("not found", { status: 404 });
    }
    return new Response(SITE, {
      status: 200,
      headers: { "content-type": "text/html; charset=utf-8" },
    });
  };
}

let harness: Awaited<ReturnType<typeof bootstrap>>;
beforeEach(async () => {
  harness = await bootstrap();
});
afterEach(async () => {
  vi.unstubAllGlobals();
  await harness.close();
});

describe("scan executions", () => {
  it("turns a scan into a run the counters and the module cards can see", async () => {
    const who = await harness.signUp("scan-run@example.com");
    vi.stubGlobal("fetch", stubSite() as unknown as typeof fetch);

    const scanned = await harness.request("/api/v1/audits", {
      method: "POST",
      headers: { cookie: who.cookie },
      body: JSON.stringify({ workspaceId: who.workspaceId, url: "https://scan-run.example/" }),
    });
    expect(scanned.status).toBe(201);
    const body = (await scanned.json()) as { audit: { id: string } };

    // Before this projection, both lists stayed empty and the overview announced
    // "Aucune exécution." over a scan that had just cost a request and a unit.
    const runs = (await (
      await harness.request(`/api/v1/runs?workspaceId=${who.workspaceId}`, {
        headers: { cookie: who.cookie },
      })
    ).json()) as {
      items: { id: string; status: string; totals: Record<string, unknown> }[];
      total: number;
    };
    expect(runs.total).toBe(1);
    expect(runs.items[0]?.id).toBe(body.audit.id);
    expect(Object.keys(runs.items[0]?.totals ?? {})).not.toHaveLength(0);

    const overview = (await (
      await harness.request(`/api/v1/overview?workspaceId=${who.workspaceId}`, {
        headers: { cookie: who.cookie },
      })
    ).json()) as {
      recentRuns: { id: string }[];
      modules: { module: string; status: string; lastRunAt?: string }[];
      recentFailures: { id: string; module: string }[];
      projects: { id: string; baseUrl: string }[];
    };
    expect(overview.recentRuns).toHaveLength(1);
    expect(overview.recentRuns[0]?.id).toBe(body.audit.id);
    // The module cards read the run, so they stop saying "nothing verified" about a
    // page that was measured: what the scan found is what they now show.
    expect(overview.modules.some((module) => module.lastRunAt !== undefined)).toBe(true);
    expect(overview.recentFailures.length).toBeGreaterThan(0);
    // A scan of an address nobody registered still has a home: the project is the host.
    expect(overview.projects.some((project) => project.baseUrl.includes("scan-run.example"))).toBe(
      true
    );
  });

  it("points the analysis at the run it produced, instead of duplicating it", async () => {
    const who = await harness.signUp("scan-analysis@example.com");
    vi.stubGlobal("fetch", stubSite() as unknown as typeof fetch);
    const scanned = await harness.request("/api/v1/audits", {
      method: "POST",
      headers: { cookie: who.cookie },
      body: JSON.stringify({ workspaceId: who.workspaceId, url: "https://analysis.example/" }),
    });
    expect(scanned.status).toBe(201);
    const { audit } = (await scanned.json()) as { audit: { id: string } };

    const analyses = (await (
      await harness.request(`/api/v1/analyses?workspaceId=${who.workspaceId}`, {
        headers: { cookie: who.cookie },
      })
    ).json()) as { items: { id: string; runId: string | null; pageAuditId: string | null }[] };
    const match = analyses.items.find((item) => item.pageAuditId === audit.id);
    expect(match?.runId).toBe(audit.id);
  });

  it("keeps the same defect one issue across two scans, and counts both runs", async () => {
    const who = await harness.signUp("scan-identity@example.com");
    vi.stubGlobal("fetch", stubSite() as unknown as typeof fetch);
    for (let index = 0; index < 2; index += 1) {
      const response = await harness.request("/api/v1/audits", {
        method: "POST",
        headers: { cookie: who.cookie },
        body: JSON.stringify({ workspaceId: who.workspaceId, url: "https://identity.example/" }),
      });
      expect(response.status).toBe(201);
    }
    const findings = (await (
      await harness.request(`/api/v1/findings?workspaceId=${who.workspaceId}&limit=200`, {
        headers: { cookie: who.cookie },
      })
    ).json()) as { items: { fingerprint: string }[]; total: number };
    const runs = (await (
      await harness.request(`/api/v1/runs?workspaceId=${who.workspaceId}`, {
        headers: { cookie: who.cookie },
      })
    ).json()) as { total: number };
    expect(runs.total).toBe(2);
    // Two scans, two reports, so two finding rows — but one fingerprint: the workflow
    // that follows a correction follows the control, not a random id.
    const fingerprints = new Set(findings.items.map((item) => item.fingerprint));
    expect(fingerprints.size).toBeLessThan(findings.items.length);
    expect([...fingerprints].some((value) => value.startsWith("clean:"))).toBe(true);
  });
});
