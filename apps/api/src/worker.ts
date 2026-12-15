import type { Env } from "./env.js";
import { sweepExpired } from "./retention-sweep.js";
import { type WorkerEnv, workerApp } from "./worker-app.js";

/**
 * Cloudflare Worker entry. Production persistence is D1.
 */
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
  async scheduled(_event: unknown, env: WorkerEnv): Promise<void> {
    await sweepExpired(workerApp(env).services);
  },
};
