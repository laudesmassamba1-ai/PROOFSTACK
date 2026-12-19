import { sendDueBillingEmails } from "./billing-emails.js";
import { purgeExpiredRateLimits } from "./http/rate-limit.js";
import type { Services } from "./http/services.js";
import { notifyFinalize } from "./routes/billing.js";

const DAY_MS = 24 * 60 * 60_000;
const PAYMENT_SWEEP_MS = 15 * 60_000;
/** A payment still open after a week is not going to settle: stop asking about it. */
const PAYMENT_WINDOW_MS = 7 * DAY_MS;

/**
 * The daily clean-up, shared by both runtimes.
 *
 * The Worker calls it from its cron trigger. The Node server has no cron, so it starts
 * `startRetentionSweep`: without it, expired reports of a workspace nobody opens, dead
 * idempotency keys and finished rate-limit counters stayed in the database for good.
 */
export async function sweepExpired(services: Services): Promise<void> {
  const now = services.clock().toISOString();
  await services.store.purgeAllExpiredReports(now);
  await services.store.purgeExpiredIdempotencyKeys(now);
  await purgeExpiredRateLimits(services.db, now);
  await services.store.purgeOldEmails(now);
  await services.store.purgeOldWebhookDeliveries(now);
  await services.store.purgeScanQuestions(now);
  await sendDueBillingEmails(services);
}

/**
 * Ask the provider again about payments still open.
 *
 * A payer who closes the tab while the webhook is lost has paid and has nothing. This is
 * the pass that gives them their plan. It starts one minute after the checkout, so it
 * never races the page the payer is looking at.
 */
export async function sweepOpenPayments(services: Services): Promise<number> {
  const now = services.clock().getTime();
  const rows = await services.db
    .prepare(
      `SELECT id, workspace_id, plan_key FROM payment_intents
        WHERE state IN ('PENDING', 'PROCESSING') AND credited = 0
          AND provider_reference IS NOT NULL AND created_at BETWEEN ? AND ?
        ORDER BY created_at DESC LIMIT 100`
    )
    .bind(new Date(now - PAYMENT_WINDOW_MS).toISOString(), new Date(now - 60_000).toISOString())
    .all<{ id: string; workspace_id: string; plan_key: string }>();
  let credited = 0;
  for (const row of rows) {
    const { outcome } = await services.checkout.finalize(row.id, { source: "reconciliation" });
    if (outcome !== "credited" && outcome !== "failed") continue;
    if (outcome === "credited") credited += 1;
    await notifyFinalize(services, row.workspace_id, outcome, row.plan_key, row.id);
  }
  return credited;
}

/** Sweep now, then on a timer. Returns the function that stops it. */
export function startRetentionSweep(
  services: Services,
  onError: (error: unknown) => void
): () => void {
  const daily = () => {
    sweepExpired(services).catch(onError);
  };
  const payments = () => {
    sweepOpenPayments(services).catch(onError);
  };
  daily();
  payments();
  const timers = [setInterval(daily, DAY_MS), setInterval(payments, PAYMENT_SWEEP_MS)];
  // A pending sweep must never keep a stopping server alive.
  for (const timer of timers) timer.unref();
  return () => {
    for (const timer of timers) clearInterval(timer);
  };
}
