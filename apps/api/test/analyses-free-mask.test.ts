import type { ScanFinding, ScanResult } from "@proofcore/core";
import { beforeEach, describe, expect, it } from "vitest";
import { previewShownCount } from "../src/free-preview.js";
import { recordScanAnalysis } from "../src/routes/analyses.js";
import { bootstrap, type Harness } from "./harness.js";

/**
 * A free analysis shows 60 % of its tests, and the other 40 % never leave the server.
 *
 * The scan stores the preview, but the streaming route used to store the full report, and
 * rows written before the rule still hold it. These tests seed exactly that row — a full
 * payload marked `free_preview` — and assert that every read path (findings, report,
 * evidence, audit detail, counters) returns only the visible share.
 */

let harness: Harness;

beforeEach(async () => {
  harness = await bootstrap();
});

function finding(
  module: ScanFinding["module"],
  id: string,
  status: ScanFinding["status"]
): ScanFinding {
  return { module, id, status, observed: `${id} observed`, why: `${id} matters` };
}

/** Ten findings: five in FAIL, two in CLEAN, three in WORLD. */
const FINDINGS: ScanFinding[] = [
  finding("fail", "f1", "FAIL"),
  finding("fail", "f2", "FAIL"),
  finding("fail", "f3", "WARN"),
  finding("fail", "f4", "PASS"),
  finding("fail", "f5", "SKIPPED"),
  finding("clean", "c1", "FAIL"),
  finding("clean", "c2", "PASS"),
  finding("world", "w1", "FAIL"),
  finding("world", "w2", "WARN"),
  finding("world", "w3", "PASS"),
];

const SHOWN = previewShownCount(FINDINGS.length);
/** The fixed order: module, then failures first, then id. */
const ORDERED_IDS = ["f1", "f2", "f3", "f4", "f5", "c1", "c2", "w1", "w2", "w3"];
const VISIBLE_IDS = ORDERED_IDS.slice(0, SHOWN);

function fullResult(): ScanResult {
  return {
    url: "https://shop.example/",
    finalUrl: "https://shop.example/",
    status: 200,
    contentType: "text/html; charset=utf-8",
    bytes: 2048,
    durationMs: 120,
    scannedAt: "2026-12-15T10:00:00.000Z",
    findings: FINDINGS,
    modules: [
      { module: "fail", passed: 1, warnings: 1, failed: 2, skipped: 1, score: 40, verdict: "fail" },
      {
        module: "clean",
        passed: 1,
        warnings: 0,
        failed: 1,
        skipped: 0,
        score: 50,
        verdict: "fail",
      },
      {
        module: "world",
        passed: 1,
        warnings: 1,
        failed: 1,
        skipped: 0,
        score: 50,
        verdict: "fail",
      },
    ],
    probes: [],
    clientRendered: false,
    ownership: "unverified",
    redacted: false,
    login: null,
    verification: { tokenProvided: false, found: false, where: null },
  };
}

async function seed(
  workspaceId: string,
  createdBy: string,
  auditId: string,
  freePreview: boolean
): Promise<{ auditId: string; analysisId: string }> {
  await harness.services.store.createPageAudit({
    id: auditId,
    workspaceId,
    createdBy,
    url: "https://shop.example/",
    finalUrl: "https://shop.example/",
    status: 200,
    durationMs: 120,
    worstVerdict: "fail",
    failed: 3,
    warnings: 2,
    payload: JSON.stringify(fullResult()),
    ownership: "unverified",
    redacted: false,
    freePreview,
  });
  const analysisId = await recordScanAnalysis(harness.services, {
    auditId,
    workspaceId,
    projectId: null,
    createdBy,
    url: "https://shop.example/",
    source: "WEB",
    startedAt: "2026-12-15T10:00:00.000Z",
    endedAt: "2026-12-15T10:00:01.000Z",
    modules: FINDINGS.map((item) => item.module),
    environment: "production",
    // The stored counters cover every test: the read path must not repeat them.
    result: { failed: 3, warnings: 2, passed: 3, httpStatus: 200 },
    freePreview,
  });
  return { auditId, analysisId };
}

