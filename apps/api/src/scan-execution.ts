/**
 * A scan is an execution, and executions are what the dashboards count.
 *
 * The product had two kinds of result stored in two places: a `test_runs` row, which the
 * CLI, the engine and every counter read, and a `page_audits` row plus an `analyses` row,
 * which the web scan wrote and only the scan pages read. So a person could scan their site
 * all day and still see "no run", "nothing verified", a zero quota and an empty history:
 * the work had happened, it was simply recorded somewhere the tracker does not look.
 *
 * This module closes that gap at the source rather than patching each screen: a finished
 * scan is projected into the same `test_runs`/`reports`/`findings` tables as an engine
 * run, in a project that represents the scanned address when the person has not attached
 * one. Every counter, chart, module card and quota then reads a single truth — and the
 * scan lands where the correction workflow already knows how to review it.
 *
 * Two rules keep the projection honest:
 *  - PASS/WARN/FAIL/SKIPPED are the scan engine's own verdicts; a SKIPPED control is
 *    SKIPPED here too, never PENDING, so "not measured" cannot be read as "still running".
 *  - A finding keeps the scan's identity (`cle:lang`, `fail:csp`, …) in its fingerprint,
 *    so the same defect is one issue across scans instead of one per scan.
 */
import type {
  Finding,
  ModuleId,
  ModuleRun,
  RunStatus,
  TestCaseResult,
  TestRun,
  TestStatus,
} from "@proofcore/contracts";
import type { Services } from "./http/services.js";
import type { ProjectRecord, RunTotals } from "./store/app-store.js";

/** The scan's own vocabulary, as `scanPage` and `auditSite` emit it. */
export interface ScanFindingLike {
  module: string;
  id: string;
  status: string;
  observed: string;
  why: string;
}

export interface ScanResultLike {
  url: string;
  finalUrl: string;
  status: number;
  durationMs: number;
  findings: ScanFindingLike[];
}

const AUDIT_MODULES = new Set(["fail", "clean", "offense", "world", "flow", "exit"]);

function moduleOf(value: string): ModuleId | null {
  return AUDIT_MODULES.has(value) ? (value as ModuleId) : null;
}

function testStatusOf(value: string): TestStatus {
  switch (value) {
    case "PASS":
      return "PASSED";
    case "FAIL":
      return "FAILED";
    case "WARN":
      return "WARNING";
    case "SKIPPED":
      return "SKIPPED";
    default:
      // An unknown verdict is not a pass: it is a reading the harness could not classify.
      return "ERROR";
  }
}

function severityOf(status: TestStatus, module: ModuleId): Finding["severity"] {
  if (status === "FAILED") {
    // Security disclosure outranks a cosmetic defect; both are real, neither is invented.
    return module === "offense" ? "CRITICAL" : "HIGH";
  }
  if (status === "WARNING") return "MEDIUM";
  if (status === "ERROR") return "HIGH";
  return "INFO";
}

function runStatusOf(totals: RunTotals[]): RunStatus {
  if (totals.every((entry) => entry.total === 0)) return "NOTHING_VERIFIED";
  if (totals.some((entry) => entry.errors > 0)) return "ERROR";
  if (totals.some((entry) => entry.failed > 0)) return "FAILED";
  if (totals.some((entry) => entry.warnings > 0)) return "PARTIAL";
  return "COMPLETED";
}

function emptyTotals(): RunTotals {
  return { total: 0, passed: 0, failed: 0, warnings: 0, errors: 0, skipped: 0 };
}

/**
 * The project a scan belongs to when it was not attached to one.
 *
 * Creating it here is what makes a scan visible at all: the counters are per workspace,
 * but every history view, the module cards and the correction workflow are per project.
 * The name says what it is, so nobody mistakes it for a repository they registered.
 */
export async function projectForScan(
  services: Services,
  workspaceId: string,
  host: string
): Promise<ProjectRecord> {
  const existing = await services.store.listProjects(workspaceId);
  const match = existing.find((project) => {
    try {
      return new URL(project.baseUrl).host === host;
    } catch {
      return project.baseUrl === host;
    }
  });
  if (match) return match;
  const name = host.replace(/^www\./, "");
  const created = await services.store.createProject({
    workspaceId,
    name: name.slice(0, 80),
    baseUrl: `https://${host}`,
    stack: "web",
    environment: "production",
    enabledModules: ["fail", "clean", "offense"],
  });
  await services.store.appendAudit({
    workspaceId,
    actor: "system",
    action: "project.created",
    detail: { projectId: created.id, name: created.name, reason: "first_scan" },
  });
  return created;
}

export interface ScanExecutionInput {
  auditId: string;
  workspaceId: string;
  projectId: string | null;
  url: string;
  /** The scan started here; the run's duration is the scan's own, not the queue's. */
  startedAt: string;
  endedAt: string;
  result: ScanResultLike;
  freePreview: boolean;
}

/**
 * Write one finished scan as an execution. Returns the run id so the analysis can point
 * at it — `analyses.run_id` is what makes "this analysis is that run" a fact, not a guess.
 */
