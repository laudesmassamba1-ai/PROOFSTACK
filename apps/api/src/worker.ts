import type { Env } from "./env.js";
import { sweepExpired, sweepOpenPayments } from "./retention-sweep.js";
import { type WorkerEnv, workerApp } from "./worker-app.js";

/**
 * Cloudflare Worker entry. Production persistence is D1.
 */
const PAYMENT_CRON = "*/15 * * * *";

export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    return workerApp(env).app.fetch(request, env as Env);
  },

  /**
   * Retention sweep, daily.
   *
   * A report nobody deletes is a promise nobody keeps: `report_retention_days` is
   * written into every row at upload time, and this is the job that honours it.
   * Lazy purges on read keep a workspace honest between sweeps; this one keeps the
   * whole database honest even for workspaces nobody has opened in months.
   */
  async scheduled(event: { cron?: string }, env: WorkerEnv): Promise<void> {
    const { services } = workerApp(env);
    await sweepOpenPayments(services);
    // The quarter-hour trigger only follows payments; the daily one also cleans up.
    if (event?.cron !== PAYMENT_CRON) await sweepExpired(services);
  },
};
