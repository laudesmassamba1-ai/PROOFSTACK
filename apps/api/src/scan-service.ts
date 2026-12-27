import {
  assertScannableUrl,
  auditSite,
  type LoginQuestion,
  type ScanModule,
  type ScanOptions,
  scanPage,
  withRendererSession,
} from "@proofcore/core";
import { buildPreview, maskScanPayload } from "./free-preview.js";
import { refuseBlockedHost } from "./http/blocked-hosts.js";
import { quotaErrorFromDecision, quotaErrorFromMeter } from "./http/entitlement-http.js";
import { HttpError } from "./http/errors.js";
import type { Services } from "./http/services.js";
import { recordScanAnalysis } from "./routes/analyses.js";
import { recordScanExecution } from "./scan-execution.js";
import type { UserRecord, WorkspaceRecord } from "./store/app-store.js";
import { visitPlanner } from "./visit-planner.js";

/** The query a scan request carries, once validation has accepted it. */
export interface ScanBody {
  url: string;
  headers?: Record<string, string>;
  login?: LoginInput;
  ownershipToken?: string;
  projectId?: string;
  crawl?: CrawlInput;
  /** Run only these modules. Absent means all of them. */
  modules?: ScanModule[];
}

export interface LoginInput {
  url: string;
  email: string;
  password: string;
  endpoint?: string;
  verifyUrl?: string;
  emailField?: string;
  passwordField?: string;
  extraFields?: Record<string, string>;
}

export interface CrawlInput {
  maxPages?: number;
  maxDepth?: number;
  pathPrefix?: string;
  allowExternal?: boolean;
}

/**
 * The public-address rule, with the test-only exemption.
 *
 * An end-to-end scan must reach a page, and reaching the internet would make the suite
 * fail for reasons this repository does not control. The exemption is read once, and only
 * when the process is a test process, so a deployment cannot be talked into scanning its
 * own network.
 */
export const ALLOW_PRIVATE_SCANS =
  process.env.NODE_ENV === "test" && process.env.ALLOW_PRIVATE_SCANS === "true";

export const scannable = (raw: string) => {
  const target = assertScannableUrl(raw, { allowPrivate: ALLOW_PRIVATE_SCANS });
  refuseBlockedHost(target.toString());
  return target;
};

/**
 * One engine for both routes.
 *
 * A crawl or a login goes through `auditSite`: real session, real pages, site-level controls,
 * computed scores. A plain scan stays one request, because that is all it costs. Extracted so
 * the streaming route cannot drift from the plain one — the two used to duplicate this block.
 */
export async function runScan(
  body: ScanBody,
  target: URL,
  onProgress:
    | ((event: {
        step: string;
        message: string;
        done?: number;
        total?: number;
        ok?: boolean;
      }) => void)
    | undefined,
  shared: Services["renderer"],
  /** How the browser visit reports and plans. The visit itself always takes place. */
  visit: NonNullable<ScanOptions["visit"]> = {},
  /** Asks the person for an account once the public pages are read. */
  askLogin?: AskLogin,
  /** Where the addresses are opened from. Absent means this process's own `fetch`. */
  network?: typeof fetch,
  /** How it queues on the scan engine. Without one there is no line, and it changes nothing. */
  _queued?: { background?: boolean }
): Promise<{
  result: Awaited<ReturnType<typeof scanPage>>;
  site: Awaited<ReturnType<typeof auditSite>> | null;
}> {
  return withRendererSession(shared, (renderer) =>
    scanWith(body, target, onProgress, renderer, visit, askLogin, network)
  );
}

export type RunScan = typeof runScan;

export type AskLogin = (question: LoginQuestion) => Promise<NonNullable<ScanBody["login"]> | null>;

/** The account, in the engine's words. */
function engineLogin(
  login: NonNullable<ScanBody["login"]>
): NonNullable<Parameters<typeof auditSite>[0]["login"]> {
  return {
    loginPageUrl: login.url,
    ...(login.endpoint === undefined ? {} : { loginUrl: login.endpoint }),
    ...(login.verifyUrl === undefined ? {} : { verifyUrl: login.verifyUrl }),
    email: login.email,
    password: login.password,
    ...(login.emailField === undefined ? {} : { emailField: login.emailField }),
    ...(login.passwordField === undefined ? {} : { passwordField: login.passwordField }),
    ...(login.extraFields === undefined ? {} : { extraFields: login.extraFields }),
  };
}

