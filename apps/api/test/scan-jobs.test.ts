import { afterEach, describe, expect, it, vi } from "vitest";
import { type ScanWorker, startScanWorker } from "../src/scan-worker.js";
import { bootstrap, type Harness, json, paidWorkspace } from "./harness.js";

/**
 * The queue's contract, proven without the internet.
 *
 * A job is accepted before any scan runs, a worker completes it exactly once, and a
 * report that already exists makes a retry a no-op instead of a second scan.
 */

let harness: Harness;
let worker: ScanWorker | null = null;

afterEach(async () => {
  await worker?.stop();
  worker = null;
  vi.unstubAllGlobals();
});

function stubPage(): void {
  vi.stubGlobal(
    "fetch",
    (async () =>
      new Response(
        "<!doctype html><html><head><title>Fixture</title></head><body><h1>Bonjour</h1></body></html>",
        { status: 200, headers: { "content-type": "text/html; charset=utf-8" } }
      )) as unknown as typeof fetch
  );
}

async function waitFor<T>(read: () => Promise<T | null>, timeoutMs = 5_000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await read();
    if (value) return value;
    if (Date.now() > deadline) throw new Error("timed out waiting for the scan job");
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}

describe("scan job queue", () => {
  it("refuses a free workspace and accepts a paid batch without scanning", async () => {
    harness = await bootstrap();
    const free = await harness.signUp("free-queue@example.com");
    const refused = await harness.request("/api/v1/audits/jobs", {
      method: "POST",
      cookie: free.cookie,
      body: JSON.stringify({
        workspaceId: free.workspaceId,
        urls: ["https://example.com/"],
      }),
    });
    expect(refused.status).toBe(403);
    expect(((await refused.json()) as { error: { code: string } }).error.code).toBe(
      "plan_required"
    );

    const paid = await paidWorkspace(harness);
    const accepted = await harness.request("/api/v1/audits/jobs", {
      method: "POST",
      cookie: paid.cookie,
      body: JSON.stringify({
        workspaceId: paid.workspaceId,
        projectId: paid.projectId,
        urls: ["https://example.com/", "https://example.com/", "https://example.org/"],
      }),
    });
    expect(accepted.status).toBe(202);
    const body = (await accepted.json()) as {
      accepted: number;
      jobs: { id: string; status: string; auditId: string | null }[];
    };
    // The duplicate URL is one job.
    expect(body.accepted).toBe(2);
    expect(body.jobs.every((job) => job.status === "queued")).toBe(true);
    expect(body.jobs.every((job) => job.auditId === null)).toBe(true);
  });

  it("claims and completes a job with the worker, then exposes its report", async () => {
    harness = await bootstrap();
    stubPage();
    const paid = await paidWorkspace(harness);
    const queued = await harness.request("/api/v1/audits/jobs", {
      method: "POST",
      cookie: paid.cookie,
      body: JSON.stringify({
        workspaceId: paid.workspaceId,
        urls: ["https://example.com/"],
      }),
    });
    expect(queued.status).toBe(202);
    const [job] = ((await queued.json()) as { jobs: { id: string }[] }).jobs;

    worker = startScanWorker(harness.services, { concurrency: 1, pollMs: 10, retryBaseMs: 10 });
    const completed = await waitFor(async () => {
      const row = await harness.services.store.getScanJob(paid.workspaceId, job.id);
      return row?.status === "completed" ? row : null;
    });
    expect(completed.auditId).toBeTruthy();
    expect(completed.attempts).toBe(1);

    const detail = await harness.request(
      `/api/v1/audits/jobs/${job.id}?workspaceId=${paid.workspaceId}`,
      { cookie: paid.cookie }
    );
    expect(detail.status).toBe(200);
    const payload = await json<{ job: { status: string }; audit: { result: unknown } }>(detail);
    expect(payload.job.status).toBe("completed");
    expect(payload.audit.result).toBeTruthy();
  });

  it("completes a retry from the existing report instead of scanning twice", async () => {
    harness = await bootstrap();
    const paid = await paidWorkspace(harness);
    const queued = await harness.request("/api/v1/audits/jobs", {
      method: "POST",
      cookie: paid.cookie,
      body: JSON.stringify({
        workspaceId: paid.workspaceId,
        urls: ["https://example.com/"],
      }),
    });
    const [job] = ((await queued.json()) as { jobs: { id: string }[] }).jobs;
    const auditId = `aud_${job.id.replace(/^job_/, "").slice(0, 20)}`;

    await harness.services.store.createPageAudit({
      id: auditId,
      workspaceId: paid.workspaceId,
      createdBy: paid.userId,
      url: "https://example.com/",
      finalUrl: "https://example.com/",
      status: 200,
      durationMs: 5,
      worstVerdict: "pass",
      failed: 0,
      warnings: 0,
      payload: JSON.stringify({ findings: [] }),
      ownership: "unverified",
      redacted: false,
    });

    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch as unknown as typeof fetch);
    worker = startScanWorker(harness.services, { concurrency: 1, pollMs: 10 });
    const completed = await waitFor(async () => {
      const row = await harness.services.store.getScanJob(paid.workspaceId, job.id);
      return row?.status === "completed" ? row : null;
    });
    expect(completed.auditId).toBe(auditId);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("cancels a queued job and never hands it to a worker", async () => {
    harness = await bootstrap();
    const paid = await paidWorkspace(harness);
    const queued = await harness.request("/api/v1/audits/jobs", {
      method: "POST",
      cookie: paid.cookie,
      body: JSON.stringify({
        workspaceId: paid.workspaceId,
        urls: ["https://example.com/"],
      }),
    });
    const [job] = ((await queued.json()) as { jobs: { id: string }[] }).jobs;
    const cancelled = await harness.request(
      `/api/v1/audits/jobs/${job.id}?workspaceId=${paid.workspaceId}`,
      { method: "DELETE", cookie: paid.cookie }
    );
    expect(cancelled.status).toBe(200);
    const again = await waitFor(async () => {
      const row = await harness.services.store.getScanJob(paid.workspaceId, job.id);
      return row?.status === "cancelled" ? row : null;
    });
    expect(again.completedAt).toBeTruthy();
    expect(await harness.services.store.claimScanJob({ leaseMs: 60_000 })).toBeNull();
  });

  it("serializes two concurrent enqueues without losing a batch", async () => {
    harness = await bootstrap();
    const paid = await paidWorkspace(harness);
    const urls = (tag: string) =>
      Array.from({ length: 5 }, (_, index) => `https://example.com/${tag}/${index}`);
    const [first, second] = await Promise.all([
      harness.services.store.enqueueScanJobs({
        workspaceId: paid.workspaceId,
        createdBy: paid.userId,
        urls: urls("a"),
      }),
      harness.services.store.enqueueScanJobs({
        workspaceId: paid.workspaceId,
        createdBy: paid.userId,
        urls: urls("b"),
      }),
    ]);
    expect(first).toHaveLength(5);
    expect(second).toHaveLength(5);
    expect(await harness.services.store.countScanJobs({ statuses: ["queued"] })).toBe(10);
  });

  it("refuses to overfill the global queue", async () => {
    harness = await bootstrap({ SCAN_QUEUE_LIMIT: "2" });
    const paid = await paidWorkspace(harness);
    const first = await harness.request("/api/v1/audits/jobs", {
      method: "POST",
      cookie: paid.cookie,
      body: JSON.stringify({
        workspaceId: paid.workspaceId,
        urls: ["https://example.com/"],
      }),
    });
    expect(first.status).toBe(202);
    const second = await harness.request("/api/v1/audits/jobs", {
      method: "POST",
      cookie: paid.cookie,
      body: JSON.stringify({
        workspaceId: paid.workspaceId,
        urls: ["https://example.org/", "https://example.net/"],
      }),
    });
    expect(second.status).toBe(503);
    expect(((await second.json()) as { error: { code: string } }).error.code).toBe(
      "scan_queue_full"
    );
  });
});
