import { normalizeEmail, type Subscription } from "@proofcore/billing";
import type { SubscriptionState } from "@proofcore/contracts";
import type { Services } from "./http/services.js";
import { paddlePriceById } from "./paddle-catalog.js";
import type { PaddleSubscriptionRecord } from "./store/paddle-store.js";

/**
 * Turn a Paddle subscription into the workspace subscription the product enforces.
 *
 * Paddle remains the source of truth for the billing lifecycle; the canonical row is
 * what `resolveEntitlements` reads, so paying by card or PayPal grants a plan exactly
 * like a Mobile Money payment does. The row keeps Paddle's subscription id, which makes
 * the sync idempotent and lets a replayed or out-of-order delivery converge on the
 * mirror's newest state (the mirror write applies its own timestamp guard first).
 *
 * A subscription is only linked to a workspace named in the signed checkout
 * `custom_data` whose membership the paying user actually holds; anything else stays
 * mirror-only rather than granting a stranger's workspace. Legacy sandbox prices
 * outside the public catalogue are ignored for the same reason: they are not a plan in
 * the price table.
 */
export function paddleCanonicalState(
  status: string,
  cancelAtPeriodEnd: boolean
): SubscriptionState {
  switch (status) {
    case "trialing":
      return "TRIALING";
    case "active":
      return cancelAtPeriodEnd ? "CANCEL_AT_PERIOD_END" : "ACTIVE";
    case "past_due":
      return "PAST_DUE";
    case "paused":
      return "SUSPENDED";
    case "canceled":
      return "CANCELLED";
    default:
      return "INCOMPLETE";
  }
}

function addBillingPeriod(startIso: string, period: "monthly" | "yearly"): string {
  const end = new Date(startIso);
  if (period === "yearly") end.setUTCFullYear(end.getUTCFullYear() + 1);
  else end.setUTCMonth(end.getUTCMonth() + 1);
  return end.toISOString();
}

async function resolveWorkspaceId(
  services: Services,
  customData: Record<string, unknown> | null | undefined,
  userId: string
): Promise<string | null> {
  const raw = customData?.workspaceId;
  if (typeof raw !== "string" || raw.trim().length === 0) return null;
  const workspaceId = raw.trim();
  const role = await services.store.workspaceRole(workspaceId, userId);
  return role ? workspaceId : null;
}

async function ensureCustomerId(
  services: Services,
  mirror: PaddleSubscriptionRecord,
  userId: string,
  existing: Subscription | null
): Promise<string | null> {
  if (existing?.customerId) return existing.customerId;
  if (await services.billing.getCustomer(mirror.customerId)) return mirror.customerId;
  const user = await services.store.findUserById(userId);
  if (!user) return null;
  const paddleCustomer = await services.paddleStore.getCustomer(mirror.customerId);
  const email = paddleCustomer?.email || user.email;
  if (!email) return null;
  const emailNormalized = normalizeEmail(email);
  const byEmail = await services.billing.findCustomerByNormalizedEmail(emailNormalized);
  if (byEmail) return byEmail.id;
  await services.billing.saveCustomer({
    id: mirror.customerId,
    email,
    emailNormalized,
    name: user.name || paddleCustomer?.name || email,
    country: null,
    createdAt: services.clock().toISOString(),
  });
  return mirror.customerId;
}

export async function syncPaddleWorkspaceSubscription(
  services: Services,
  subscriptionId: string,
  customData?: Record<string, unknown> | null
): Promise<boolean> {
  const mirror = await services.paddleStore.getSubscription(subscriptionId);
  if (!mirror) return false;
  const price = mirror.priceId ? paddlePriceById(mirror.priceId) : null;
  if (!price) return false;

  const userId = mirror.userId;
  if (!userId) return false;
  const existing = await services.billing.getSubscription(mirror.id);
  const workspaceId =
    existing?.workspaceId ?? (await resolveWorkspaceId(services, customData, userId));
  if (!workspaceId) return false;

  const customerId = await ensureCustomerId(services, mirror, userId, existing);
  if (!customerId) return false;

  const state = paddleCanonicalState(mirror.status, mirror.cancelAtPeriodEnd);
  const nowIso = services.clock().toISOString();
  const start = mirror.currentPeriodStart ?? mirror.startedAt ?? mirror.paddleCreatedAt ?? nowIso;
  // While trialing, the trial end (Paddle's next billing date) is when access ends, even
  // if Paddle reports the full billing period in `current_billing_period`.
  let end =
    (state === "TRIALING" ? (mirror.nextBilledAt ?? mirror.trialEndsAt) : null) ??
    mirror.currentPeriodEnd ??
    mirror.trialEndsAt ??
    mirror.nextBilledAt ??
    addBillingPeriod(start, price.period);
  // Paddle keeps retrying a failed renewal: the next retry is the grace boundary.
  if (state === "PAST_DUE" && mirror.nextBilledAt && mirror.nextBilledAt > end) {
    end = mirror.nextBilledAt;
  }
  // A trialing row with no trial end would never expire: its period end is that trial end.
  const trialEndsAt = mirror.trialEndsAt ?? (state === "TRIALING" ? end : null);

  await services.billing.saveSubscription({
    id: mirror.id,
    workspaceId,
    customerId,
    planKey: price.planKey,
    currency:
      mirror.currencyCode && /^[A-Z]{3}$/.test(mirror.currencyCode)
        ? mirror.currencyCode
        : price.currency,
    period: price.period,
    state,
    currentPeriodStart: start,
    currentPeriodEnd: end,
    cancelAtPeriodEnd: mirror.cancelAtPeriodEnd || state === "CANCEL_AT_PERIOD_END",
    trialEndsAt,
    provider: "paddle",
    pendingPlanKey: null,
    fundedByIntentIds: existing?.fundedByIntentIds ?? [],
    createdAt: existing?.createdAt ?? mirror.paddleCreatedAt ?? nowIso,
    updatedAt: nowIso,
  });
  return true;
}
