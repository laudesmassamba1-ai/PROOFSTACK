import { ApiError, Environment, LogLevel, Paddle } from "@paddle/paddle-node-sdk";
import type { PaddleConfig } from "./env.js";

/**
 * The envelope of a Paddle webhook event this API consumes.
 *
 * `data` stays `unknown` and in Paddle's own snake_case shape: only the event types the
 * route handles are narrowed, so an unsubscribed event with an unfamiliar payload is
 * ignored instead of failing to parse.
 */
export interface PaddleWebhookEvent {
  eventId: string;
  eventType: string;
  occurredAt: string;
  data: unknown;
}

/**
 * Paddle's network surface, narrowed to what this API needs.
 *
 * Routes depend on this interface instead of the SDK class so a test can inject a stub
 * and so the SDK never leaks into request handlers beyond type-checking.
 */
export interface PaddleGateway {
  /** Verify the signature over the raw body and return the parsed event. Throws on a bad signature. */
  verifyWebhook(rawBody: string, signature: string): Promise<PaddleWebhookEvent>;
  /** Mint a fresh customer portal overview URL. Portal URLs are temporary: never cache them. */
  createPortalSession(customerId: string, subscriptionIds: readonly string[]): Promise<string>;
}

/** The Paddle-Signature header did not prove the body came from Paddle. */
export class PaddleSignatureError extends Error {
  constructor() {
    super("Paddle webhook signature verification failed");
    this.name = "PaddleSignatureError";
  }
}

/**
 * The signature was valid, but the body is not a readable Paddle event envelope.
 *
 * Kept distinct from PaddleSignatureError so the route can name the real problem: a bad
 * signature is a refusal to authenticate, while an unreadable payload is an authentic
 * delivery whose bytes this deployment cannot use.
 */
export class PaddleEventParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PaddleEventParseError";
  }
}

function readEnvelope(parsed: unknown): PaddleWebhookEvent {
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new PaddleEventParseError("event is not an object");
  }
  const record = parsed as Record<string, unknown>;
  const eventId = typeof record.event_id === "string" ? record.event_id : "";
  const eventType = typeof record.event_type === "string" ? record.event_type : "";
  const occurredAt = typeof record.occurred_at === "string" ? record.occurred_at : "";
  if (!eventId || !eventType || !occurredAt) {
    throw new PaddleEventParseError(
      "event envelope is missing event_id, event_type or occurred_at"
    );
  }
  return { eventId, eventType, occurredAt, data: record.data };
}

/** A portal session could not be minted. The code names the cause without echoing Paddle's body. */
export class PaddlePortalError extends Error {
  constructor(readonly reason: string) {
    super(`Paddle portal session failed: ${reason}`);
    this.name = "PaddlePortalError";
  }
}

export function createPaddleGateway(config: PaddleConfig): PaddleGateway {
  const paddle = new Paddle(config.apiKey, {
    environment: config.environment === "production" ? Environment.production : Environment.sandbox,
    logLevel: LogLevel.error,
  });

  return {
    async verifyWebhook(rawBody, signature) {
      // Verify the signature on its own first: it covers the exact bytes, and a
      // verification failure must never be confused with an unreadable payload.
      let valid = false;
      try {
        valid = await paddle.webhooks.isSignatureValid(rawBody, config.webhookSecret, signature);
      } catch {
        valid = false;
      }
      if (!valid) throw new PaddleSignatureError();
      let parsed: unknown;
      try {
        parsed = JSON.parse(rawBody);
      } catch {
        throw new PaddleEventParseError("event body is not JSON");
      }
      return readEnvelope(parsed);
    },

    async createPortalSession(customerId, subscriptionIds) {
      let session: Awaited<ReturnType<typeof paddle.customerPortalSessions.create>>;
      try {
        session = await paddle.customerPortalSessions.create(customerId, [...subscriptionIds]);
      } catch (error) {
        if (error instanceof ApiError) {
          // The provider's detail can echo the request; log the code only and keep the
          // response to a generic 502 so nothing internal reaches the browser.
          console.error("[paddle] portal session failed", error.code ?? error.message);
          throw new PaddlePortalError(error.code ?? "paddle_api_error");
        }
        throw error;
      }
      const url = session.urls.general.overview;
      if (!url) throw new PaddlePortalError("portal_url_missing");
      return url;
    },
  };
}
