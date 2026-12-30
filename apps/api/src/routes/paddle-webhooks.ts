import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { HttpError } from "../http/errors.js";
import type { AppEnv, Services } from "../http/services.js";
import { PaddleEventParseError, PaddleSignatureError, type PaddleWebhookEvent } from "../paddle.js";
import { syncPaddleWorkspaceSubscription } from "../paddle-fulfillment.js";
import { clientIpFromHeaders, fetchPaddleIps, isPaddleSource } from "../paddle-ips.js";
import type {
  PaddleCustomerInput,
  PaddleSubscriptionInput,
  PaddleTransactionInput,
} from "../store/paddle-store.js";

/**
 * Paddle webhook ingestion.
 *
 * Paddle's contract, in three lines: deliver within 5 s, retry every non-2xx with the
 * same `event_id`, and never promise an order between events. The route therefore:
 *   1. verifies the signature over the raw body before touching any row;
 *   2. records the delivery in a ledger keyed by `event_id` — a processed id answers
 *      200 duplicate, a half-done one is safe to run again;
 *   3. parses the event into a mirror write and applies it with a timestamp guard, so a
 *      late event cannot overwrite a newer state.
 * A processing failure leaves the ledger row as `received` and answers 500, which is
 * exactly what asks Paddle to deliver it again.
 */

const MAX_EVENT_BYTES = 256_000;

type PaddleAction =
  | { kind: "customer"; input: PaddleCustomerInput }
  | { kind: "subscription"; input: PaddleSubscriptionInput }
  | { kind: "transaction"; input: PaddleTransactionInput }
  | { kind: "ignored" };

class PaddleEventPayloadError extends Error {}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : null;
}

function text(record: Record<string, unknown> | null, key: string): string | null {
  const value = record?.[key];
  return typeof value === "string" && value.length > 0 ? value : null;
}

function requiredText(record: Record<string, unknown>, key: string, eventType: string): string {
  const value = text(record, key);
  if (!value) throw new PaddleEventPayloadError(`${eventType}: missing ${key}`);
  return value;
}