describe("free analysis mask", () => {
  it("returns only the visible findings, and their counters, to a free account", async () => {
    const auth = await harness.signUp("free-mask@example.com");
    const { auditId, analysisId } = await seed(auth.workspaceId, auth.userId, "aud_free", true);

    const findings = (await (
      await harness.request(
        `/api/v1/analyses/${analysisId}/findings?workspaceId=${auth.workspaceId}`,
        {
          cookie: auth.cookie,
        }
      )
    ).json()) as {
      findings: { items: { controlId: string }[]; total: number };
      counts: { byStatus: { FAILED: number; WARNING: number; PASSED: number } };
    };
    // The mask picks the first 60 % in its own fixed order; the endpoint then sorts for
    // display, so the assertion is on the set, not on the display order.
    expect(new Set(findings.findings.items.map((item) => item.controlId))).toEqual(
      new Set(VISIBLE_IDS)
    );
    expect(findings.findings.total).toBe(SHOWN);
    expect(findings.counts.byStatus).toMatchObject({ FAILED: 3, WARNING: 1, PASSED: 1 });

    const report = (await (
      await harness.request(
        `/api/v1/analyses/${analysisId}/report?workspaceId=${auth.workspaceId}&format=json`,
        {
          cookie: auth.cookie,
        }
      )
    ).json()) as {
      findings: { controlId: string }[];
      evidence: { findings: { id: string }[]; modules?: unknown };
    };
    expect(new Set(report.findings.map((item) => item.controlId))).toEqual(new Set(VISIBLE_IDS));
    expect(new Set(report.evidence.findings.map((item) => item.id))).toEqual(new Set(VISIBLE_IDS));
    expect(report.evidence.modules).toBeUndefined();

    const detail = (await (
      await harness.request(`/api/v1/analyses/${analysisId}?workspaceId=${auth.workspaceId}`, {
        cookie: auth.cookie,
      })
    ).json()) as { analysis: { result: { failed: number; warnings: number; passed: number } } };
    expect(detail.analysis.result).toMatchObject({ failed: 3, warnings: 1, passed: 1 });

    const audit = (await (
      await harness.request(`/api/v1/audits/${auditId}?workspaceId=${auth.workspaceId}`, {
        cookie: auth.cookie,
      })
    ).json()) as { result: { findings: { id: string }[]; modules?: unknown } };
    expect(new Set(audit.result.findings.map((item) => item.id))).toEqual(new Set(VISIBLE_IDS));
    expect(audit.result.modules).toBeUndefined();
  });

  it("keeps the whole report for a paid analysis", async () => {
    const auth = await harness.signUp("paid-mask@example.com");
    const { analysisId } = await seed(auth.workspaceId, auth.userId, "aud_paid", false);

    const findings = (await (
      await harness.request(
        `/api/v1/analyses/${analysisId}/findings?workspaceId=${auth.workspaceId}`,
        {
          cookie: auth.cookie,
        }
      )
    ).json()) as { findings: { items: { controlId: string }[]; total: number } };
    expect(findings.findings.total).toBe(FINDINGS.length);
    expect(new Set(findings.findings.items.map((item) => item.controlId))).toEqual(
      new Set(ORDERED_IDS)
    );
  });

  it("says which checks it kept, instead of calling them not tested", async () => {
    const auth = await harness.signUp("mask-overview@example.com");
    const modules = async () => {
      const response = await harness.request(`/api/v1/overview?workspaceId=${auth.workspaceId}`, {
        cookie: auth.cookie,
      });
      expect(response.status).toBe(200);
      const body = (await response.json()) as { modules: { module: string; withheld?: true }[] };
      return body.modules.filter((item) => item.withheld).map((item) => item.module);
    };
    expect(await modules()).toEqual([]);
    await harness.services.store.createPageAudit({
      id: "aud_overview",
      workspaceId: auth.workspaceId,
      createdBy: auth.userId,
      url: "https://example.com/",
      finalUrl: "https://example.com/",
      status: 200,
      durationMs: 10,
      worstVerdict: "pass",
      failed: 0,
      warnings: 0,
      payload: JSON.stringify({
        findings: [],
        preview: {
          locked: [
            { module: "world", id: "lang" },
            { module: "world", id: "dates" },
            { module: "exit", id: "export" },
          ],
        },
      }),
      ownership: "unverified",
      redacted: false,
      projectId: null,
      freePreview: true,
    });
    expect(await modules()).toEqual(["world", "exit"]);
  });

  it("does not hand a free analysis to another workspace", async () => {
    const owner = await harness.signUp("mask-owner@example.com");
    const stranger = await harness.signUp("mask-stranger@example.com");
    const { analysisId } = await seed(owner.workspaceId, owner.userId, "aud_owner", true);

    const response = await harness.request(
      `/api/v1/analyses/${analysisId}/findings?workspaceId=${stranger.workspaceId}`,
      { cookie: stranger.cookie }
    );
    expect(response.status).toBe(404);
  });
});
