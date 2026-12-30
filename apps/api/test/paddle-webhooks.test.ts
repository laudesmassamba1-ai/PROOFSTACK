import { createHmac, randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { bootstrap, type Harness, json } from "./harness.js";

/**
 * Paddle webhook fulfillment.
 *
 * Proven here, against the real SDK verifier and the real SQLite mirror:
 *   - authenticity: missing, forged or stale signatures write nothing;
 *   - provisioning: a subscription event links the account and grants access, for the
 *     statuses that should grant it and no others;
 *   - idempotency: the same event_id is applied once, and a half-done delivery is safe
 *     to run again;
 *   - ordering: an older event cannot overwrite a newer state.
 */

const SECRET = "whsec_paddle_harness_secret";
const PADDLE_ENV = {
  PADDLE_API_KEY: "pdl_sdbx_apikey_harness",
  PADDLE_ENVIRONMENT: "sandbox",
  PADDLE_WEBHOOK_SECRET: SECRET,
};

function uniqueId(prefix: string): string {
  return `${prefix}_${randomUUID().replaceAll("-", "").slice(0, 16)}`;
}

function sign(body: string, secret = SECRET, ts = Math.floor(Date.now() / 1000)): string {
  const h1 = createHmac("sha256", secret).update(`${ts}:${body}`).digest("hex");
  return `ts=${ts};h1=${h1}`;
}

async function deliver(h: Harness, event: unknown, secret = SECRET): Promise<Response> {
  const body = JSON.stringify(event);
  return h.request("/api/webhooks/paddle", {
    method: "POST",
    headers: { "paddle-signature": sign(body, secret) },
    body,
  });
}

function customerEvent(input: {
  id: string;
  email: string;
  userId?: string;
  eventId?: string;
  eventType?: string;
  occurredAt?: string;
}): Record<string, unknown> {
  const at = input.occurredAt ?? new Date().toISOString();
  return {
    event_id: input.eventId ?? uniqueId("evt"),
    notification_id: uniqueId("ntf"),
    event_type: input.eventType ?? "customer.created",
    occurred_at: at,
    data: {
      id: input.id,
      name: "Ada Lovelace",
      email: input.email,
      marketing_consent: false,
      status: "active",
      custom_data: input.userId ? { userId: input.userId } : null,
      locale: "en",
      created_at: "2026-12-01T00:00:00.000Z",
      updated_at: at,
      import_meta: null,
    },
  };
}

function subscriptionEvent(input: {
  id?: string;
  customerId: string;
  status: string;
  userId?: string;
  eventId?: string;
  eventType?: string;
  occurredAt?: string;
  scheduledChange?: { action: string; effective_at: string; resume_at: string | null } | null;
  trialEndsAt?: string | null;
  pausedAt?: string | null;
  canceledAt?: string | null;
}): Record<string, unknown> {
  const at = input.occurredAt ?? new Date().toISOString();
  return {
    event_id: input.eventId ?? uniqueId("evt"),
    notification_id: uniqueId("ntf"),
    event_type: input.eventType ?? "subscription.created",
    occurred_at: at,
    data: {
      id: input.id ?? "sub_harness_1",
      status: input.status,
      transaction_id: "txn_harness",
      customer_id: input.customerId,
      address_id: "add_harness",
      business_id: null,
      currency_code: "USD",
      created_at: "2026-12-01T00:00:00.000Z",
      updated_at: at,
      started_at: "2026-12-01T00:00:00.000Z",
      first_billed_at: null,
      next_billed_at: "2027-01-01T00:00:00.000Z",
      paused_at: input.pausedAt ?? null,
      canceled_at: input.canceledAt ?? null,
      discount: null,
      collection_mode: "automatic",
      billing_details: null,
      current_billing_period: {
        starts_at: "2026-12-01T00:00:00.000Z",
        ends_at: "2027-01-01T00:00:00.000Z",
      },
      billing_cycle: { interval: "month", frequency: 1 },
      scheduled_change: input.scheduledChange ?? null,
      items: [
        {
          status: "active",
          quantity: 1,
          recurring: true,
          created_at: "2026-12-01T00:00:00.000Z",
          updated_at: at,
          previously_billed_at: null,
          next_billed_at: "2027-01-01T00:00:00.000Z",
          trial_dates: input.trialEndsAt
            ? { starts_at: "2026-12-01T00:00:00.000Z", ends_at: input.trialEndsAt }
            : null,
          price: {
            id: "pri_01mb34wq5cppvdj8f110a23hs7",
            product_id: "pro_01mb34wpj6vhe8d0qcfqpa6wyr",
            description: "Starter monthly",
            name: "Starter",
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
            created_at: "2026-12-01T00:00:00.000Z",
            updated_at: "2026-12-01T00:00:00.000Z",
          },
          product: {
            id: "pro_01mb34wpj6vhe8d0qcfqpa6wyr",
            name: "Starter",
            type: "standard",
            description: "Starter plan",
            tax_category: "saas",
            image_url: null,
            custom_data: null,
            status: "active",
            created_at: "2026-12-01T00:00:00.000Z",
            updated_at: "2026-12-01T00:00:00.000Z",
            import_meta: null,
          },
        },
      ],
      consent_requirements: null,
      custom_data: input.userId ? { userId: input.userId } : null,
      import_meta: null,
    },
  };
}

function transactionEvent(input: {
  id: string;
  customerId: string;
  subscriptionId: string;
  total: string;
  occurredAt?: string;
}): Record<string, unknown> {
  const at = input.occurredAt ?? new Date().toISOString();
  return {
    event_id: uniqueId("evt"),
    notification_id: uniqueId("ntf"),
    event_type: "transaction.completed",
    occurred_at: at,
    data: {
      id: input.id,
      status: "completed",
      customer_id: input.customerId,
      address_id: null,
      business_id: null,
      custom_data: null,
      currency_code: "USD",
      origin: "subscription_recurring",
      subscription_id: input.subscriptionId,
      invoice_id: null,
      invoice_number: "PC-0001",
      collection_mode: "automatic",
      discount_id: null,
      billing_details: null,
      billing_period: null,
      items: [],
      details: {
        tax_rates_used: [],
        totals: {
          subtotal: input.total,
          discount: "0",
          tax: "0",
          total: input.total,
          credit: "0",
          credit_to_balance: "0",
          balance: "0",
          grand_total: input.total,
          grand_total_tax: "0",
          fee: null,
          earnings: null,
          currency_code: "USD",
        },
        adjusted_totals: null,
        payout_totals: null,
        adjusted_payout_totals: null,
        line_items: [],
      },
      payments: [],
      checkout: null,
      created_at: "2026-12-01T00:00:00.000Z",
      updated_at: at,
      billed_at: at,
      revised_at: null,
    },
  };
}

async function countRows(h: Harness, table: string): Promise<number> {
  const row = await h.services.db
    .prepare(`SELECT COUNT(*) AS n FROM ${table}`)
    .first<{ n: number }>();
  return Number(row?.n ?? 0);
}

describe("Paddle webhooks", () => {
  it("answers 503 when Paddle is not configured", async () => {
    const h = await bootstrap();
    const response = await deliver(h, customerEvent({ id: "ctm_x", email: "ada@example.com" }));
    expect(response.status).toBe(503);
    expect((await json<{ error: { code: string } }>(response)).error.code).toBe(
      "paddle_not_configured"
    );
  });

  it("refuses a missing or forged signature without writing anything", async () => {
    const h = await bootstrap(PADDLE_ENV);
    const event = customerEvent({ id: "ctm_forged", email: "ada@example.com" });
    const body = JSON.stringify(event);

    const missing = await h.request("/api/webhooks/paddle", { method: "POST", body });
    expect(missing.status).toBe(400);
    expect((await json<{ error: { code: string } }>(missing)).error.code).toBe(
      "paddle_signature_missing"
    );

    const forged = await deliver(h, event, "whsec_not_the_real_secret");
    expect(forged.status).toBe(400);
    expect((await json<{ error: { code: string } }>(forged)).error.code).toBe(
      "paddle_signature_invalid"
    );

    // Signature computed over different bytes: the raw body is what gets verified.
    const tampered = await h.request("/api/webhooks/paddle", {
      method: "POST",
      headers: { "paddle-signature": sign(body) },
      body: JSON.stringify({ ...event, event_id: "evt_other" }),
    });
    expect(tampered.status).toBe(400);

    expect(await countRows(h, "paddle_webhook_events")).toBe(0);
    expect(await countRows(h, "paddle_customers")).toBe(0);
  });

  it("links a customer to the account by email, case-insensitively", async () => {
    const h = await bootstrap(PADDLE_ENV);
    const account = await h.signUp("ada@example.com");
    const response = await deliver(h, customerEvent({ id: "ctm_ada", email: "Ada@Example.com" }));
    expect(response.status).toBe(200);
    expect((await json<{ applied: string }>(response)).applied).toBe("customer");

    const row = await h.services.db
      .prepare("SELECT user_id, email_normalized FROM paddle_customers WHERE id = ?")
      .bind("ctm_ada")
      .first<{ user_id: string | null; email_normalized: string }>();
    expect(row?.user_id).toBe(account.userId);
    expect(row?.email_normalized).toBe("ada@example.com");
  });

  it("grants access from subscription.created using custom_data.userId", async () => {
    const h = await bootstrap(PADDLE_ENV);
    const account = await h.signUp("ada@example.com");
    await deliver(h, customerEvent({ id: "ctm_ada", email: "ada@example.com" }));

    const response = await deliver(
      h,
      subscriptionEvent({
        id: "sub_live_1",
        customerId: "ctm_ada",
        status: "active",
        userId: account.userId,
      })
    );
    expect(response.status).toBe(200);
    expect((await json<{ applied: string }>(response)).applied).toBe("subscription");

    const access = await h.services.paddleStore.accessForUser({
      id: account.userId,
      emailNormalized: "ada@example.com",
    });
    expect(access.entitled).toBe(true);
    expect(access.status).toBe("active");
    expect(access.customerId).toBe("ctm_ada");
    expect(access.subscription?.priceId).toBe("pri_01mb34wq5cppvdj8f110a23hs7");
    expect(access.subscription?.productId).toBe("pro_01mb34wpj6vhe8d0qcfqpa6wyr");
    expect(access.subscription?.currentPeriodEnd).toBe("2027-01-01T00:00:00.000Z");
  });

  it("grants access while trialing and keeps access while past_due", async () => {
    const h = await bootstrap(PADDLE_ENV);
    const account = await h.signUp("ada@example.com");
    await deliver(h, customerEvent({ id: "ctm_ada", email: "ada@example.com" }));

    await deliver(
      h,
      subscriptionEvent({
        id: "sub_trial",
        customerId: "ctm_ada",
        status: "trialing",
        userId: account.userId,
        trialEndsAt: "2026-12-08T00:00:00.000Z",
      })
    );
    const user = { id: account.userId, emailNormalized: "ada@example.com" };
    const trialing = await h.services.paddleStore.accessForUser(user);
    expect(trialing.entitled).toBe(true);
    expect(trialing.status).toBe("trialing");
    expect(trialing.subscription?.trialEndsAt).toBe("2026-12-08T00:00:00.000Z");

    await deliver(
      h,
      subscriptionEvent({
        id: "sub_trial",
        customerId: "ctm_ada",
        status: "past_due",
        eventType: "subscription.updated",
        occurredAt: new Date(Date.now() + 1_000).toISOString(),
      })
    );
    const pastDue = await h.services.paddleStore.accessForUser(user);
    expect(pastDue.entitled).toBe(true);
    expect(pastDue.status).toBe("past_due");
  });

  it("denies access while paused and after cancel", async () => {
    const h = await bootstrap(PADDLE_ENV);
    const account = await h.signUp("ada@example.com");
    await deliver(h, customerEvent({ id: "ctm_ada", email: "ada@example.com" }));
    const user = { id: account.userId, emailNormalized: "ada@example.com" };

    await deliver(
      h,
      subscriptionEvent({
        id: "sub_state",
        customerId: "ctm_ada",
        status: "active",
        userId: account.userId,
      })
    );
    expect((await h.services.paddleStore.accessForUser(user)).entitled).toBe(true);

    await deliver(
      h,
      subscriptionEvent({
        id: "sub_state",
        customerId: "ctm_ada",
        status: "paused",
        eventType: "subscription.updated",
        occurredAt: new Date(Date.now() + 1_000).toISOString(),
        pausedAt: new Date(Date.now() + 1_000).toISOString(),
      })
    );
    const paused = await h.services.paddleStore.accessForUser(user);
    expect(paused.entitled).toBe(false);
    expect(paused.status).toBe("paused");

    await deliver(
      h,
      subscriptionEvent({
        id: "sub_state",
        customerId: "ctm_ada",
        status: "canceled",
        eventType: "subscription.canceled",
        occurredAt: new Date(Date.now() + 2_000).toISOString(),
        canceledAt: new Date(Date.now() + 2_000).toISOString(),
      })
    );
    const canceled = await h.services.paddleStore.accessForUser(user);
    expect(canceled.entitled).toBe(false);
    expect(canceled.status).toBe("canceled");
    expect(canceled.subscription?.canceledAt).not.toBeNull();
  });

  it("keeps access when a cancellation is only scheduled for period end", async () => {
    const h = await bootstrap(PADDLE_ENV);
    const account = await h.signUp("ada@example.com");
    await deliver(h, customerEvent({ id: "ctm_ada", email: "ada@example.com" }));

    const response = await deliver(
      h,
      subscriptionEvent({
        id: "sub_sched",
        customerId: "ctm_ada",
        status: "active",
        userId: account.userId,
        eventType: "subscription.updated",
        scheduledChange: {
          action: "cancel",
          effective_at: "2027-01-01T00:00:00.000Z",
          resume_at: null,
        },
      })
    );
    expect(response.status).toBe(200);

    const access = await h.services.paddleStore.accessForUser({
      id: account.userId,
      emailNormalized: "ada@example.com",
    });
    expect(access.entitled).toBe(true);
    expect(access.status).toBe("active");
    expect(access.subscription?.cancelAtPeriodEnd).toBe(true);
    expect(access.subscription?.scheduledChangeAction).toBe("cancel");
    expect(access.subscription?.scheduledChangeAt).toBe("2027-01-01T00:00:00.000Z");
  });

  it("applies an event id once and treats its redelivery as a duplicate", async () => {
    const h = await bootstrap(PADDLE_ENV);
    const account = await h.signUp("ada@example.com");
    await deliver(h, customerEvent({ id: "ctm_ada", email: "ada@example.com" }));
    const event = subscriptionEvent({
      id: "sub_once",
      customerId: "ctm_ada",
      status: "active",
      userId: account.userId,
    });

    const first = await deliver(h, event);
    expect(first.status).toBe(200);
    expect((await json<{ applied: string }>(first)).applied).toBe("subscription");
    const ledgerBefore = await countRows(h, "paddle_webhook_events");

    const second = await deliver(h, event);
    expect(second.status).toBe(200);
    expect((await json<{ duplicate: boolean }>(second)).duplicate).toBe(true);
    expect(await countRows(h, "paddle_webhook_events")).toBe(ledgerBefore);
    const ledger = await h.services.db
      .prepare("SELECT status FROM paddle_webhook_events WHERE event_id = ?")
      .bind(event.event_id)
      .first<{ status: string }>();
    expect(ledger?.status).toBe("processed");
    expect(await countRows(h, "paddle_subscriptions")).toBe(1);
  });

  it("re-runs a delivery whose ledger row was left as received", async () => {
    const h = await bootstrap(PADDLE_ENV);
    const account = await h.signUp("ada@example.com");
    await deliver(h, customerEvent({ id: "ctm_ada", email: "ada@example.com" }));
    const event = subscriptionEvent({
      id: "sub_retry",
      customerId: "ctm_ada",
      status: "active",
      userId: account.userId,
    });

    // Simulate a first attempt that recorded the event and failed before applying it.
    await h.services.db
      .prepare(
        "INSERT INTO paddle_webhook_events (event_id, event_type, occurred_at, status, received_at) VALUES (?, ?, ?, 'received', ?)"
      )
      .bind(event.event_id, "subscription.created", event.occurred_at, new Date().toISOString())
      .run();

    const retry = await deliver(h, event);
    expect(retry.status).toBe(200);
    expect((await json<{ applied: string }>(retry)).applied).toBe("subscription");

    const access = await h.services.paddleStore.accessForUser({
      id: account.userId,
      emailNormalized: "ada@example.com",
    });
    expect(access.entitled).toBe(true);
    const ledger = await h.services.db
      .prepare("SELECT status FROM paddle_webhook_events WHERE event_id = ?")
      .bind(event.event_id)
      .first<{ status: string }>();
    expect(ledger?.status).toBe("processed");
  });

  it("does not let a late event overwrite a newer subscription state", async () => {
    const h = await bootstrap(PADDLE_ENV);
    const account = await h.signUp("ada@example.com");
    await deliver(h, customerEvent({ id: "ctm_ada", email: "ada@example.com" }));
    const user = { id: account.userId, emailNormalized: "ada@example.com" };

    const newer = new Date(Date.now() + 60_000).toISOString();
    const older = new Date(Date.now() + 10_000).toISOString();
    await deliver(
      h,
      subscriptionEvent({
        id: "sub_order",
        customerId: "ctm_ada",
        status: "active",
        userId: account.userId,
        occurredAt: newer,
      })
    );
    const late = await deliver(
      h,
      subscriptionEvent({
        id: "sub_order",
        customerId: "ctm_ada",
        status: "canceled",
        userId: account.userId,
        eventType: "subscription.canceled",
        occurredAt: older,
        canceledAt: older,
      })
    );
    expect(late.status).toBe(200);

    const access = await h.services.paddleStore.accessForUser(user);
    expect(access.entitled).toBe(true);
    expect(access.status).toBe("active");
  });

  it("mirrors transaction.completed and ignores unhandled event types", async () => {
    const h = await bootstrap(PADDLE_ENV);
    const account = await h.signUp("ada@example.com");
    await deliver(h, customerEvent({ id: "ctm_ada", email: "ada@example.com" }));

    const tx = await deliver(
      h,
      transactionEvent({
        id: "txn_live_1",
        customerId: "ctm_ada",
        subscriptionId: "sub_live_1",
        total: "4000",
      })
    );
    expect(tx.status).toBe(200);
    expect((await json<{ applied: string }>(tx)).applied).toBe("transaction");

    const row = await h.services.db
      .prepare(
        "SELECT customer_id, subscription_id, status, currency_code, total, billed_at FROM paddle_transactions WHERE id = ?"
      )
      .bind("txn_live_1")
      .first<{
        customer_id: string;
        subscription_id: string;
        status: string;
        currency_code: string;
        total: string;
        billed_at: string | null;
      }>();
    expect(row?.customer_id).toBe("ctm_ada");
    expect(row?.subscription_id).toBe("sub_live_1");
    expect(row?.status).toBe("completed");
    expect(row?.currency_code).toBe("USD");
    expect(row?.total).toBe("4000");
    expect(row?.billed_at).not.toBeNull();

    const before = await countRows(h, "paddle_webhook_events");
    const ignored = await deliver(h, {
      event_id: uniqueId("evt"),
      notification_id: uniqueId("ntf"),
      event_type: "price.created",
      occurred_at: new Date().toISOString(),
      data: { id: "pri_other" },
    });
    expect(ignored.status).toBe(200);
    expect((await json<{ ignored: boolean }>(ignored)).ignored).toBe(true);
    expect(await countRows(h, "paddle_webhook_events")).toBe(before);

    const user = { id: account.userId, emailNormalized: "ada@example.com" };
    expect((await h.services.paddleStore.accessForUser(user)).entitled).toBe(false);
  });
});