/** Normalise a Paddle timestamp to UTC ISO so string comparison is chronological. */
function isoOrNull(value: unknown): string | null {
  if (typeof value !== "string" || value.length === 0) return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

function parseCustomer(
  data: Record<string, unknown>,
  eventType: string,
  occurredAt: string
): PaddleCustomerInput {
  return {
    id: requiredText(data, "id", eventType),
    email: text(data, "email") ?? "",
    name: text(data, "name"),
    status: text(data, "status"),
    customData: asRecord(data.custom_data),
    paddleUpdatedAt: isoOrNull(data.updated_at),
    occurredAt,
  };
}

function parseSubscription(
  data: Record<string, unknown>,
  eventType: string,
  occurredAt: string
): PaddleSubscriptionInput {
  const items = Array.isArray(data.items) ? data.items : [];
  const firstItem = asRecord(items[0]);
  const price = asRecord(firstItem?.price);
  const product = asRecord(firstItem?.product);
  const period = asRecord(data.current_billing_period);
  const scheduled = asRecord(data.scheduled_change);
  const trial = asRecord(firstItem?.trial_dates);
  const quantity =
    typeof firstItem?.quantity === "number" && firstItem.quantity > 0
      ? Math.round(firstItem.quantity)
      : 1;
  const scheduledAction = text(scheduled, "action");
  return {
    id: requiredText(data, "id", eventType),
    customerId: requiredText(data, "customer_id", eventType),
    status: requiredText(data, "status", eventType),
    priceId: text(price, "id"),
    productId: text(price, "product_id") ?? text(product, "id"),
    currencyCode: text(data, "currency_code"),
    quantity,
    startedAt: isoOrNull(data.started_at),
    currentPeriodStart: isoOrNull(period?.starts_at),
    currentPeriodEnd: isoOrNull(period?.ends_at),
    nextBilledAt: isoOrNull(data.next_billed_at),
    trialEndsAt: isoOrNull(trial?.ends_at),
    scheduledChangeAction: scheduledAction,
    scheduledChangeAt: isoOrNull(scheduled?.effective_at),
    // Paddle keeps status `active` while a cancellation is scheduled; access continues
    // until the subscription actually reports `canceled` (or `paused`).
    cancelAtPeriodEnd: scheduledAction === "cancel",
    pausedAt: isoOrNull(data.paused_at),
    canceledAt: isoOrNull(data.canceled_at),
    paddleCreatedAt: isoOrNull(data.created_at),
    paddleUpdatedAt: isoOrNull(data.updated_at),
    customData: asRecord(data.custom_data),
    occurredAt,
  };
}

function parseTransaction(
  data: Record<string, unknown>,
  eventType: string,
  occurredAt: string
): PaddleTransactionInput {
  const details = asRecord(data.details);
  const totals = asRecord(details?.totals);
  return {
    id: requiredText(data, "id", eventType),
    customerId: text(data, "customer_id"),
    subscriptionId: text(data, "subscription_id"),
    status: requiredText(data, "status", eventType),
    currencyCode: text(data, "currency_code"),
    total: text(totals, "total"),
    billedAt: isoOrNull(data.billed_at),
    paddleUpdatedAt: isoOrNull(data.updated_at),
    occurredAt,
  };
}

function parseEvent(event: PaddleWebhookEvent, occurredAt: string): PaddleAction {
  switch (event.eventType) {
    case "customer.created":
    case "customer.updated":
    case "subscription.created":
    case "subscription.updated":
    case "subscription.canceled":
    case "transaction.completed": {
      const data = asRecord(event.data);
      if (!data) throw new PaddleEventPayloadError(`${event.eventType}: data is not an object`);
      if (event.eventType.startsWith("customer.")) {
        return { kind: "customer", input: parseCustomer(data, event.eventType, occurredAt) };
      }
      if (event.eventType.startsWith("subscription.")) {
        return {
          kind: "subscription",
          input: parseSubscription(data, event.eventType, occurredAt),
        };
      }
      return { kind: "transaction", input: parseTransaction(data, event.eventType, occurredAt) };
    }
    default:
      // An event we did not subscribe to (or one added to the destination later):
      // acknowledged so Paddle stops retrying, with nothing read or written.
      return { kind: "ignored" };
  }
}

async function applyAction(services: Services, action: PaddleAction): Promise<void> {
  if (action.kind === "customer") await services.paddleStore.upsertCustomer(action.input);
  else if (action.kind === "subscription") {
    await services.paddleStore.upsertSubscription(action.input);
    await syncPaddleWorkspaceSubscription(services, action.input.id, action.input.customData);
  } else if (action.kind === "transaction") {
    await services.paddleStore.upsertTransaction(action.input);
  }
}

export function paddleWebhookRoutes(services: Services): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  app.use(
    "*",
    bodyLimit({
      maxSize: MAX_EVENT_BYTES,
      onError: () => {
        throw new HttpError(413, "payload_too_large", "Webhook payload exceeds 256 KB.");
      },
    })
  );

  // Source allowlist, before any body is read: only Paddle's published addresses may
  // deliver here. The list comes from Paddle's /ips endpoint and is cached briefly. In
  // production an unknown or missing address is refused; in sandbox a call without any
  // edge address (in-process tests, local scripts) is left to the signature check.
  app.use("*", async (c, next) => {
    const environment = services.config.paddle?.environment;
    if (!environment) {
      await next();
      return;
    }
    const production = environment === "production";
    const ip = clientIpFromHeaders(c.req.raw.headers);
    if (!ip) {
      if (production) {
        throw new HttpError(403, "paddle_source_denied", "This webhook does not come from Paddle.");
      }
      await next();
      return;
    }
    let cidrs: readonly string[];
    try {
      cidrs = await fetchPaddleIps(environment);
    } catch (error) {
      console.error(
        "[paddle] webhook IP allowlist unavailable",
        error instanceof Error ? error.message : String(error)
      );
      throw new HttpError(
        503,
        "paddle_ip_list_unavailable",
        "The Paddle webhook source list could not be loaded. Retry later."
      );
    }
    if (!isPaddleSource(ip, cidrs)) {
      throw new HttpError(403, "paddle_source_denied", "This webhook does not come from Paddle.");
    }
    await next();
  });

  app.post("/paddle", async (c) => {
    const gateway = services.paddle;
    if (!gateway) {
      throw new HttpError(
        503,
        "paddle_not_configured",
        "Paddle webhooks are not configured on this deployment."
      );
    }
    const signature = c.req.header("paddle-signature");
    if (!signature) {
      throw new HttpError(
        400,
        "paddle_signature_missing",
        "The Paddle-Signature header is required."
      );
    }
    // Raw text, never parsed and re-serialised: the HMAC covers these exact bytes.
    const rawBody = await c.req.text();
    let event: PaddleWebhookEvent;
    try {
      event = await gateway.verifyWebhook(rawBody, signature);
    } catch (error) {
      if (error instanceof PaddleEventParseError) {
        console.error("[paddle] event could not be parsed", error.message);
        throw new HttpError(
          400,
          "paddle_event_invalid",
          "The Paddle event payload could not be parsed."
        );
      }
      if (error instanceof PaddleSignatureError) {
        // A bad or stale signature cannot become valid on retry, so it is a 400 and
        // Paddle does not replay it. No database row is touched for an unproven event.
        throw new HttpError(
          400,
          "paddle_signature_invalid",
          "Paddle webhook signature verification failed."
        );
      }
      // Anything else is a failure on our side (crypto provider, unexpected runtime);
      // the generic 500 lets Paddle redeliver rather than discarding the event as forged.
      throw error;
    }

    const occurredAt = isoOrNull(event.occurredAt) ?? event.occurredAt;
    let action: PaddleAction;
    try {
      action = parseEvent(event, occurredAt);
    } catch (error) {
      console.error(
        "[paddle] unreadable event payload",
        event.eventType,
        error instanceof Error ? error.message : String(error)
      );
      throw new HttpError(
        400,
        "paddle_event_invalid",
        "The Paddle event payload is missing required fields."
      );
    }
    if (action.kind === "ignored") {
      return c.json({ received: true, ignored: true, eventId: event.eventId });
    }

    const outcome = await services.paddleStore.recordEvent({
      eventId: event.eventId,
      eventType: event.eventType,
      occurredAt,
    });
    if (outcome === "duplicate") {
      return c.json({ received: true, duplicate: true, eventId: event.eventId });
    }

    try {
      await applyAction(services, action);
      await services.paddleStore.markEventProcessed(event.eventId);
    } catch (error) {
      // The ledger row stays `received`; the 500 asks Paddle to redeliver the same
      // event_id, and `recordEvent` treats `received` as safe to run again.
      console.error(
        "[paddle] event processing failed",
        event.eventType,
        error instanceof Error ? error.message : String(error)
      );
      throw new HttpError(
        500,
        "paddle_processing_failed",
        "The event was recorded but could not be applied yet."
      );
    }
    return c.json({ received: true, applied: action.kind, eventId: event.eventId });
  });

  return app;
}
