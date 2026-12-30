import { describe, expect, it } from "vitest";
import { type PaddleGateway, PaddlePortalError } from "../src/paddle.js";
import { bootstrap, json } from "./harness.js";

/**
 * Paddle customer portal and access read.
 *
 * Proven here: authentication comes first, an unconfigured deployment says so, an
 * account without a linked Paddle customer gets a named 404 instead of a broken portal,
 * the mirror narrows what reaches the gateway, and a Paddle failure is a 502 with a
 * stable code — never a 500 or a stack trace.
 */

const PADDLE_ENV = {
  PADDLE_API_KEY: "pdl_sdbx_apikey_harness",
  PADDLE_ENVIRONMENT: "sandbox",
  PADDLE_WEBHOOK_SECRET: "whsec_paddle_harness_secret",
};

function stubGateway(options: { url?: string; fail?: boolean } = {}): {
  gateway: PaddleGateway;
  calls: { customerId: string; subscriptionIds: string[] }[];
} {
  const calls: { customerId: string; subscriptionIds: string[] }[] = [];
  const gateway: PaddleGateway = {
    async verifyWebhook() {
      throw new Error("verifyWebhook is not part of these tests");
    },
    async createPortalSession(customerId, subscriptionIds) {
      calls.push({ customerId, subscriptionIds: [...subscriptionIds] });
      if (options.fail) throw new PaddlePortalError("paddle_api_error");
      return options.url ?? "https://sandbox-portal.paddle.io/overview?session=test";
    },
  };
  return { gateway, calls };
}

function seedCustomer(
  h: Awaited<ReturnType<typeof bootstrap>>,
  input: { id: string; email: string; occurredAt?: string }
): Promise<void> {
  return h.services.paddleStore.upsertCustomer({
    id: input.id,
    email: input.email,
    name: "Ada Lovelace",
    status: "active",
    customData: null,
    paddleUpdatedAt: input.occurredAt ?? new Date().toISOString(),
    occurredAt: input.occurredAt ?? new Date().toISOString(),
  });
}

function seedSubscription(
  h: Awaited<ReturnType<typeof bootstrap>>,
  input: {
    id: string;
    customerId: string;
    status: string;
    userId?: string | null;
    occurredAt?: string;
    paddleCreatedAt?: string;
  }
): Promise<void> {
  const at = input.occurredAt ?? new Date().toISOString();
  return h.services.paddleStore.upsertSubscription({
    id: input.id,
    customerId: input.customerId,
    status: input.status,
    priceId: "pri_01mb34wq5cppvdj8f110a23hs7",
    productId: "pro_01mb34wpj6vhe8d0qcfqpa6wyr",
    currencyCode: "USD",
    quantity: 1,
    startedAt: "2026-12-01T00:00:00.000Z",
    currentPeriodStart: "2026-12-01T00:00:00.000Z",
    currentPeriodEnd: "2027-01-01T00:00:00.000Z",
    nextBilledAt: "2027-01-01T00:00:00.000Z",
    trialEndsAt: null,
    scheduledChangeAction: null,
    scheduledChangeAt: null,
    cancelAtPeriodEnd: false,
    pausedAt: null,
    canceledAt: null,
    paddleCreatedAt: at,
    paddleUpdatedAt: at,
    customData: input.userId ? { userId: input.userId } : null,
    occurredAt: at,
  });
}