async function scanWith(
  body: ScanBody,
  target: URL,
  onProgress: Parameters<typeof runScan>[2],
  renderer: Services["renderer"],
  visit: NonNullable<ScanOptions["visit"]>,
  askLogin: AskLogin | undefined,
  network: typeof fetch | undefined
): ReturnType<typeof runScan> {
  refuseBlockedHost(target.toString());
  if (body.crawl === undefined && body.login === undefined) {
    const result = await scanPage(target.toString(), {
      headers: body.headers,
      ...(network === undefined ? {} : { fetchImpl: network }),
      ...(body.modules === undefined ? {} : { modules: body.modules }),
      allowPrivate: ALLOW_PRIVATE_SCANS,
      maxBytes: 1_500_000,
      timeoutMs: 15_000,
      ...(renderer === undefined ? {} : { renderer }),
      visit,
      // A remote site is only ever "verified" by publishing the token: the API has no way to
      // know who is asking, and an unproven report must not name locations.
      ownershipHint: "remote",
      ...(body.ownershipToken ? { ownershipToken: body.ownershipToken } : {}),
    });
    return { result, site: null };
  }
  const site = await auditSite({
    url: target.toString(),
    ...(network === undefined ? {} : { fetchImpl: network }),
    allowPrivate: ALLOW_PRIVATE_SCANS,
    ...(body.modules === undefined ? {} : { modules: body.modules }),
    timeoutMs: 15_000,
    ...(renderer === undefined ? {} : { renderer }),
    visit,
    // A pasted session cookie must follow the crawl too, not just the first page.
    ...(body.headers === undefined ? {} : { headers: body.headers }),
    ...(body.ownershipToken === undefined ? {} : { ownershipToken: body.ownershipToken }),
    ...(body.login ? { login: engineLogin(body.login) } : {}),
    // Every public page as a visitor, then the account, then every page it opens.
    publicFirst: body.crawl !== undefined,
    ...(askLogin === undefined
      ? {}
      : {
          askLogin: async (question) => {
            const answer = await askLogin(question);
            return answer === null ? null : engineLogin(answer);
          },
        }),
    crawl: {
      // Without an explicit crawl request the engine still reads the site's own declarations
      // (robots, sitemap) but does not roam: one page, no depth.
      maxPages: body.crawl?.maxPages ?? (body.crawl ? 2000 : 1),
      // every page the crawl reaches gets measured with the control set. No crawl
      // request means one page; a crawl request has no depth cap.
      maxDepth: body.crawl?.maxDepth ?? (body.crawl ? Number.POSITIVE_INFINITY : 0),
      ...(body.crawl?.pathPrefix === undefined ? {} : { pathPrefix: body.crawl.pathPrefix }),
      ...(body.crawl?.allowExternal === undefined
        ? {}
        : { allowExternal: body.crawl.allowExternal }),
    },
    ...(onProgress === undefined ? {} : { onProgress }),
  });
  return { result: site.scan, site };
}

/**
 * The login outcome the browser reads: one stable shape whether the scan was a page or a
 * whole site. The engine's richer sign-in report stays in the engine.
 */
export function loginOutcome(
  report: { ok: boolean; status: number | null; reason: string | null } | null
): { attempted: true; ok: boolean; status: number | null; reason?: string } | null {
  if (report === null) return null;
  return {
    attempted: true,
    ok: report.ok,
    status: report.status,
    ...(report.ok ? {} : { reason: report.reason ?? "the session could not be established" }),
  };
}

export type PageFinding = {
  module: string;
  id: string;
  status: string;
  observed: string;
  why: string;
};

export function scanFindings(payload: unknown): PageFinding[] {
  const raw = (payload as { findings?: unknown })?.findings;
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (item): item is PageFinding =>
      typeof item === "object" &&
      item !== null &&
      typeof (item as PageFinding).module === "string" &&
      typeof (item as PageFinding).id === "string"
  );
}

export function findingKey(item: Pick<PageFinding, "module" | "id">): string {
  return `${item.module}:${item.id}`;
}

/**
 * What changed between two scans of the same project.
 *
 * The comparison is by `module:id`, the identity the scanner itself uses, and it only
 * speaks of open points, FAIL or WARN. A control that passed twice is not "still present",
 * and one that went from FAIL to PASS is exactly what "resolved" means.
 *
 * A module the later scan did not run says nothing: its open points are neither resolved
 * nor persisting. The same holds for a control that was skipped this time.
 */
