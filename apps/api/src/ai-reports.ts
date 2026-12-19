import { resolveEntitlements } from "@proofcore/billing";
import type { TestRun } from "@proofcore/contracts";
import {
  compareFindings,
  compareFindingsForDisplay,
  controlFor,
  type Finding,
  SCAN_MODULES,
  type ScanFinding,
  type ScanModule,
  type ScanModuleSummary,
  type ScanResult,
} from "@proofcore/core";
import { findingsForAnalysis } from "./findings.js";
import { buildPreview, FREE_PREVIEW_LIMIT } from "./free-preview.js";
import { HttpError } from "./http/errors.js";
import type { Services } from "./http/services.js";
import { scannable } from "./scan-service.js";
import type { AnalysisRecord, Role } from "./store/app-store.js";

/**
 * What the assistant reads from stored scans, and what it may offer to do next.
 *
 * Two rules hold everywhere in this file:
 *
 *  - The assistant reads a report as the person sees it: the results the free offer shows,
 *    and the names of the other tests. Every tool goes through the readers of this file.
 *  - The assistant never spends a quota by itself. It proposes an action; the interface
 *    draws a button; the click calls the same route as the rest of the product, with the
 *    same role, quota and rate checks.
 */

/** A button the interface draws. Only the server builds one, from identifiers it resolved. */
export type AssistantAction =
  | {
      kind: "scan";
      url: string;
      /** `null` means every module. */
      modules: ScanModule[] | null;
      projectId: string | null;
      quota: { free: boolean; remaining: number | null; limit: number | null };
    }
  | {
      kind: "remediation";
      analysisId: string;
      findingKey: string;
      module: string;
      title: string;
    }
  | { kind: "report"; auditId: string; url: string };

export interface AssistantToolResult {
  content: Record<string, unknown>;
  summary: string;
  actions?: AssistantAction[];
}

/** Tools that change the workspace or spend its quota: a viewer has neither right. */
const MEMBER_TOOLS = new Set([
  "project_code_change",
  "module_configure",
  "module_run",
  "save_scenario",
  "open_remediation",
  "verify_remediation",
  "remember",
  "site_audit",
  "fail_scan",
  "clean_audit",
  "propose_scan",
]);

/** Complete live measurements. The free offer is a masked report, so they are not part of it. */
const PAID_TOOLS = new Set(["site_audit", "fail_scan", "clean_audit"]);

/** Why this person may not use this tool here, or `null`. The same rules as the routes. */
export async function toolRefusal(
  services: Services,
  workspaceId: string,
  role: Role,
  tool: string
): Promise<AssistantToolResult | null> {
  if (role === "viewer" && MEMBER_TOOLS.has(tool)) {
    return {
      content: {
        error: "insufficient_role",
        hint: "This person has read access. They can ask an owner or an admin for member rights.",
      },
      summary: "refusé (lecture seule dans cet espace)",
    };
  }
  if (PAID_TOOLS.has(tool) && !(await isEntitled(services, workspaceId))) {
    return {
      content: {
        error: "plan_required",
        hint: "Without a subscription, offer the free scan with propose_scan. Nothing was measured here.",
      },
      summary: "refusé (analyse complète réservée à l'abonnement)",
    };
  }
  return null;
}

async function isEntitled(services: Services, workspaceId: string): Promise<boolean> {
  return (await resolveEntitlements(services.billing, workspaceId, services.clock())).entitled;
}

// ------------------------------------------------------------ the free offer's rule

const testKey = (module: string, id: string) => `${module}:${id}`;

type AuditRow = Record<string, unknown>;

type StoredReport = Partial<ScanResult> & {
  preview?: { locked?: { module: string; id: string }[] };
  /** Present when the scan read several pages: defects that are about the site as a whole. */
  site?: { findings?: { module: string; id: string; status: string; observed: string }[] };
};

function payloadOf(row: AuditRow): StoredReport | null {
  try {
    const parsed: unknown =
      typeof row.payload === "string" ? JSON.parse(row.payload) : (row.payload ?? null);
    return typeof parsed === "object" && parsed !== null ? (parsed as StoredReport) : null;
  } catch {
    return null;
  }
}

