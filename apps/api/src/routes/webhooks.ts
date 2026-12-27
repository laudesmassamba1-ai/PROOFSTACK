import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { notifyPaymentEvent } from "../automation.js";
import { HttpError } from "../http/errors.js";
import type { AppEnv, Services } from "../http/services.js";
import { requestPaymentSweep } from "../retention-sweep.js";
import { afterResponse } from "./account.js";
import { notifyFinalize } from "./billing.js";

/**
 * URL-validation handshake.
 *
 * Before accepting a webhook URL, a payment dashboard probes it — KICHUB sends a bare
 * `python-requests` POST with no signature, because the shared secret does not exist
 * yet at that point. The probe is not an event: it is answered `200` without reading
 * the body or touching a store, and that is what lets the URL be registered at all.
 * Anything carrying signature material (`x-webhook-signature`, `x-webhook-timestamp`)
 * is an event candidate and goes through the strict path below. Nothing is ever
 * credited on an unsigned request.
 */
const HANDSHAKE = {
  status: "ok",
  service: "proofcore-api",
  webhooks: "ready",
  signatureScheme: "x-webhook-signature: hex HMAC-SHA256(secret, x-webhook-timestamp.body)",
};

/**
 * Webhook ingestion.
 *
 * The raw body is passed through untouched: the signature is computed over the exact
 * bytes the provider sent. Parsing and re-serialising JSON would invalidate every
 * signature. Authenticity, replay and authority are handled by WebhookProcessor:
 * signature window first, then the unique event id, then a server-side verification —
 * the payload never decides a payment state.
 *
 * A processing failure answers 500 on purpose, so the provider retries. A duplicate
 * answers 200 with `duplicate: true` and changes nothing.
 */
export function webhookRoutes(services: Services): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  // Reachability check (some dashboards start with a GET on the same path): same
  // handshake, same guarantee — no state is read or written.
  app.on(["GET", "HEAD"], "/:provider", (c) => c.json(HANDSHAKE));

  // Counts the bytes as they arrive: `content-length` is optional on a chunked request.
  app.use(
    "/:provider",
    bodyLimit({
      maxSize: 256_000,
      onError: () => {
        throw new HttpError(413, "payload_too_large", "Webhook payload exceeds 256 KB.");
      },
    })
  );

  app.post("/:provider", async (c) => {
    const headers: Record<string, string> = {};
    for (const [key, value] of Object.entries(c.req.header())) {
      if (value !== undefined) headers[key.toLowerCase()] = value;
    }
    if (!headers["x-webhook-signature"] && !headers["x-webhook-timestamp"]) {
      // Probe, not an event — see HANDSHAKE above.
      return c.json(HANDSHAKE);
    }

    const provider = c.req.param("provider");
    const configured = services.provider.getCapabilities().provider;
    if (provider !== configured) {
      // A webhook for a provider this deployment does not use is not our event.
      throw new HttpError(
        404,
        "unknown_provider",
        "This deployment is not configured for that payment provider."
      );
    }

    const body = await c.req.text();

    try {
      const outcome = await services.webhooks.handle({ body, headers });
      if (outcome.body.ok && !outcome.body.duplicate) {
        // A verified webhook can credit (or fail) a payment. The billing engine wrote the
        // audit row; project it into the inbox of the workspace members. Duplicates do
        // not reach here, so the dedupe key is a second line of defence, not the first.
        if (
          outcome.body.result === "credited" ||
          outcome.body.result === "failed" ||
          outcome.body.result === "already_credited"
        ) {
          const intent = outcome.body.intentId
            ? await services.billing.getIntent(outcome.body.intentId)
            : null;
          if (intent) {
            await notifyFinalize(
              services,
              intent.workspaceId,
              outcome.body.result === "failed" ? "failed" : "credited",
              intent.planKey,
              intent.id
            );
          }
        }
        const task = notifyPaymentEvent(services.config, {
          event: "payment.webhook.processed",
          provider,
          ...(outcome.body.eventId ? { providerEventId: outcome.body.eventId } : {}),
          ...(outcome.body.intentId ? { intentId: outcome.body.intentId } : {}),
          ...(outcome.body.result ? { result: outcome.body.result } : {}),
          occurredAt: new Date(services.clock()).toISOString(),
        });
        try {
          c.executionCtx.waitUntil(task);
        } catch {
          // Hono's Node adapter has no executionCtx; local dev may await it.
          void task;
        }
      }
      if (outcome.status === 404) {
        // A hosted checkout is known here by its session id, while the event names the
        // transaction: they cannot be matched. The event is authentic, so ask the provider
        // about our open payments now instead of at the next quarter of an hour.
        afterResponse(c, requestPaymentSweep(services));
      }
      return c.json(outcome.body, outcome.status as 200);
    } catch (error) {
      // Retryable processing failure: keep the event row (state FAILED_RETRYABLE) and
      // ask the provider to deliver it again.
      console.error("[webhook] processing failed", error instanceof Error ? error.message : error);
      throw new HttpError(
        500,
        "webhook_processing_failed",
        "The event was recorded but could not be processed yet."
      );
    }
  });

  return app;
}