export function compareScans(
  beforeId: string,
  beforePayload: unknown,
  afterId: string,
  afterPayload: unknown
) {
  const before = new Map(scanFindings(beforePayload).map((item) => [findingKey(item), item]));
  const after = new Map(scanFindings(afterPayload).map((item) => [findingKey(item), item]));
  const brief = (item: PageFinding) => ({
    key: findingKey(item),
    module: item.module,
    id: item.id,
    status: item.status,
    observed: item.observed,
  });
  const open = (item: PageFinding | undefined) =>
    item?.status === "FAIL" || item?.status === "WARN";
  const covered = new Set([...after.values()].map((item) => item.module));
  const resolved = [...before.entries()]
    .filter(
      ([key, item]) =>
        open(item) &&
        covered.has(item.module) &&
        (!after.has(key) || after.get(key)?.status === "PASS")
    )
    .map(([, item]) => brief(item));
  const persisting = [...after.entries()]
    .filter(([key, item]) => open(item) && open(before.get(key)))
    .map(([, item]) => brief(item));
  const appeared = [...after.entries()]
    .filter(([key, item]) => open(item) && !open(before.get(key)))
    .map(([, item]) => brief(item));
  return {
    before: beforeId,
    after: afterId,
    resolved,
    persisting,
    appeared,
    counts: {
      resolved: resolved.length,
      persisting: persisting.length,
      appeared: appeared.length,
    },
  };
}

export interface ExecuteScanInput {
  user: Pick<UserRecord, "id">;
  workspace: Pick<WorkspaceRecord, "id">;
  body: ScanBody;
  source: "WEB" | "API";
  isFree: boolean;
  /** Nobody is watching it: it queues behind the scans people are waiting for. */
  background?: boolean;
  /** A caller that already owns an id (the queue does) reuses it across retries. */
  auditId?: string;
  /**
   * Called the moment the report is durable. A caller that reserved a free analysis keeps
   * the reservation from here on; anything that fails before this point gives it back.
   */
  onStored?: (auditId: string) => void | Promise<void>;
}

export interface ExecuteScanOutcome {
  audit: { id: string; projectId: string | null } & Record<string, unknown>;
  preview: ReturnType<typeof buildPreview>["preview"] | null;
  comparison: ReturnType<typeof compareScans> | null;
}

/**
 * Run one scan and persist every projection of it.
 *
 * This is the synchronous route and the queue worker's shared core. It deliberately stops
 * at the HTTP boundary: it returns the body the route sends, and throws `HttpError` for
 * refusals, so the sync route and the worker report the same codes.
 */
