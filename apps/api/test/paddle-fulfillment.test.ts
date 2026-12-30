import { createHmac, randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { bootstrap, type Harness, json } from "./harness.js";

/**
 * Paddle → workspace subscription fulfillment.
 *
 * Paying by card or PayPal through Paddle must grant the purchased plan exactly like a
 * Mobile Money payment does. Proven here: a signed subscription event creates the
 * canonical subscription and customer, the workspace resolves the plan and its view
 * reports Paddle as the billing provider; a subscription naming a workspace the payer
 * does not belong to, or a legacy price outside the catalogue, stays mirror-only; the
 * lifecycle maps onto the states the entitlement engine understands; and SasPay's
 * cancel / change-plan / checkout / trial routes refuse a Paddle-billed workspace
 * instead of silently double-charging or faking a cancellation.
 */

const SECRET = "whsec_paddle_harness_secret";
const PADDLE_ENV = {
  PADDLE_API_KEY: "pdl_sdbx_apikey_harness",
  PADDLE_ENVIRONMENT: "sandbox",
  PADDLE_WEBHOOK_SECRET: SECRET,
};

const PRICE_IDS = {
  starterMonthly: "pri_01mb34wq5cppvdj8f110a23hs7",
  starterYearly: "pri_01mb34wqexj9ydbqa99etggfwb",
  developerMonthly: "pri_01mb34wr24emdhf9c30dw1yxy6",
  developerYearly: "pri_01mb34wrjgztk44b3h017gnbhe",
  teamMonthly: "pri_01mb34ws7ya56q0tjscfxfgd04",
  teamYearly: "pri_01mb34wsh0hqjvtjtgjrfmf1n8",
  agencyMonthly: "pri_01mb34wta2jja35jf0s5mshqrd",
  agencyYearly: "pri_01mb34wtjvfba0z2hhe8f2r97j",
  legacyOutsideCatalog: "pri_01zzzzzzzzzzzzzzzzzzzzzzzzzz",
} as const;

function uniqueId(prefix: string): string {
  return `${prefix}_${randomUUID().replaceAll("-", "").slice(0, 16)}`;
}

function sign(body: string, ts = Math.floor(Date.now() / 1000)): string {
  const h1 = createHmac("sha256", SECRET).update(`${ts}:${body}`).digest("hex");
  return `ts=${ts};h1=${h1}`;
}

async function deliver(h: Harness, event: unknown): Promise<Response> {
  const body = JSON.stringify(event);
  return h.request("/api/webhooks/paddle", {
    method: "POST",
    headers: { "paddle-signature": sign(body) },
    body,
  });
}

function isoOffset(ms: number): string {
  return new Date(Date.now() + ms).toISOString();
}

const DAY = 86_400_000;

function subscriptionEvent(input: {
  id?: string;
  customerId?: string;
  status?: string;
  priceId?: string;
  customData?: Record<string, unknown> | null;
  eventType?: string;
  occurredAt?: string;
  currentPeriodStart?: string;
  currentPeriodEnd?: string;
  nextBilledAt?: string | null;
  trialEndsAt?: string | null;
  scheduledChange?: { action: string; effective_at: string; resume_at: string | null } | null;
}): Record<string, unknown> {
  const at = input.occurredAt ?? new Date().toISOString();
  const startsAt = input.currentPeriodStart ?? isoOffset(-5 * DAY);
  const endsAt = input.currentPeriodEnd ?? isoOffset(25 * DAY);
  const nextBilledAt = input.nextBilledAt === undefined ? endsAt : input.nextBilledAt;
  return {
    event_id: uniqueId("evt"),
    notification_id: uniqueId("ntf"),
    event_type: input.eventType ?? "subscription.created",
    occurred_at: at,
    data: {
      id: input.id ?? "sub_paddle_1",
      status: input.status ?? "active",
      transaction_id: "txn_paddle_1",
      customer_id: input.customerId ?? "ctm_paddle_1",
      address_id: "add_paddle_1",
      business_id: null,
      currency_code: "USD",
      created_at: startsAt,
      updated_at: at,
      started_at: startsAt,
      first_billed_at: null,
      next_billed_at: nextBilledAt,
      paused_at: null,
      canceled_at: input.status === "canceled" ? at : null,
      discount: null,
      collection_mode: "automatic",
      billing_details: null,
      current_billing_period: { starts_at: startsAt, ends_at: endsAt },
      billing_cycle: { interval: "month", frequency: 1 },
      scheduled_change: input.scheduledChange ?? null,
      items: [
        {
          status: "active",
          quantity: 1,
          recurring: true,
          created_at: startsAt,
          updated_at: at,
          previously_billed_at: null,
          next_billed_at: nextBilledAt,
          trial_dates: input.trialEndsAt
            ? { starts_at: startsAt, ends_at: input.trialEndsAt }
            : null,
          price: {
            id: input.priceId ?? PRICE_IDS.starterMonthly,
            product_id: "pro_01mb34wpj6vhe8d0qcfqpa6wyr",
            description: "Starter monthly",
            name: "Mensuel",
            type: "standard",
            billing_cycle: { interval: "month", frequency: 1 },
            trial_period: { interval: "day", frequency: 14 },
            tax_mode: "location",
            unit_price: { amount: "500", currency_code: "USD" },
            unit_price_overrides: [],
            quantity: { minimum: 1, maximum: 1 },
            status: "active",
            custom_data: null,
            import_meta: null,
            created_at: startsAt,
            updated_at: at,
          },
          product: {
            id: "pro_01mb34wpj6vhe8d0qcfqpa6wyr",
            name: "PROOFCORE Starter",
            type: "standard",
            description: null,
            tax_category: "saas",
            image_url: null,
            custom_data: null,
            status: "active",
            created_at: startsAt,
            updated_at: at,
            import_meta: null,
          },
        },
      ],
      consent_requirements: null,
      custom_data: input.customData ?? null,
      import_meta: null,
    },
  };
}

async function billingOf(
  h: Harness,
  cookie: string,
  workspaceId: string
): Promise<{
  subscription: {
    planKey: string;
    entitled: boolean;
    state: string;
    provider: string;
    recurringSupported: boolean;
    renewable: boolean;
    renewalDueAt: string | null;
    period: string | null;
    currency: string | null;
    amountMinor: string | null;
    trialEndsAt?: string | null;
  };
}> {
  const response = await h.request(`/api/v1/billing?workspaceId=${workspaceId}`, { cookie });
  expect(response.status).toBe(200);
  return json(response);
}

describe("Paddle workspace fulfillment", () => {
  it("links a paid Paddle checkout to the workspace and grants the plan", async () => {
    const h = await bootstrap(PADDLE_ENV);
    const account = await h.signUp("ada@example.com");
    const response = await deliver(
      h,
      subscriptionEvent({
        customData: {
          userId: account.userId,
          workspaceId: account.workspaceId,
          planKey: "starter",
          period: "monthly",
        },
      })
    );
    expect(response.status).toBe(200);

    const canonical = await h.services.billing.getSubscription("sub_paddle_1");
    expect(canonical).toMatchObject({
      id: "sub_paddle_1",
      workspaceId: account.workspaceId,
      customerId: "ctm_paddle_1",
      planKey: "starter",
      currency: "USD",
      period: "monthly",
      state: "ACTIVE",
      provider: "paddle",
      cancelAtPeriodEnd: false,
    });
    expect(await h.services.billing.getCustomer("ctm_paddle_1")).toMatchObject({
      email: "ada@example.com",
      emailNormalized: "ada@example.com",
    });

    const billing = await billingOf(h, account.cookie, account.workspaceId);
    expect(billing.subscription).toMatchObject({
      planKey: "starter",
      entitled: true,
      state: "ACTIVE",
      provider: "paddle",
      period: "monthly",
      currency: "USD",
      amountMinor: "500",
      recurringSupported: true,
      renewable: false,
      renewalDueAt: null,
    });

    const access = await h.request(`/api/v1/paddle/access?workspaceId=${account.workspaceId}`, {
      cookie: account.cookie,
    });
    expect(access.status).toBe(200);
    const body = await json<{
      environment: string;
      userId: string;
      prices: Record<string, { monthly: string; yearly: string }>;
      workspace: Record<string, unknown>;
    }>(access);
    expect(body.environment).toBe("sandbox");
    expect(body.userId).toBe(account.userId);
    expect(body.prices.starter).toEqual({
      monthly: PRICE_IDS.starterMonthly,
      yearly: PRICE_IDS.starterYearly,
    });
    expect(body.prices.team.monthly).toBe(PRICE_IDS.teamMonthly);
    expect(body.workspace).toMatchObject({
      entitled: true,
      status: "active",
      customerId: "ctm_paddle_1",
      subscriptionId: "sub_paddle_1",
      planKey: "starter",
      period: "monthly",
      cancelAtPeriodEnd: false,
    });
  });

  it("grants a yearly plan at the yearly price and reuses an email-matched customer", async () => {
    const h = await bootstrap(PADDLE_ENV);
    const account = await h.signUp("ada@example.com");
    await h.services.billing.saveCustomer({
      id: "cus_existing",
      email: "ada@example.com",
      emailNormalized: "ada@example.com",
      name: "Ada Lovelace",
      country: null,
      createdAt: new Date().toISOString(),
    });
    await deliver(
      h,
      subscriptionEvent({
        id: "sub_paddle_yearly",
        priceId: PRICE_IDS.starterYearly,
        customData: { userId: account.userId, workspaceId: account.workspaceId },
      })
    );

    const canonical = await h.services.billing.getSubscription("sub_paddle_yearly");
    expect(canonical).toMatchObject({
      customerId: "cus_existing",
      planKey: "starter",
      period: "yearly",
      state: "ACTIVE",
      provider: "paddle",
    });
    expect(await h.services.billing.getCustomer("ctm_paddle_1")).toBeNull();
    const billing = await billingOf(h, account.cookie, account.workspaceId);
    expect(billing.subscription).toMatchObject({
      planKey: "starter",
      period: "yearly",
      currency: "USD",
      amountMinor: "5000",
      entitled: true,
    });
  });

  it("ignores a subscription naming a workspace the payer does not belong to", async () => {
    const h = await bootstrap(PADDLE_ENV);
    const owner = await h.signUp("ada@example.com");
    const stranger = await h.signUp("mallory@example.com");

    const response = await deliver(
      h,
      subscriptionEvent({
        id: "sub_stranger",
        customData: { userId: stranger.userId, workspaceId: owner.workspaceId },
      })
    );
    expect(response.status).toBe(200);
    expect(await h.services.billing.getSubscription("sub_stranger")).toBeNull();
    expect(await h.services.paddleStore.getSubscription("sub_stranger")).not.toBeNull();

    const billing = await billingOf(h, owner.cookie, owner.workspaceId);
    expect(billing.subscription.entitled).toBe(false);
    expect(billing.subscription.planKey).toBe("free");
  });

  it("ignores legacy prices outside the public catalogue", async () => {
    const h = await bootstrap(PADDLE_ENV);
    const account = await h.signUp("ada@example.com");
    const response = await deliver(
      h,
      subscriptionEvent({
        id: "sub_legacy",
        priceId: PRICE_IDS.legacyOutsideCatalog,
        customData: { userId: account.userId, workspaceId: account.workspaceId },
      })
    );
    expect(response.status).toBe(200);
    expect(await h.services.billing.getSubscription("sub_legacy")).toBeNull();
    const billing = await billingOf(h, account.cookie, account.workspaceId);
    expect(billing.subscription.entitled).toBe(false);
  });

  it("grants the four-plan public catalogue from its live price IDs", async () => {
    const h = await bootstrap(PADDLE_ENV);
    const cases = [
      { priceId: PRICE_IDS.starterMonthly, planKey: "starter", period: "monthly" },
      { priceId: PRICE_IDS.starterYearly, planKey: "starter", period: "yearly" },
      { priceId: PRICE_IDS.developerMonthly, planKey: "developer", period: "monthly" },
      { priceId: PRICE_IDS.developerYearly, planKey: "developer", period: "yearly" },
      { priceId: PRICE_IDS.teamMonthly, planKey: "team", period: "monthly" },
      { priceId: PRICE_IDS.teamYearly, planKey: "team", period: "yearly" },
      { priceId: PRICE_IDS.agencyMonthly, planKey: "agency", period: "monthly" },
      { priceId: PRICE_IDS.agencyYearly, planKey: "agency", period: "yearly" },
    ] as const;

    for (const [index, entry] of cases.entries()) {
      const account = await h.signUp(`catalog${index}@example.com`);
      const response = await deliver(
        h,
        subscriptionEvent({
          id: `sub_catalog_${index}`,
          priceId: entry.priceId,
          customData: { userId: account.userId, workspaceId: account.workspaceId },
        })
      );
      expect(response.status).toBe(200);
      const billing = await billingOf(h, account.cookie, account.workspaceId);
      expect(billing.subscription.entitled).toBe(true);
      expect(billing.subscription.planKey).toBe(entry.planKey);
      expect(billing.subscription.period).toBe(entry.period);
      expect(billing.subscription.provider).toBe("paddle");
    }
  });

  it("maps trial, scheduled cancellation and cancellation onto canonical states", async () => {
    const h = await bootstrap(PADDLE_ENV);
    const account = await h.signUp("ada@example.com");
    const customData = { userId: account.userId, workspaceId: account.workspaceId };
    const trialEnd = isoOffset(10 * DAY);

    await deliver(
      h,
      subscriptionEvent({
        id: "sub_lifecycle",
        status: "trialing",
        customData,
        trialEndsAt: null,
        nextBilledAt: trialEnd,
      })
    );
    const trialing = await h.services.billing.getSubscription("sub_lifecycle");
    expect(trialing).toMatchObject({
      state: "TRIALING",
      provider: "paddle",
      trialEndsAt: trialEnd,
      currentPeriodEnd: trialEnd,
    });
    expect((await billingOf(h, account.cookie, account.workspaceId)).subscription).toMatchObject({
      planKey: "starter",
      entitled: true,
      state: "TRIALING",
      provider: "paddle",
    });

    const activeOccurred = isoOffset(60_000);
    const periodEnd = isoOffset(20 * DAY);
    await deliver(
      h,
      subscriptionEvent({
        id: "sub_lifecycle",
        status: "active",
        customData,
        occurredAt: activeOccurred,
        currentPeriodEnd: periodEnd,
        scheduledChange: {
          action: "cancel",
          effective_at: periodEnd,
          resume_at: null,
        },
      })
    );
    const ending = await h.services.billing.getSubscription("sub_lifecycle");
    expect(ending).toMatchObject({
      state: "CANCEL_AT_PERIOD_END",
      cancelAtPeriodEnd: true,
      currentPeriodEnd: periodEnd,
    });
    expect((await billingOf(h, account.cookie, account.workspaceId)).subscription.entitled).toBe(
      true
    );

    await deliver(
      h,
      subscriptionEvent({
        id: "sub_lifecycle",
        status: "canceled",
        customData,
        occurredAt: isoOffset(120_000),
        eventType: "subscription.canceled",
      })
    );
    const canceled = await h.services.billing.getSubscription("sub_lifecycle");
    expect(canceled?.state).toBe("CANCELLED");
    expect((await billingOf(h, account.cookie, account.workspaceId)).subscription).toMatchObject({
      planKey: "free",
      entitled: false,
      state: "NONE",
    });
    const access = await h.request(`/api/v1/paddle/access?workspaceId=${account.workspaceId}`, {
      cookie: account.cookie,
    });
    const body = await json<{ workspace: { entitled: boolean; status: string } }>(access);
    expect(body.workspace).toMatchObject({
      entitled: false,
      status: "none",
      subscriptionId: null,
      planKey: null,
    });
  });

  it("keeps access during past_due grace until the next retry date", async () => {
    const h = await bootstrap(PADDLE_ENV);
    const account = await h.signUp("ada@example.com");
    const periodEnd = isoOffset(-1 * DAY);
    const retryAt = isoOffset(3 * DAY);
    await deliver(
      h,
      subscriptionEvent({
        id: "sub_past_due",
        status: "past_due",
        currentPeriodEnd: periodEnd,
        nextBilledAt: retryAt,
        customData: { userId: account.userId, workspaceId: account.workspaceId },
      })
    );
    const canonical = await h.services.billing.getSubscription("sub_past_due");
    expect(canonical).toMatchObject({
      state: "PAST_DUE",
      currentPeriodEnd: retryAt,
    });
    expect((await billingOf(h, account.cookie, account.workspaceId)).subscription).toMatchObject({
      planKey: "starter",
      entitled: true,
      state: "PAST_DUE",
      provider: "paddle",
    });
  });

  it("suspends a paused subscription without granting access", async () => {
    const h = await bootstrap(PADDLE_ENV);
    const account = await h.signUp("ada@example.com");
    await deliver(
      h,
      subscriptionEvent({
        id: "sub_paused",
        status: "paused",
        customData: { userId: account.userId, workspaceId: account.workspaceId },
      })
    );
    expect((await h.services.billing.getSubscription("sub_paused"))?.state).toBe("SUSPENDED");
    const billing = await billingOf(h, account.cookie, account.workspaceId);
    expect(billing.subscription).toMatchObject({
      planKey: "free",
      entitled: false,
      state: "SUSPENDED",
      provider: "paddle",
    });
  });

  it("refuses SasPay checkout, trial, cancel and change-plan on a Paddle-billed workspace", async () => {
    const h = await bootstrap(PADDLE_ENV);
    const account = await h.signUp("ada@example.com");
    await deliver(
      h,
      subscriptionEvent({
        id: "sub_paddle_guard",
        customData: {
          userId: account.userId,
          workspaceId: account.workspaceId,
          planKey: "starter",
          period: "monthly",
        },
      })
    );

    const requests: { path: string; body: Record<string, unknown> }[] = [
      {
        path: "/api/v1/checkout/start",
        body: {
          workspaceId: account.workspaceId,
          planKey: "team",
          period: "monthly",
          method: "mobile_money",
        },
      },
      {
        path: "/api/v1/billing/trial",
        body: { workspaceId: account.workspaceId, planKey: "team" },
      },
      {
        path: "/api/v1/billing/cancel",
        body: { workspaceId: account.workspaceId, atPeriodEnd: true },
      },
      {
        path: "/api/v1/billing/change-plan",
        body: { workspaceId: account.workspaceId, planKey: "developer" },
      },
    ];
    for (const call of requests) {
      const response = await h.request(call.path, {
        method: "POST",
        cookie: account.cookie,
        body: JSON.stringify(call.body),
      });
      expect(response.status, call.path).toBe(409);
      const body = await json<{ error: { code: string } }>(response);
      expect(body.error.code, call.path).toBe("paddle_managed");
    }

    const canonical = await h.services.billing.getSubscription("sub_paddle_guard");
    expect(canonical?.state).toBe("ACTIVE");
    expect(canonical?.cancelAtPeriodEnd).toBe(false);
    expect(canonical?.pendingPlanKey).toBeNull();
  });
});
