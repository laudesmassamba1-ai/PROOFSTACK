import type { Env } from "./env.js";
import { drainOutboxes } from "./outbox-worker.js";
import { sweepExpired, sweepOpenPayments } from "./retention-sweep.js";
import { type WorkerEnv, workerApp } from "./worker-app.js";

/**
 * Cloudflare Worker entry. Production persistence is D1.
 */
export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    return workerApp(env).app.fetch(request, env as Env);
  },

  /**
   * Every quarter of an hour: follow open payments. Once a day: the retention sweep.
   *
   * One trigger for both, because the account's plan allows few of them.
   *
   * A report nobody deletes is a promise nobody keeps: `report_retention_days` is
   * written into every row at upload time, and this is the job that honours it.
   * Lazy purges on read keep a workspace honest between sweeps; this one keeps the
   * whole database honest even for workspaces nobody has opened in months.
   */
  async scheduled(event: { scheduledTime?: number }, env: WorkerEnv): Promise<void> {
    const { services } = workerApp(env);
    await drainOutboxes(services);
    await sweepOpenPayments(services);
    const at = new Date(event?.scheduledTime ?? Date.now());
    // The first quarter after three in the morning (UTC) also cleans up.
    if (at.getUTCHours() === 3 && at.getUTCMinutes() < 15) await sweepExpired(services);
  },
};