export async function executeScan(
  services: Services,
  input: ExecuteScanInput
): Promise<ExecuteScanOutcome> {
  const { user, workspace, body, isFree } = input;

  if (body.projectId && !(await services.store.getProject(workspace.id, body.projectId))) {
    throw new HttpError(404, "project_not_found", "No project with this id in this workspace.");
  }
  const previous = body.projectId
    ? (await services.store.latestPageAudits(workspace.id, body.projectId, 1))[0]
    : undefined;

  const auditId = input.auditId ?? `aud_${crypto.randomUUID().replaceAll("-", "").slice(0, 20)}`;
  const gate = isFree
    ? { allowed: true as const }
    : await services.meter.authorize({
        workspaceId: workspace.id,
        check: { key: "monthly_ai_audits", requested: 1 },
        subjectId: auditId,
        quantity: 0,
      });
  if (!gate.allowed && "decision" in gate) {
    throw quotaErrorFromDecision(gate.decision, "AI-audit");
  }

  let target: URL;
  try {
    target = scannable(body.url.trim());
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError(
      400,
      "url_not_scannable",
      error instanceof Error ? error.message : "This URL cannot be scanned."
    );
  }

  const scanStartedAt = services.clock().toISOString();
  let result: Awaited<ReturnType<typeof scanPage>>;
  let site: Awaited<ReturnType<typeof auditSite>> | null = null;
  try {
    const plan = await visitPlanner(services, { workspaceId: workspace.id, userId: user.id });
    const run = await (services.scanEngine ?? runScan)(
      body,
      target,
      undefined,
      services.renderer,
      plan === undefined ? {} : { plan },
      undefined,
      undefined,
      { background: input.background === true }
    );
    result = run.result;
    site = run.site;
  } catch (error) {
    throw new HttpError(
      502,
      "scan_failed",
      `Could not reach ${target.hostname}: ${
        error instanceof Error ? error.message : "unknown error"
      }`
    );
  }

  const report = isFree ? buildPreview(result) : result;
  const preview = isFree ? (report as ReturnType<typeof buildPreview>).preview : null;
  // Ce que cette analyse a le droit de montrer : une analyse gratuite n'enregistre que sa
  // part visible, et ses compteurs, son exécution et sa comparaison partent d'elle.
  const visible = isFree ? (report as typeof result) : result;

  const metered = isFree
    ? {
        reason: "recorded" as const,
        counted: false,
        usage: 0,
        limit: 0,
        remaining: 0,
        decision: { allowed: true },
      }
    : await services.meter.meter({
        workspaceId: workspace.id,
        kind: "ai_audit",
        subjectId: auditId,
        quantity: 1,
        at: services.clock(),
      });
  if (metered.reason === "quota_exhausted") {
    throw quotaErrorFromMeter(metered, "AI-audit");
  }

  const failed = visible.findings.filter((item) => item.status === "FAIL").length;
  const warnings = visible.findings.filter((item) => item.status === "WARN").length;
  const worstVerdict = failed > 0 ? "fail" : warnings > 0 ? "warnings" : "pass";
  const id = auditId;
  await services.store.createPageAudit({
    id,
    workspaceId: workspace.id,
    createdBy: user.id,
    url: result.url,
    finalUrl: result.finalUrl,
    status: result.status,
    // The time the person waited, visit included; the page alone is in the payload.
    durationMs: result.totalDurationMs,
    worstVerdict,
    failed,
    warnings,
    payload: JSON.stringify({
      ...report,
      ...(site === null
        ? {}
        : {
            site: site.site,
            scores: site.scores,
            score: site.score,
            login: loginOutcome(site.login),
            ...(site.session === undefined ? {} : { session: site.session }),
          }),
    }),
    ownership: result.ownership,
    redacted: result.redacted,
    projectId: body.projectId ?? null,
    freePreview: isFree,
  });
  await input.onStored?.(id);

  const execution = await recordScanExecution(services, {
    auditId: id,
    workspaceId: workspace.id,
    projectId: body.projectId ?? null,
    url: result.url,
    startedAt: scanStartedAt,
    endedAt: services.clock().toISOString(),
    result: { ...visible, durationMs: result.totalDurationMs },
    freePreview: isFree,
  });

  const runMeter = await services.meter.meter({
    workspaceId: workspace.id,
    kind: "test_run",
    subjectId: execution.runId,
    quantity: 1,
    at: services.clock(),
  });
  if (runMeter.reason === "quota_exhausted") {
    await services.meter.meter({
      workspaceId: workspace.id,
      kind: "test_run",
      subjectId: execution.runId,
      quantity: 1,
      countable: false,
      at: services.clock(),
    });
  }

  await recordScanAnalysis(services, {
    auditId: id,
    workspaceId: workspace.id,
    projectId: body.projectId ?? null,
    createdBy: user.id,
    url: result.url,
    source: input.source,
    startedAt: scanStartedAt,
    endedAt: services.clock().toISOString(),
    modules: visible.findings.map((item) => String(item.module)),
    ...(site === null
      ? {}
      : {
          pages: {
            discovered: site.site.pages.length + site.site.skipped.length,
            scanned: site.site.pages.filter((page) => page.measured).length,
          },
        }),
    environment: "production",
    result: {
      failed,
      warnings,
      passed: visible.findings.filter((item) => item.status === "PASS").length,
      httpStatus: result.status,
    },
    runId: execution.runId,
    freePreview: isFree,
  });

  let comparison: ReturnType<typeof compareScans> | null = null;
  if (body.projectId && previous) {
    comparison = compareScans(
      String(previous.id),
      Number(previous.free_preview ?? 0)
        ? maskScanPayload(JSON.parse(String(previous.payload)))
        : JSON.parse(String(previous.payload)),
      id,
      visible
    );
    const tracked = new Map(
      (await services.store.listAuditFindingStates(workspace.id, body.projectId)).map((row) => [
        String(row.finding_key),
        { state: String(row.state), note: row.note ? String(row.note) : null },
      ])
    );
    for (const item of comparison.resolved) {
      const current = tracked.get(item.key);
      if (current?.state === "todo" || current?.state === "in_progress") {
        await services.store.setAuditFindingState({
          workspaceId: workspace.id,
          projectId: body.projectId,
          findingKey: item.key,
          state: "verify",
          note: current.note,
        });
      }
    }
  }

  return {
    audit: {
      id,
      projectId: body.projectId ?? null,
      ...report,
      ...(site === null
        ? {}
        : {
            site: site.site,
            scores: site.scores,
            score: site.score,
            login: loginOutcome(site.login),
            ...(site.session === undefined ? {} : { session: site.session }),
          }),
    } as ExecuteScanOutcome["audit"],
    preview,
    comparison,
  };
}
