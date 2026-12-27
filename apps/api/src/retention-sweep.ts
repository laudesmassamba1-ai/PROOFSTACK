import { sendDueBillingEmails } from "./billing-emails.js";
import { purgeExpiredRateLimits } from "./http/rate-limit.js";
import type { Services } from "./http/services.js";
import { notifyFinalize } from "./routes/billing.js";

const DAY_MS = 24 * 60 * 60_000;
const PAYMENT_SWEEP_MS = 15 * 60_000;
/** A payment still open after a week is not going to settle: stop asking about it. */
const PAYMENT_WINDOW_MS = 7 * DAY_MS;
const RECENT_MS = 2 * 60 * 60_000;
const RECENT_PER_PASS = 100;
const OLDER_PER_PASS = 50;
/** Unmatched webhooks arrive in bursts: they share one pass over the open payments. */
const REQUESTED_SWEEP_GAP_MS = 20_000;

/**
 * The daily clean-up, shared by both runtimes.
 *
 * The Worker calls it from its cron trigger. The Node server has no cron, so it starts
 * `startRetentionSweep`: without it, expired reports of a workspace nobody opens, dead
 * idempotency keys and finished rate-limit counters stayed in the database for good.
 */
export async function sweepExpired(services: Services): Promise<void> {
  const now = services.clock().toISOString();
  const steps: (() => Promise<unknown>)[] = [
    () => services.store.purgeSignInLeftovers(now),
    () => services.store.purgeAllExpiredReports(now),
    () => services.store.purgeExpiredIdempotencyKeys(now),
    () => purgeExpiredRateLimits(services.db, now),
    () => services.store.purgeOldEmails(now),
    () => services.store.purgeOldWebhookDeliveries(now),
    () => services.store.purgeScanQuestions(now),
    () => sendDueBillingEmails(services),
  ];
  // One failing step must not cancel the next ones: a locked table would otherwise keep
  // receipts and reminders from leaving for a whole day.
  const errors: unknown[] = [];
  for (const step of steps) {
    try {
      await step();
    } catch (error) {
      errors.push(error);
    }
  }
  if (errors.length > 0) throw errors.length === 1 ? errors[0] : new AggregateError(errors);
}

/**
 * Ask the provider again about payments still open.
 *
 * A payer who closes the tab while the webhook is lost has paid and has nothing. This is
 * the pass that gives them their plan. It starts `settleMs` after the checkout, so it
 * never races the page the payer is looking at.
 */
export async function sweepOpenPayments(services: Services, settleMs = 60_000): Promise<number> {
  const now = services.clock().getTime();
  const iso = (time: number) => new Date(time).toISOString();
  type Open = { id: string; workspace_id: string; plan_key: string; created_at: string };
  const open = (from: string, to: string, limit: number) =>
    services.db
      .prepare(
        `SELECT id, workspace_id, plan_key, created_at FROM payment_intents
          WHERE state IN ('PENDING', 'PROCESSING') AND credited = 0
            AND provider_reference IS NOT NULL AND created_at > ? AND created_at <= ?
          ORDER BY created_at DESC LIMIT ?`
      )
      .bind(from, to, limit)
      .all<Open>();

  const recent = await open(iso(now - RECENT_MS), iso(now - settleMs), RECENT_PER_PASS);
  // Older ones take turns. Reading only the newest would never reach a payment that a
  // hundred abandoned checkouts came after.
  const oldest = iso(now - PAYMENT_WINDOW_MS);
  const newestOld = iso(now - RECENT_MS);
  const resume = olderCursor.get(services);
  const from = resume && resume > oldest && resume < newestOld ? resume : newestOld;
  const older = await open(oldest, from, OLDER_PER_PASS);
  const last = older.length === OLDER_PER_PASS ? older.at(-1) : undefined;
  if (last) olderCursor.set(services, last.created_at);
  else olderCursor.delete(services);

  let credited = 0;
  for (const row of [...recent, ...older]) {
    try {
      const { outcome } = await services.checkout.finalize(row.id, { source: "reconciliation" });
      if (outcome !== "credited" && outcome !== "failed") continue;
      if (outcome === "credited") credited += 1;
      await notifyFinalize(services, row.workspace_id, outcome, row.plan_key, row.id);
    } catch (error) {
      // One payment that cannot be read must not keep the others from being credited.
      console.error(
        `[billing] payment ${row.id} could not be checked:`,
        error instanceof Error ? error.message : error
      );
    }
  }
  return credited;
}

const olderCursor = new WeakMap<Services, string>();
const requested = new WeakMap<Services, { last: number; next: Promise<unknown> | null }>();

/**
 * A sweep asked for by a webhook that names a transaction we do not know.
 *
 * The first one runs at once. Those that follow within the gap share the next pass: a
 * hundred payers finishing together must not each re-read every open payment, or the
 * provider's 300 calls a minute are gone.
 */
export function requestPaymentSweep(services: Services): Promise<unknown> {
  const state = requested.get(services) ?? { last: 0, next: null };
  requested.set(services, state);
  if (state.next) return state.next;
  const wait = Math.max(0, state.last + REQUESTED_SWEEP_GAP_MS - Date.now());
  const pass = async () => {
    if (wait > 0) {
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, wait);
        // `unref` exists on Node only; a waiting pass must not hold a stopping server.
        (timer as unknown as { unref?: () => void }).unref?.();
      });
    }
    state.last = Date.now();
    state.next = null;
    // The provider just said that somebody paid, maybe within the usual minute. Nobody pays in
    // less than five seconds, so a checkout that has only just opened is still left alone.
    await sweepOpenPayments(services, 5_000);
  };
  state.next = pass();
  return state.next;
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