export async function recordScanExecution(
  services: Services,
  input: ScanExecutionInput
): Promise<{ runId: string; reportId: string; projectId: string }> {
  const projectId =
    input.projectId ?? (await projectForScan(services, input.workspaceId, hostOf(input.url))).id;
  // The stored report belongs to the same site as its run. Without this the site's page
  // showed the run and said "no scan yet" just below.
  if (input.projectId === null) {
    await services.store.attachPageAudit(input.workspaceId, input.auditId, projectId);
  }

  const byModule = new Map<ModuleId, ScanFindingLike[]>();
  for (const finding of input.result.findings) {
    const module = moduleOf(finding.module);
    if (!module) continue;
    const list = byModule.get(module) ?? [];
    list.push(finding);
    byModule.set(module, list);
  }

  const findings: Finding[] = [];
  const moduleRuns: ModuleRun[] = [];
  const totals: Record<string, RunTotals> = {};
  const scannedAt = input.endedAt;

  for (const [module, list] of byModule) {
    const totalsForModule = emptyTotals();
    const cases: TestCaseResult[] = [];
    for (const item of list) {
      const status = testStatusOf(item.status);
      totalsForModule.total += 1;
      if (status === "PASSED") totalsForModule.passed += 1;
      else if (status === "FAILED") totalsForModule.failed += 1;
      else if (status === "WARNING") totalsForModule.warnings += 1;
      else if (status === "ERROR") totalsForModule.errors += 1;
      else totalsForModule.skipped += 1;
      const fingerprint = `${module}:${item.id}`;
      const caseId = `${input.auditId}:${fingerprint}`;
      const findingId = `fnd_${hash(caseId)}`;
      cases.push({
        id: caseId,
        name: item.id,
        module,
        description: item.why,
        status,
        severity: severityOf(status, module),
        startedAt: input.startedAt,
        endedAt: scannedAt,
        durationMs: 0,
        environment: "production",
        suiteId: module,
        assertions: [],
        findingIds: status === "PASSED" ? [] : [findingId],
        evidence: [],
        logs: [],
        attempts: 1,
        ...(status === "SKIPPED" ? { skippedReason: item.observed || item.why } : {}),
        ...(status === "FAILED" || status === "ERROR"
          ? {
              // The failure carries the observed fact, not the reason: a reader looking at
              // a red case needs what was measured, and `description` already holds why
              // the control exists.
              failure: { message: item.observed, category: "OBSERVATION", code: item.id },
            }
          : {}),
      });
      findings.push({
        id: findingId,
        testCaseId: caseId,
        module,
        // The title is the control, not the observation: "CLEAN / lang" stays the same
        // issue from one scan to the next, so the correction workflow can follow it.
        title: `${module.toUpperCase()} · ${item.id}`,
        detail: item.observed || item.why,
        severity: severityOf(status, module),
        status,
        fingerprint,
        reproduction: {
          summary: `Scan ${input.result.finalUrl} then read ${module.toUpperCase()} · ${item.id}.`,
          command: `proofcore test --module ${module} --upload`,
          fixtureIds: [],
          environment: "production",
        },
        evidenceIds: [input.auditId],
        startedAt: input.startedAt,
        endedAt: scannedAt,
        durationMs: 0,
      });
    }
    totals[module] = totalsForModule;
    moduleRuns.push({
      module,
      status: runStatusOf([totalsForModule]),
      startedAt: input.startedAt,
      endedAt: scannedAt,
      durationMs: input.result.durationMs,
      totals: {
        ...totalsForModule,
        blocked: 0,
        notApplicable: 0,
        notConfigured: 0,
      },
      cases,
    });
  }

  const run: TestRun = {
    id: input.auditId,
    projectId,
    workspaceId: input.workspaceId,
    environment: "production",
    status: runStatusOf(Object.values(totals)),
    startedAt: input.startedAt,
    endedAt: scannedAt,
    durationMs: input.result.durationMs,
    modules: [...byModule.keys()],
    moduleRuns,
    findings,
    engineVersion: "scan",
    cliVersion: "web",
    host: { platform: "web", nodeVersion: "scan", ci: false },
  };

  // A scan report lives as long as the plan's retention: the run row is the ledger, the
  // report is the customer's content, and the sweep deletes it on the same boundary as
  // an uploaded run.
  const retention = (await services.meter.snapshot(input.workspaceId, services.clock()))
    .entitlements.entitlements.report_retention_days;
  const saved = await services.store.saveRun({
    run,
    projectId,
    workspaceId: input.workspaceId,
    totals,
    retainedUntil: new Date(
      new Date(input.endedAt).getTime() +
        (typeof retention === "number" ? retention : 14) * 86_400_000
    ).toISOString(),
  });
  if (run.status !== "NOTHING_VERIFIED") {
    await services.store.markProjectRun(projectId, input.startedAt, run.status);
  }
  return { runId: saved.runId, reportId: saved.reportId, projectId };
}

/** A stable 20-hex id: the same scan and control always mint the same finding id. */
function hash(value: string): string {
  let a = 0x811c9dc5;
  let b = 0x9e3779b9;
  for (const char of value) {
    const code = char.codePointAt(0) ?? 0;
    a = Math.imul(a ^ code, 0x01000193);
    b = Math.imul(b ^ code, 0x85ebca6b) ^ (b >>> 13);
  }
  const hex = (n: number) => (n >>> 0).toString(16).padStart(8, "0");
  return `${hex(a)}${hex(b)}${hex(a ^ b)}`.slice(0, 20);
}

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}
