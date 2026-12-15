import { purgeExpiredRateLimits } from "./http/rate-limit.js";
import type { Services } from "./http/services.js";

const DAY_MS = 24 * 60 * 60_000;

/**
 * The daily clean-up, shared by both runtimes.
 *
 * The Worker calls it from its cron trigger. The Node server has no cron, so it starts
 * `startRetentionSweep`: without it, expired reports of a workspace nobody opens, dead
 * idempotency keys and finished rate-limit counters stayed in the database for good.
 */
export async function sweepExpired(
  services: Pick<Services, "store" | "db" | "clock">
): Promise<void> {
  const now = services.clock().toISOString();
  await services.store.purgeAllExpiredReports(now);
  await services.store.purgeExpiredIdempotencyKeys(now);
  await purgeExpiredRateLimits(services.db, now);
}

/** Sweep now, then every day. Returns the function that stops it. */
export function startRetentionSweep(
  services: Pick<Services, "store" | "db" | "clock">,
  onError: (error: unknown) => void
): () => void {
  const run = () => {
    sweepExpired(services).catch(onError);
  };
  run();
  const timer = setInterval(run, DAY_MS);
  // A pending sweep must never keep a stopping server alive.
  timer.unref();
  return () => clearInterval(timer);
}