/** The tests a free report names without giving their result. Empty for a paid report. */
function lockedTests(row: AuditRow, payload: StoredReport | null): Set<string> {
  if (!Number(row.free_preview ?? 0) || !payload) return new Set();
  const locked =
    payload.preview?.locked ??
    (Array.isArray(payload.findings)
      ? buildPreview(payload as ScanResult).preview.locked
      : undefined);
  return new Set((locked ?? []).map((test) => testKey(test.module, test.id)));
}

/** The findings of an analysis the person may read, and the tests withheld by the free offer. */
export async function readableFindings(
  services: Services,
  analysis: AnalysisRecord
): Promise<{
  findings: Finding[];
  measuredModules: string[];
  loaded: boolean;
  withheld: string[];
}> {
  const loaded = await findingsForAnalysis(services, analysis);
  const row = analysis.pageAuditId
    ? await services.store.getPageAudit(analysis.workspaceId, analysis.pageAuditId)
    : null;
  const locked = row ? lockedTests(row, payloadOf(row)) : new Set<string>();
  return {
    ...loaded,
    findings: loaded.findings.filter(
      (finding) => !locked.has(testKey(finding.module, finding.controlId))
    ),
    withheld: [...locked],
  };
}

/** True when the free offer withholds this finding: no tool may explain, fix or track it. */
export async function isWithheld(
  services: Services,
  workspaceId: string,
  analysisId: string,
  findingKey: string
): Promise<boolean> {
  const analysis = analysisId ? await services.store.getAnalysis(workspaceId, analysisId) : null;
  if (!analysis) return false;
  // `all` must be the unmasked list: a finding the free offer withholds must still be
  // found here, or the tool answers "not found" instead of naming the withholding.
  const [all, readable] = await Promise.all([
    findingsForAnalysis(services, analysis, { mask: false }),
    readableFindings(services, analysis),
  ]);
  return (
    all.findings.some((finding) => finding.key === findingKey) &&
    !readable.findings.some((finding) => finding.key === findingKey)
  );
}

export const WITHHELD_RESULT: AssistantToolResult = {
  content: {
    error: "withheld_by_free_offer",
    hint: "The free report names this test but withholds its result. Say so; never guess it.",
  },
  summary: "résultat réservé au rapport complet",
};

/** An execution report without the cases a free scan withholds. */
export async function readableRun(
  services: Services,
  workspaceId: string,
  report: TestRun
): Promise<TestRun> {
  // A web scan's execution carries the scan's own id.
  const row = await services.store.getPageAudit(workspaceId, report.id);
  const locked = row ? lockedTests(row, payloadOf(row)) : new Set<string>();
  if (locked.size === 0) return report;
  const shown = report.moduleRuns.map((moduleRun) => {
    const cases = moduleRun.cases.filter(
      (item) => !locked.has(testKey(moduleRun.module, item.name))
    );
    const count = (status: string) => cases.filter((item) => item.status === status).length;
    return {
      ...moduleRun,
      cases,
      // Counts and status describe the cases listed here, and no others.
      status: statusOf(cases),
      totals: {
        ...moduleRun.totals,
        total: cases.length,
        passed: count("PASSED"),
        failed: count("FAILED"),
        warnings: count("WARNING"),
        errors: count("ERROR"),
        skipped: count("SKIPPED"),
      },
    };
  });
  return {
    ...report,
    status: statusOf(shown.flatMap((moduleRun) => moduleRun.cases)),
    moduleRuns: shown,
    findings: report.findings.filter((finding) => !locked.has(finding.fingerprint ?? "")),
  };
}

/** The status of a run, concluded from the cases it lists. */
function statusOf(cases: readonly { status: string }[]): TestRun["status"] {
  const has = (status: string) => cases.some((item) => item.status === status);
  if (cases.length === 0) return "NOTHING_VERIFIED";
  if (has("ERROR")) return "ERROR";
  if (has("FAILED")) return "FAILED";
  return has("WARNING") ? "PARTIAL" : "COMPLETED";
}

/** The run list as the person may read it: same rule as `readableRun`, for counts and status. */
export async function readableRuns<
  T extends { id: string; status: string; totals: Record<string, unknown> },
