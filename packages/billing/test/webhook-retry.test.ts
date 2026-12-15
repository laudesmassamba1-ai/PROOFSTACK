import { SandboxProvider } from "@proofcore/adapter-payments";
import { FixedClock } from "@proofcore/core";
import { describe, expect, it } from "vitest";
import {
  CheckoutService,
  MemoryBillingStore,
  type Subscription,
  WebhookProcessor,
} from "../src/index.js";

/**
 * A delivery that failed must be able to finish on the next delivery.
 *
 * The bug this file pins down: a processing failure set the event to `FAILED_RETRYABLE`
 * and answered 500 so the provider would deliver it again — but the next delivery was
 * refused as a duplicate and answered 200 `already_processed` without doing the work.
 * The payment stayed half-done, silently, and no reconciliation call existed to catch it.
 *
 * The property that must hold: `FAILED_RETRYABLE` is claimable again by the same event
 * id, and a second concurrent delivery cannot claim the same row twice.
 */

const WORKSPACE = "ws_retry_1";
const customer = { email: "grace@example.com", name: "Grace Hopper" };

/** The real billing stack, with only `finalize` made to fail once. */
async function harness() {
  const store = new MemoryBillingStore();
  const provider = new SandboxProvider({ outcome: "pending" });
  const clock = new FixedClock("2026-03-01T10:00:00.000Z");
  const checkout = new CheckoutService(store, provider, () => new Date(clock.now()));

  const started = await checkout.start({
    workspaceId: WORKSPACE,
    planKey: "developer",
    period: "monthly",
    currency: "USD",
    customer,
    provider: "sandbox",
  });
  provider.settle(started.providerReference, "success");

  return { store, provider, clock, checkout, started };
}

/** A checkout whose first `finalize` throws the way a busy database does. */
function flaky(checkout: CheckoutService) {
  let failures = 0;
  const wrapper = {
    async finalize(
      intentId: string,
      options?: { source: "return" | "webhook" | "reconciliation" }
    ) {
      if (failures === 0) {
        failures += 1;
        throw new Error("SQLITE_BUSY: database is locked");
      }
      return checkout.finalize(intentId, options ?? { source: "webhook" });
    },
  };
  return wrapper as unknown as CheckoutService;
}

describe("webhook retry", () => {
  it("lets the provider's redelivery finish the credit a failed attempt started", async () => {
    const { store, provider, clock, checkout, started } = await harness();
    const webhooks = new WebhookProcessor(
      store,
      provider,
      flaky(checkout),
      () => new Date(clock.now())
    );
    const signed = await provider.signWebhook("payment.success", {
      id: started.providerReference,
      status: "SUCCESS",
    });

    // First delivery: recorded, then the processing fails and the route answers 500.
    await expect(webhooks.handle({ body: signed.body, headers: signed.headers })).rejects.toThrow();
    const stuck = await store.listWebhooks(10);
    expect(stuck).toHaveLength(1);
    expect(stuck[0]?.processingState).toBe("FAILED_RETRYABLE");
    expect(await store.listInvoices(WORKSPACE)).toHaveLength(0);

    // Second delivery, same event id: it must be claimed again and do the work.
    const retried = await webhooks.handle({ body: signed.body, headers: signed.headers });
    expect(retried.status).toBe(200);
    expect(retried.body.result).toBe("credited");
    expect(retried.body.duplicate).toBeUndefined();
    expect(await store.listInvoices(WORKSPACE)).toHaveLength(1);
    expect((await store.listWebhooks(10))[0]?.processingState).toBe("PROCESSED");

    // Third delivery: the event is settled, so it is a duplicate with no side effect.
    const third = await webhooks.handle({ body: signed.body, headers: signed.headers });
    expect(third.status).toBe(200);
    expect(third.body.duplicate).toBe(true);
    expect(await store.listInvoices(WORKSPACE)).toHaveLength(1);
  });

  it("gives a reclaimed event to exactly one of two simultaneous redeliveries", async () => {
    const { store, provider, clock, checkout, started } = await harness();
    const webhooks = new WebhookProcessor(
      store,
      provider,
      flaky(checkout),
      () => new Date(clock.now())
    );
    const signed = await provider.signWebhook("payment.success", {
      id: started.providerReference,
      status: "SUCCESS",
    });

    await expect(webhooks.handle({ body: signed.body, headers: signed.headers })).rejects.toThrow();

    const results = await Promise.all([
      webhooks.handle({ body: signed.body, headers: signed.headers }),
      webhooks.handle({ body: signed.body, headers: signed.headers }),
    ]);
    const credited = results.filter((entry) => entry.body.result === "credited");
    const duplicates = results.filter((entry) => entry.body.duplicate === true);
    expect(credited).toHaveLength(1);
    expect(duplicates).toHaveLength(1);
    expect(await store.listInvoices(WORKSPACE)).toHaveLength(1);
  });

  it("never retries an event that was already refused", async () => {
    const { store, provider, clock, checkout } = await harness();
    const webhooks = new WebhookProcessor(store, provider, checkout, () => new Date(clock.now()));

    // A reference with no payment intent is refused once (404), not retried forever.
    const orphan = await provider.signWebhook("payment.success", {
      id: "txn_unknown",
      status: "SUCCESS",
    });
    const first = await webhooks.handle({ body: orphan.body, headers: orphan.headers });
    expect(first.status).toBe(404);
    expect((await store.listWebhooks(10))[0]?.processingState).toBe("REJECTED");

    const second = await webhooks.handle({ body: orphan.body, headers: orphan.headers });
    expect(second.status).toBe(200);
    expect(second.body.duplicate).toBe(true);
    // The rejection is not reclaimed: only FAILED_RETRYABLE may be picked up again.
    expect((await store.listWebhooks(10))[0]?.processingState).toBe("REJECTED");
  });

  it("keeps the free entitlement set unchanged while the retry is pending", async () => {
    const { store, provider, clock, checkout, started } = await harness();
    const webhooks = new WebhookProcessor(
      store,
      provider,
      flaky(checkout),
      () => new Date(clock.now())
    );
    const signed = await provider.signWebhook("payment.success", {
      id: started.providerReference,
      status: "SUCCESS",
    });
    await expect(webhooks.handle({ body: signed.body, headers: signed.headers })).rejects.toThrow();

    const subscriptions = await store.listSubscriptions(WORKSPACE);
    const live = subscriptions.at(-1) as Subscription | undefined;
    // The plan was paid for but not credited: no ACTIVE subscription is invented.
    expect(live?.state).not.toBe("ACTIVE");
  });
});
