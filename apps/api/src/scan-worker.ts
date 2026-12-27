import { HttpError } from "./http/errors.js";
import type { Services } from "./http/services.js";
import { executeScan } from "./scan-service.js";
import type { ScanJobRecord } from "./store/app-store.js";

/**
 * The durable scan worker.
 *
 * One loop per slot claims an eligible job with a single atomic UPDATE, runs the same
 * `executeScan` the synchronous route uses, then marks the job. It runs in the Node
 * process that owns the SQLite database; a Worker cannot host it because the queue and
 * the reports would be on different stores.
 *
 * The audit id is derived from the job id. A crash after the report is written but before
 * the job is marked is therefore recoverable: the retry finds the existing report and
 * completes the job instead of scanning again.
 */
export interface ScanWorkerOptions {
  concurrency?: number;
  leaseMs?: number;
  maxAttempts?: number;
  pollMs?: number;
  retryBaseMs?: number;
  hostConcurrency?: number;
  onError?: (error: unknown, job: ScanJobRecord | null) => void;
}

export interface ScanWorker {
  stop: () => Promise<void>;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function auditIdFor(job: ScanJobRecord): string {
  return `aud_${job.id.replace(/^job_/, "").slice(0, 20)}`;
}

function isRetryable(error: unknown): boolean {
  if (error instanceof HttpError) {
    if (
      error.code === "url_not_scannable" ||
      error.code === "site_opted_out" ||
      error.code === "project_not_found"
    )
      return false;
    if (error.code === "quota_exhausted" || error.code === "plan_required") return false;
    return error.status >= 500 || error.status === 429;
  }
  // A storage or network failure has no permanent verdict: retry is the safe default.
  return true;
}

export function startScanWorker(services: Services, options: ScanWorkerOptions = {}): ScanWorker {
  // Static scans are mostly network wait, so the useful ceiling is higher than CPU
  // cores. 32 slots is a sane default; an operator chasing 2M/day can raise it (at
  // 15 s per scan, 2M/day needs ~347 concurrent scans).
  const concurrency = Math.max(1, Math.min(options.concurrency ?? 32, 512));
  const leaseMs = options.leaseMs ?? 120_000;
  const maxAttempts = options.maxAttempts ?? 3;
  const pollMs = options.pollMs ?? 1_000;
  const retryBaseMs = options.retryBaseMs ?? 2_000;
  const hostConcurrency = Math.max(1, options.hostConcurrency ?? 4);
  const onError = options.onError ?? (() => undefined);

  let stopping = false;
  const hostActive = new Map<string, number>();

  async function withHostSlot<T>(host: string, work: () => Promise<T>): Promise<T> {
    while (!stopping && (hostActive.get(host) ?? 0) >= hostConcurrency) {
      await sleep(50);
    }
    hostActive.set(host, (hostActive.get(host) ?? 0) + 1);
    try {
      return await work();
    } finally {
      const left = (hostActive.get(host) ?? 1) - 1;
      if (left <= 0) hostActive.delete(host);
      else hostActive.set(host, left);
    }
  }

  /**
   * Keep the lease while the job runs. A scan may read a slow site, or wait minutes for a
   * browser: without this its lease ended half-way, and a second slot started it again.
   */
  async function holding(job: ScanJobRecord, work: () => Promise<void>): Promise<void> {
    const beat = setInterval(() => {
      services.store.renewScanJob({ id: job.id, leaseMs }).catch((error) => onError(error, job));
    }, leaseMs / 3);
    try {
      await work();
    } finally {
      clearInterval(beat);
    }
  }

  async function runJob(job: ScanJobRecord): Promise<void> {
    const auditId = auditIdFor(job);
    // A previous attempt may have written the report before dying. Never scan the same
    // job twice when the evidence already exists.
    const existing = await services.store.getPageAudit(job.workspaceId, auditId);
    if (existing) {
      await services.store.completeScanJob({ id: job.id, auditId });
      return;
    }
    if (job.attempts > maxAttempts) {
      await services.store.failScanJob({
        id: job.id,
        code: "attempts_exhausted",
        message: `This scan failed ${job.attempts} times.`,
      });
      return;
    }
    const [workspace, user] = await Promise.all([
      services.store.getWorkspace(job.workspaceId),
      services.store.findUserById(job.createdBy),
    ]);
    if (!workspace || !user) {
      await services.store.failScanJob({
        id: job.id,
        code: !workspace ? "workspace_not_found" : "creator_not_found",
        message: !workspace
          ? "The workspace was deleted before this scan ran."
          : "The person who queued this scan no longer exists.",
      });
      return;
    }

    await withHostSlot(job.host, async () => {
      try {
        const outcome = await executeScan(services, {
          user: { id: user.id },
          workspace: { id: workspace.id },
          body: {
            url: job.url,
            ...(job.projectId === null ? {} : { projectId: job.projectId }),
          },
          source: "API",
          background: true,
          isFree: false,
          auditId,
          onStored: async (storedId) => {
            // The report is durable: complete now, so a later projection failure cannot
            // turn a successful scan into a duplicate on retry.
            await services.store.completeScanJob({ id: job.id, auditId: storedId });
          },
        });
        // `onStored` already completed the job; this covers an implementation that did
        // not call it and keeps the operation idempotent.
        await services.store.completeScanJob({ id: job.id, auditId: outcome.audit.id });
      } catch (error) {
        const message = error instanceof Error ? error.message : "unknown error";
        const code = error instanceof HttpError ? error.code : "scan_job_failed";
        if (isRetryable(error) && job.attempts < maxAttempts) {
          const backoff = Math.min(60_000, retryBaseMs * 2 ** Math.max(0, job.attempts - 1));
          await services.store.retryScanJob({
            id: job.id,
            availableAt: new Date(services.clock().getTime() + backoff).toISOString(),
            code,
            message,
          });
        } else {
          await services.store.failScanJob({ id: job.id, code, message });
        }
        onError(error, job);
      }
    });
  }

  async function loop(): Promise<void> {
    while (!stopping) {
      let job: ScanJobRecord | null = null;
      try {
        job = await services.store.claimScanJob({ leaseMs });
        if (!job) {
          await sleep(pollMs);
          continue;
        }
        await holding(job, () => runJob(job as ScanJobRecord));
      } catch (error) {
        // A claim/storage failure must not kill the loop: log it and poll again.
        onError(error, job);
        await sleep(pollMs);
      }
    }
  }

  const loops = Array.from({ length: concurrency }, () => loop());

  return {
    stop: async () => {
      stopping = true;
      await Promise.allSettled(loops);
    },
  };
}