>(services: Services, workspaceId: string, runs: readonly T[]): Promise<T[]> {
  return Promise.all(
    runs.map(async (run) => {
      const row = await services.store.getPageAudit(workspaceId, run.id);
      if (!row || !Number(row.free_preview ?? 0)) return run;
      const stored = await services.store.getReportByRunId(workspaceId, run.id);
      // Without its report, what a free run may say is unknown: nothing is said.
      if (!stored) return { ...run, status: "NOTHING_VERIFIED", totals: {} };
      const report = await readableRun(services, workspaceId, stored);
      return {
        ...run,
        status: report.status,
        totals: Object.fromEntries(report.moduleRuns.map((item) => [item.module, item.totals])),
      };
    })
  );
}

/** The `module:test` keys withheld in this workspace's free reports; empty with a subscription. */
export async function withheldKeys(services: Services, workspaceId: string): Promise<Set<string>> {
  if (await isEntitled(services, workspaceId)) return new Set();
  const { rows } = await services.store.listAnalyses(workspaceId, { limit: 20, offset: 0 });
  const keys = new Set<string>();
  for (const analysis of rows) {
    if (analysis.metadata.freePreview !== true || !analysis.pageAuditId) continue;
    const row = await services.store.getPageAudit(workspaceId, analysis.pageAuditId);
    if (row) for (const key of lockedTests(row, payloadOf(row))) keys.add(key);
  }
  return keys;
}

// ---------------------------------------------------------------------- reading

const clip = (value: string, max: number) =>
  value.length <= max ? value : `${value.slice(0, max)}…`;

const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");

const isOpen = (finding: Finding) => finding.status === "FAILED" || finding.status === "WARNING";

/** Find the report a question is about: the one named, else the latest that fits. */
async function findReport(
  services: Services,
  workspaceId: string,
  args: Record<string, unknown>
): Promise<{ analysis: AnalysisRecord | null; row: AuditRow } | null> {
  const auditId = text(args.auditId);
  if (auditId) {
    const row = await services.store.getPageAudit(workspaceId, auditId);
    if (!row) return null;
    const linked = text(row.analysis_id);
    return { analysis: linked ? await services.store.getAnalysis(workspaceId, linked) : null, row };
  }
  const analysisId = text(args.analysisId);
  const candidates = analysisId
    ? [await services.store.getAnalysis(workspaceId, analysisId)]
    : (
        await services.store.listAnalyses(workspaceId, {
          limit: 20,
          offset: 0,
          projectId: text(args.projectId) || null,
        })
      ).rows;
  const module = text(args.module);
  for (const analysis of candidates) {
    if (!analysis?.pageAuditId) continue;
    if (module && !analysis.coverage.measuredModules.includes(module)) continue;
    const row = await services.store.getPageAudit(workspaceId, analysis.pageAuditId);
    if (row) return { analysis, row };
  }
  return null;
}

/**
 * `latest_report`: the last scan, with the gestures its browser made.
 *
 * `get_report` reads an execution by its id; this answers "explain my last report", which
 * names no id and wants the visit as well as the findings.
 */
