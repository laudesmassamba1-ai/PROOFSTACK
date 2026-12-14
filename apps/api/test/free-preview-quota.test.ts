import type { ScanResult } from "@proofcore/core";
import { beforeEach, describe, expect, it } from "vitest";
import { bootstrap, type Harness } from "./harness.js";

/**
 * The two free analyses are a hard, atomic limit.
 *
 * The old gate counted finished audits and wrote the next row only after the scan. Two
 * concurrent requests could both pass. These tests keep the scan offline and assert the
 * reservation itself: one request wins the last slot, the other is refused.
 */

let harness: Harness;

beforeEach(async () => {
  harness = await bootstrap();
});

function scanResult(url: string): ScanResult {
  return {
    url,
    finalUrl: url,
    status: 200,
    contentType: "text/html; charset=utf-8",
    bytes: 512,
    durationMs: 12,
    scannedAt: "2026-12-13T10:00:00.000Z",
    findings: [],
    modules: [],
    probes: [],
    clientRendered: false,
    ownership: "unverified",
    redacted: false,
    login: null,
    verification: { tokenProvided: false, found: false, where: null },
  };
}

function stubScan(): void {
  harness.services.scan = (async (url: string) => scanResult(url)) as typeof harness.services.scan;
}

async function scan(cookie: string, workspaceId: string): Promise<Response> {
  return harness.request("/api/v1/audits", {
    method: "POST",
    cookie,
    body: JSON.stringify({ workspaceId, url: "https://example.com/" }),
  });
}

describe("free preview quota", () => {
  it("allows two scans and refuses the third", async () => {
    stubScan();
    const auth = await harness.signUp("free-limit@example.com");

    expect((await scan(auth.cookie, auth.workspaceId)).status).toBe(201);
    expect((await scan(auth.cookie, auth.workspaceId)).status).toBe(201);
    const refused = await scan(auth.cookie, auth.workspaceId);
    expect(refused.status).toBe(403);
    const body = (await refused.json()) as { error: { code: string; details: { used: number } } };
    expect(body.error.code).toBe("free_analysis_used");
    expect(body.error.details.used).toBe(2);
    expect(await harness.services.store.countFreePreviews(auth.userId)).toBe(2);
  });

  it("gives the last free analysis to exactly one of two concurrent requests", async () => {
    stubScan();
    const auth = await harness.signUp("free-race@example.com");
    expect((await scan(auth.cookie, auth.workspaceId)).status).toBe(201);

    const [first, second] = await Promise.all([
      scan(auth.cookie, auth.workspaceId),
      scan(auth.cookie, auth.workspaceId),
    ]);
    const statuses = [first.status, second.status].sort((a, b) => a - b);
    expect(statuses).toEqual([201, 403]);
    expect(await harness.services.store.countFreePreviews(auth.userId)).toBe(2);

    const third = await scan(auth.cookie, auth.workspaceId);
    expect(third.status).toBe(403);
  });
});
