import { resolveEntitlements } from "@proofcore/billing";
import { Hono } from "hono";
import { HttpError } from "../http/errors.js";
import { requireUser, requireWorkspace } from "../http/guards.js";
import type { AppEnv, Services } from "../http/services.js";
import { PaddlePortalError } from "../paddle.js";
import { paddlePricesForDisplay } from "../paddle-catalog.js";

function canonicalStatusLabel(state: string): string {
  switch (state) {
    case "TRIALING":
      return "trialing";
    case "ACTIVE":
    case "CANCEL_AT_PERIOD_END":
      return "active";
    case "PAST_DUE":
      return "past_due";
    case "SUSPENDED":
      return "paused";
    case "CANCELLED":
      return "canceled";
    default:
      return state.toLowerCase();
  }
}

/**
 * Paddle-facing account routes.
 *
 * Access is read from the local mirror, never from Paddle: a request does not wait on
 * the provider. The portal session is the only call that reaches Paddle, because only
 * Paddle can mint it, and its URL is temporary — minted per click and never stored.
 */
function countryFromHeaders(headers: {
  get(name: string): string | null | undefined;
}): string | null {
  for (const name of ["x-vercel-ip-country", "cf-ipcountry", "x-country-code"]) {
    const raw = headers.get(name)?.trim();
    if (!raw) continue;
    const code = raw.toUpperCase();
    if (/^[A-Z]{2}$/.test(code)) return code;
  }
  return null;
}

export function paddleRoutes(services: Services): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  /**
   * Country hint for Paddle.js PricePreview.
   *
   * The browser cannot read the edge geolocation headers, so the API reads them on
   * the server and returns an ISO country or null. Absent headers stay null: the
   * pricing page then omits `address` and Paddle auto-detects from the visitor's IP.
   */
  app.get("/paddle/checkout-context", (c) => {
    return c.json({
      country: countryFromHeaders(c.req.raw.headers),
      environment: services.config.paddle?.environment ?? null,
    });
  });

  app.get("/paddle/access", async (c) => {
    const user = await requireUser(c, services);
    const access = await services.paddleStore.accessForUser(user);
    const workspaceId = c.req.query("workspaceId");
    let workspace: Record<string, unknown> | null = null;
    if (workspaceId) {
      const { workspace: resolved } = await requireWorkspace(c, services, workspaceId);
      const effective = await resolveEntitlements(services.billing, resolved.id, services.clock());
      const live = await services.billing.liveSubscription(resolved.id);
      const paddleSubscription = live?.provider === "paddle" ? live : null;
      const mirror = paddleSubscription
        ? await services.paddleStore.getSubscription(paddleSubscription.id)
        : null;
      workspace = {
        entitled: effective.entitled && paddleSubscription !== null,
        status:
          mirror?.status ??
          (paddleSubscription ? canonicalStatusLabel(paddleSubscription.state) : "none"),
        customerId: mirror?.customerId ?? (paddleSubscription ? access.customerId : null),
        subscriptionId: paddleSubscription?.id ?? null,
        planKey: paddleSubscription?.planKey ?? null,
        period: paddleSubscription?.period ?? null,
        currentPeriodEnd: paddleSubscription?.currentPeriodEnd ?? null,
        cancelAtPeriodEnd: paddleSubscription?.cancelAtPeriodEnd ?? false,
      };
    }
    return c.json({
      configured: services.paddle !== null,
      entitled: access.entitled,
      status: access.status,
      customerId: access.customerId,
      subscriptionId: access.subscription?.id ?? null,
      currentPeriodEnd: access.subscription?.currentPeriodEnd ?? null,
      cancelAtPeriodEnd: access.subscription?.cancelAtPeriodEnd ?? false,
      prices: paddlePricesForDisplay(),
      environment: services.config.paddle?.environment ?? null,
      userId: user.id,
      ...(workspace ? { workspace } : {}),
    });
  });

  app.post("/paddle/portal", async (c) => {
    const user = await requireUser(c, services);
    const gateway = services.paddle;
    if (!gateway) {
      throw new HttpError(
        503,
        "paddle_not_configured",
        "Paddle is not configured on this deployment."
      );
    }
    const access = await services.paddleStore.accessForUser(user);
    const customerId = access.customerId;
    if (!customerId) {
      throw new HttpError(
        404,
        "paddle_customer_missing",
        "No Paddle customer is linked to this account yet. Start a subscription through checkout first."
      );
    }
    const subscriptionIds = await services.paddleStore.subscriptionIdsForCustomer(customerId);
    let url: string;
    try {
      url = await gateway.createPortalSession(customerId, subscriptionIds);
    } catch (error) {
      if (error instanceof PaddlePortalError) {
        throw new HttpError(
          502,
          "paddle_portal_failed",
          "Paddle could not open a portal session. Try again in a moment."
        );
      }
      throw error;
    }
    return c.json({ url });
  });

  return app;
}