export async function latestReport(
  services: Services,
  workspaceId: string,
  args: Record<string, unknown>
): Promise<AssistantToolResult> {
  const found = await findReport(services, workspaceId, args);
  const payload = found ? payloadOf(found.row) : null;
  if (!found || !payload) {
    return {
      content: {
        error: "no_report",
        hint: "No scan matches in this workspace. Offer one with propose_scan; invent no result.",
      },
      summary: "aucun rapport",
    };
  }
  const { row, analysis } = found;
  const module = text(args.module);
  const wanted = (value: string | null) => !module || value === module;
  const locked = lockedTests(row, payload);
  const free = Boolean(Number(row.free_preview ?? 0));
  const findings = ((payload.findings ?? []) as ScanFinding[]).filter(
    (finding) => wanted(finding.module) && !locked.has(testKey(finding.module, finding.id))
  );
  const open = findings.filter((item) => item.status === "FAIL" || item.status === "WARN");
  const keys = new Map<string, string>(
    analysis
      ? (await readableFindings(services, analysis)).findings.map(
          (finding) => [testKey(finding.module, finding.controlId), finding.key] as const
        )
      : []
  );
  const auditId = String(row.id);
  const visit = payload.visit;
  const siteDefects = (payload.site?.findings ?? []).filter(
    (item) => (item.status === "FAIL" || item.status === "WARN") && wanted(item.module)
  );
  return {
    content: {
      auditId,
      analysisId: analysis?.id ?? null,
      projectId: row.project_id ? String(row.project_id) : null,
      url: payload.finalUrl ?? payload.url ?? String(row.url),
      scannedAt: String(row.created_at),
      httpStatus: payload.status ?? null,
      counts: {
        failed: open.filter((item) => item.status === "FAIL").length,
        warnings: open.filter((item) => item.status === "WARN").length,
        passed: findings.filter((item) => item.status === "PASS").length,
        notMeasured: findings.filter((item) => item.status === "SKIPPED").length,
      },
      // Scores are computed from every test: a free report does not carry them.
      ...(free
        ? {}
        : {
            modules: ((payload.modules ?? []) as ScanModuleSummary[]).filter((item) =>
              wanted(item.module)
            ),
          }),
      problems: open.slice(0, 25).map((item) => ({
        test: testKey(item.module, item.id),
        findingKey: keys.get(testKey(item.module, item.id)) ?? null,
        status: item.status,
        observed: clip(item.observed, 320),
        why: clip(item.why, 240),
      })),
      ...(open.length > 25 ? { problemsNotListed: open.length - 25 } : {}),
      ...(siteDefects.length > 0
        ? {
            siteDefects: siteDefects.slice(0, 15).map((item) => ({
              test: testKey(item.module, item.id),
              status: item.status,
              observed: clip(item.observed, 240),
            })),
          }
        : {}),
      notMeasured: findings
        .filter((item) => item.status === "SKIPPED")
        .slice(0, 15)
        .map((item) => ({
          test: testKey(item.module, item.id),
          reason: clip(item.observed || item.why, 200),
        })),
      visit: visit
        ? {
            ran: visit.ran,
            ...(visit.reason ? { reason: clip(visit.reason, 200) } : {}),
            journeysChosenBy: visit.plannedBy,
            gestures: visit.steps
              .filter((step) => step.module === null || wanted(step.module))
              .slice(0, 40)
              .map((step) => ({
                module: step.module,
                status: step.status,
                gesture: clip(step.label.en, 160),
                // A free report names the gestures; their results come with the complete one.
                ...(step.detail && !free ? { result: clip(step.detail.en, 240) } : {}),
              })),
          }
        : { ran: false, reason: "this report was made without a browser visit" },
      ...(locked.size > 0
        ? {
            withheld: {
              count: locked.size,
              tests: [...locked].filter((key) => !module || key.startsWith(`${module}:`)),
              note: "Free report: these tests ran, their results are withheld. Never guess them.",
            },
          }
        : {}),
    },
    summary: `${open.length} point(s) ouvert(s) sur ${findings.length} test(s) · ${hostOf(
      payload.finalUrl ?? String(row.url)
    )}${visit?.ran ? ` · ${visit.steps.length} geste(s)` : ""}`,
    actions: [{ kind: "report", auditId, url: String(payload.finalUrl ?? row.url) }],
  };
}

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

/**
 * Compare two analyses through the free mask. Without ids, the latest scan is compared with
 * the previous scan of the same address: that is what "what changed?" means.
 */