describe("Paddle customer portal", () => {
  it("refuses anonymous callers before any lookup", async () => {
    const { gateway, calls } = stubGateway();
    const h = await bootstrap(PADDLE_ENV, { paddle: gateway });

    const portal = await h.request("/api/v1/paddle/portal", { method: "POST" });
    expect(portal.status).toBe(401);
    expect((await json<{ error: { code: string } }>(portal)).error.code).toBe("not_authenticated");

    const access = await h.request("/api/v1/paddle/access");
    expect(access.status).toBe(401);
    expect(calls).toHaveLength(0);
  });

  it("answers 503 when Paddle is not configured", async () => {
    const h = await bootstrap(undefined, { paddle: null });
    const account = await h.signUp("ada@example.com");
    const response = await h.request("/api/v1/paddle/portal", {
      method: "POST",
      cookie: account.cookie,
    });
    expect(response.status).toBe(503);
    expect((await json<{ error: { code: string } }>(response)).error.code).toBe(
      "paddle_not_configured"
    );
  });

  it("answers 404 when no Paddle customer is linked to the account", async () => {
    const { gateway, calls } = stubGateway();
    const h = await bootstrap(PADDLE_ENV, { paddle: gateway });
    const account = await h.signUp("ada@example.com");

    const response = await h.request("/api/v1/paddle/portal", {
      method: "POST",
      cookie: account.cookie,
    });
    expect(response.status).toBe(404);
    expect((await json<{ error: { code: string } }>(response)).error.code).toBe(
      "paddle_customer_missing"
    );
    expect(calls).toHaveLength(0);
  });

  it("mints a portal URL for the linked customer and passes its subscriptions", async () => {
    const { gateway, calls } = stubGateway({
      url: "https://sandbox-portal.paddle.io/overview?session=minted",
    });
    const h = await bootstrap(PADDLE_ENV, { paddle: gateway });
    const account = await h.signUp("ada@example.com");
    await seedCustomer(h, { id: "ctm_ada", email: "ada@example.com" });
    await seedSubscription(h, {
      id: "sub_older",
      customerId: "ctm_ada",
      status: "canceled",
      userId: account.userId,
      occurredAt: "2026-11-01T00:00:00.000Z",
      paddleCreatedAt: "2026-11-01T00:00:00.000Z",
    });
    await seedSubscription(h, {
      id: "sub_newer",
      customerId: "ctm_ada",
      status: "active",
      userId: account.userId,
      occurredAt: "2026-12-01T00:00:00.000Z",
      paddleCreatedAt: "2026-12-01T00:00:00.000Z",
    });

    const response = await h.request("/api/v1/paddle/portal", {
      method: "POST",
      cookie: account.cookie,
    });
    expect(response.status).toBe(200);
    expect((await json<{ url: string }>(response)).url).toBe(
      "https://sandbox-portal.paddle.io/overview?session=minted"
    );
    expect(calls).toHaveLength(1);
    expect(calls[0]?.customerId).toBe("ctm_ada");
    expect(calls[0]?.subscriptionIds).toEqual(["sub_newer", "sub_older"]);
  });

  it("finds the customer through the email bridge when the link is missing", async () => {
    const { gateway, calls } = stubGateway();
    const h = await bootstrap(PADDLE_ENV, { paddle: gateway });
    const account = await h.signUp("ada@example.com");
    await seedCustomer(h, { id: "ctm_bridge", email: "Ada@Example.com" });
    // Paddle created the customer before any webhook linked it locally.
    await h.services.db
      .prepare("UPDATE paddle_customers SET user_id = NULL WHERE id = ?")
      .bind("ctm_bridge")
      .run();

    const response = await h.request("/api/v1/paddle/portal", {
      method: "POST",
      cookie: account.cookie,
    });
    expect(response.status).toBe(200);
    expect(calls[0]?.customerId).toBe("ctm_bridge");
    expect(calls[0]?.subscriptionIds).toEqual([]);
  });

  it("never mints a portal session for another account's customer", async () => {
    const { gateway, calls } = stubGateway();
    const h = await bootstrap(PADDLE_ENV, { paddle: gateway });
    const ada = await h.signUp("ada@example.com");
    await seedCustomer(h, { id: "ctm_ada", email: "ada@example.com" });
    const grace = await h.signUp("grace@example.com");

    const adaPortal = await h.request("/api/v1/paddle/portal", {
      method: "POST",
      cookie: ada.cookie,
    });
    expect(adaPortal.status).toBe(200);
    expect(calls).toHaveLength(1);

    const gracePortal = await h.request("/api/v1/paddle/portal", {
      method: "POST",
      cookie: grace.cookie,
    });
    expect(gracePortal.status).toBe(404);
    expect(calls).toHaveLength(1);
  });

  it("maps a Paddle API failure to a 502 with a stable code", async () => {
    const { gateway } = stubGateway({ fail: true });
    const h = await bootstrap(PADDLE_ENV, { paddle: gateway });
    const account = await h.signUp("ada@example.com");
    await seedCustomer(h, { id: "ctm_ada", email: "ada@example.com" });

    const response = await h.request("/api/v1/paddle/portal", {
      method: "POST",
      cookie: account.cookie,
    });
    expect(response.status).toBe(502);
    expect((await json<{ error: { code: string } }>(response)).error.code).toBe(
      "paddle_portal_failed"
    );
  });

  it("reports paid access from the local mirror without calling Paddle", async () => {
    const { gateway, calls } = stubGateway();
    const h = await bootstrap(PADDLE_ENV, { paddle: gateway });
    const account = await h.signUp("ada@example.com");
    await seedCustomer(h, { id: "ctm_ada", email: "ada@example.com" });
    await seedSubscription(h, {
      id: "sub_live",
      customerId: "ctm_ada",
      status: "active",
      userId: account.userId,
    });

    const entitled = await h.request("/api/v1/paddle/access", { cookie: account.cookie });
    expect(entitled.status).toBe(200);
    expect(
      await json<{
        configured: boolean;
        entitled: boolean;
        status: string;
        customerId: string | null;
        subscriptionId: string | null;
        currentPeriodEnd: string | null;
        cancelAtPeriodEnd: boolean;
        environment: string;
        userId: string;
        prices: Record<string, { monthly: string; yearly: string }>;
      }>(entitled)
    ).toMatchObject({
      configured: true,
      entitled: true,
      status: "active",
      customerId: "ctm_ada",
      subscriptionId: "sub_live",
      currentPeriodEnd: "2027-01-01T00:00:00.000Z",
      cancelAtPeriodEnd: false,
      environment: "sandbox",
      userId: account.userId,
    });

    await seedSubscription(h, {
      id: "sub_live",
      customerId: "ctm_ada",
      status: "canceled",
      userId: account.userId,
      occurredAt: new Date(Date.now() + 60_000).toISOString(),
    });
    const revoked = await h.request("/api/v1/paddle/access", { cookie: account.cookie });
    const body = await json<{ entitled: boolean; status: string }>(revoked);
    expect(body.entitled).toBe(false);
    expect(body.status).toBe("canceled");
    expect(calls).toHaveLength(0);
  });
});