export async function compareReports(
  services: Services,
  workspaceId: string,
  args: Record<string, unknown>
) {
  let baseId = text(args.base);
  let targetId = text(args.target);
  if (!baseId && !targetId) {
    const { rows } = await services.store.listAnalyses(workspaceId, {
      limit: 50,
      offset: 0,
      projectId: text(args.projectId) || null,
    });
    const scans = rows.filter((row) => row.pageAuditId);
    const latest = scans[0];
    const previous = scans.slice(1).find((row) => row.target === latest?.target);
    if (!latest || !previous) return "nothing_to_compare" as const;
    baseId = previous.id;
    targetId = latest.id;
  }
  if (!baseId || !targetId) return "ids_required" as const;
  const [base, target] = await Promise.all([
    services.store.getAnalysis(workspaceId, baseId),
    services.store.getAnalysis(workspaceId, targetId),
  ]);
  if (!base || !target) return "analysis_not_found" as const;
  const [before, after] = await Promise.all([
    readableFindings(services, base),
    readableFindings(services, target),
  ]);
  // A test withheld on one side was not compared: it must not read as fixed or new.
  const withheld = new Set([...before.withheld, ...after.withheld]);
  const kept = (findings: Finding[]) =>
    findings.filter((finding) => !withheld.has(testKey(finding.module, finding.controlId)));
  return {
    base,
    target,
    withheld: withheld.size,
    comparison: compareFindings(kept(before.findings), kept(after.findings), {
      before: before.measuredModules,
      after: after.measuredModules,
    }),
  };
}

const EFFORT_FR: Record<string, string> = { low: "léger", medium: "moyen", high: "lourd" };

/**
 * `correction_order`: what to fix first, and why that order.
 *
 * The order is the product's own display order (exposure, then priority, then confirmed
 * failures before warnings), not the model's opinion. Each line carries what decided it.
 */
export async function correctionOrder(
  services: Services,
  workspaceId: string,
  args: Record<string, unknown>
): Promise<AssistantToolResult> {
  const named = text(args.analysisId);
  const analysis = named
    ? await services.store.getAnalysis(workspaceId, named)
    : ((await findReport(services, workspaceId, args))?.analysis ?? null);
  if (!analysis) {
    return {
      content: {
        error: "no_report",
        hint: "No analysis matches in this workspace. Offer a scan with propose_scan.",
      },
      summary: "aucun rapport",
    };
  }
  const { findings, withheld } = await readableFindings(services, analysis);
  const module = text(args.module);
  const open = findings
    .filter((finding) => isOpen(finding) && (!module || finding.module === module))
    .sort(compareFindingsForDisplay);
  const shown = open.slice(0, 10);
  const tracked = await Promise.all(
    shown.map((finding) =>
      services.store.findRemediationByFinding(workspaceId, analysis.id, finding.key)
    )
  );
  return {
    content: {
      analysisId: analysis.id,
      target: analysis.target,
      rule: "Exposure first, then priority, then failures before warnings. Measured, not guessed.",
      open: open.length,
      order: shown.map((finding, index) => {
        const control = controlFor(finding.module as ScanModule, finding.controlId);
        return {
          rank: index + 1,
          findingKey: finding.key,
          module: finding.module,
          title: finding.title,
          status: finding.status,
          severity: finding.severity,
          priority: finding.priority,
          fixEffort: control?.complexity ?? null,
          observed: clip(finding.evidence.observed, 240),
          fix: clip(finding.explanation.fix, 320),
          followUp: tracked[index]
            ? { remediationId: tracked[index].id, status: tracked[index].status }
            : null,
        };
      }),
      ...(withheld.length > 0
        ? { withheld: `${withheld.length} tests are withheld by the free offer: not ranked.` }
        : {}),
      next: "The interface shows a button to open a follow-up for the first untracked points. Do not say a follow-up is open until the person clicks.",
    },
    summary:
      shown.length === 0
        ? "aucun point ouvert"
        : `${open.length} point(s) classé(s) · ${shown[0]?.title ?? ""}${effortOf(shown[0])}`,
    actions: shown
      .filter((_, index) => !tracked[index])
      .slice(0, 3)
      .map((finding) => remediationAction(finding)),
  };
}

function effortOf(finding: Finding | undefined): string {
  const control = finding && controlFor(finding.module as ScanModule, finding.controlId);
  const effort = control ? EFFORT_FR[control.complexity] : undefined;
  return effort ? ` (effort ${effort})` : "";
}

export function remediationAction(finding: Finding): AssistantAction {
  return {
    kind: "remediation",
    analysisId: finding.analysisId,
    findingKey: finding.key,
    module: finding.module,
    title: finding.title,
  };
}

// --------------------------------------------------------------------- proposing

/**
 * `propose_scan`: prepare a scan and hand the decision to the person.
 *
 * The address, the project, the modules and what is left of the quota are checked here, so
 * the button that appears is one that can work. The scan itself starts on the click, through
 * `POST /audits/stream`.
 */
export async function proposeScan(
  services: Services,
  workspaceId: string,
  userId: string,
  args: Record<string, unknown>
): Promise<AssistantToolResult> {
  const projects = await services.store.listProjects(workspaceId);
  const projectId = text(args.projectId);
  const named = projectId ? projects.find((project) => project.id === projectId) : undefined;
  if (projectId && !named) {
    return {
      content: { error: "project_not_found", hint: "Call list_projects to get a real id." },
      summary: "projet introuvable",
    };
  }
  const raw = text(args.url) || (named?.baseUrl ?? "");
  if (!raw) {
    return {
      content: {
        error: "url_required",
        hint: "Ask which address to scan, or pass one of these projects.",
        projects: projects.map((project) => ({
          id: project.id,
          name: project.name,
          baseUrl: project.baseUrl,
        })),
      },
      summary: "adresse manquante",
    };
  }
  let target: URL;
  try {
    target = scannable(raw);
  } catch (error) {
    return {
      content: {
        error: "url_not_scannable",
        message: error instanceof Error ? error.message : "This URL cannot be scanned.",
      },
      summary: "adresse refusée",
    };
  }
  const asked = Array.isArray(args.modules) ? args.modules : [];
  const unknown = asked.filter((item) => !SCAN_MODULES.includes(item as ScanModule));
  if (unknown.length > 0) {
    return {
      content: { error: "unknown_module", unknown, known: SCAN_MODULES },
      summary: "module inconnu",
    };
  }
  const modules = [...new Set(asked as ScanModule[])];

  const snapshot = await services.meter.snapshot(workspaceId, services.clock());
  const free = !snapshot.entitlements.entitled;
  const limitValue = free
    ? FREE_PREVIEW_LIMIT
    : snapshot.entitlements.entitlements.monthly_ai_audits;
  const limit = typeof limitValue === "number" && limitValue >= 0 ? limitValue : null;
  const used = free
    ? await services.store.countFreePreviews(userId)
    : (snapshot.usage.ai_audit ?? 0);
  const remaining = limit === null ? null : Math.max(0, limit - used);
  if (remaining === 0) {
    return {
      content: {
        error: free ? "free_analysis_used" : "quota_exhausted",
        limit,
        hint: free
          ? "Both free analyses are used. A subscription gives the complete analysis (/app/billing)."
          : "The monthly analyses are used. They renew with the billing period (/app/billing).",
      },
      summary: free ? "analyses gratuites épuisées" : "quota mensuel épuisé",
    };
  }
  const owner =
    named ??
    projects.find((project) => {
      try {
        return new URL(project.baseUrl).host === target.host;
      } catch {
        return false;
      }
    });
  return {
    content: {
      launched: false,
      url: target.toString(),
      modules: modules.length > 0 ? modules : "all",
      cost: free
        ? { kind: "free_analysis", remainingBefore: remaining, partial: true }
        : { kind: "monthly_analysis", remainingBefore: remaining },
      next: "A button is now shown to the person. Nothing has run: say it waits for their click, and never describe results.",
    },
    summary: `scan prêt · ${target.host}`,
    actions: [
      {
        kind: "scan",
        url: target.toString(),
        modules: modules.length > 0 ? modules : null,
        projectId: owner?.id ?? null,
        quota: { free, remaining, limit },
      },
    ],
  };
}

/** The analysis behind a report that is open on screen. 404 outside the workspace. */
export async function analysisOfReport(
  services: Services,
  workspaceId: string,
  auditId: string
): Promise<AnalysisRecord> {
  const row = await services.store.getPageAudit(workspaceId, auditId);
  const analysis = row?.analysis_id
    ? await services.store.getAnalysis(workspaceId, String(row.analysis_id))
    : null;
  if (!analysis) {
    throw new HttpError(404, "context_not_found", "This report is not in your workspace.");
  }
  return analysis;
}
