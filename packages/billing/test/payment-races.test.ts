import {
  type CheckoutResult,
  type PaymentProvider,
  PaymentProviderError,
  SandboxProvider,
} from "@proofcore/adapter-payments";
import { FixedClock } from "@proofcore/core";
import { describe, expect, it } from "vitest";
import { CheckoutService, MemoryBillingStore, WebhookProcessor } from "../src/index.js";

/**
 * Money that arrives in the wrong order, twice, or after a refusal.
 *
 * Each case below cost a payer something before it was fixed: a lost month, days already
 * paid, or a payment taken with no plan given.
 */
const WORKSPACE = "ws_races";
const DAY = 86_400_000;

function harness() {
  const store = new MemoryBillingStore();
  const provider = new SandboxProvider({ outcome: "pending" });
  const clock = new FixedClock("2026-03-01T10:00:00.000Z");
  const checkout = new CheckoutService(store, provider, () => new Date(clock.now()));
  const start = (extra: Partial<Parameters<CheckoutService["start"]>[0]> = {}) =>
    checkout.start({
      workspaceId: WORKSPACE,
      planKey: "developer",
      period: "monthly",
      currency: "USD",
      customer: { email: "awa@example.test", name: "Awa Sossou" },
      provider: "sandbox",
      ...extra,
    });
  const pay = async (reference: string, outcome: "success" | "declined" = "success") =>
    provider.settle(reference, outcome);
  const live = async () => {
    const found = await store.liveSubscription(WORKSPACE);
    if (!found) throw new Error("no subscription");
    return found;
  };
  /** Buy once, and move to `daysLeft` days before the end. */
  const subscribed = async (daysLeft: number) => {
    const first = await start();
    await pay(first.providerReference);
    await checkout.finalize(first.intentId);
    const subscription = await live();
    clock.advance(Date.parse(subscription.currentPeriodEnd) - clock.now() - daysLeft * DAY);
    return subscription;
  };
  return { store, provider, clock, checkout, start, pay, live, subscribed };
}

const monthAfter = (date: string) => {
  const next = new Date(date);
  next.setUTCMonth(next.getUTCMonth() + 1);
  return next.toISOString();
};

describe("one payment, one period", () => {
  it("credits once when the return page, the webhook and the sweep arrive together", async () => {
    const h = harness();
    const before = await h.subscribed(3);
    const renewal = await h.start({ existingSubscriptionId: before.id });
    await h.pay(renewal.providerReference);
    await Promise.all([
      h.checkout.finalize(renewal.intentId, { source: "return" }),
      h.checkout.finalize(renewal.intentId, { source: "webhook" }),
      h.checkout.finalize(renewal.intentId, { source: "reconciliation" }),
    ]);
    expect((await h.live()).currentPeriodEnd).toBe(monthAfter(before.currentPeriodEnd));
    expect(await h.store.listInvoices(WORKSPACE)).toHaveLength(2);
  });

  it("does not add a second period when a crash left the first half-written", async () => {
    const h = harness();
    const before = await h.subscribed(3);
    const renewal = await h.start({ existingSubscriptionId: before.id });
    await h.pay(renewal.providerReference);
    const save = h.store.saveIntent.bind(h.store);
    h.store.saveIntent = async (intent) => {
      if (intent.credited) throw new Error("process killed");
      return save(intent);
    };
    await expect(h.checkout.finalize(renewal.intentId)).rejects.toThrow("process killed");
    h.store.saveIntent = save;
    expect((await h.checkout.finalize(renewal.intentId)).outcome).toBe("credited");
    expect((await h.live()).currentPeriodEnd).toBe(monthAfter(before.currentPeriodEnd));
  });

  it("keeps both periods when two different payments settle at the same instant", async () => {
    const h = harness();
    const before = await h.subscribed(3);
    const monthly = await h.start({ existingSubscriptionId: before.id });
    const yearly = await h.start({ existingSubscriptionId: before.id, period: "yearly" });
    await h.pay(monthly.providerReference);
    await h.pay(yearly.providerReference);
    await Promise.all([
      h.checkout.finalize(monthly.intentId),
      h.checkout.finalize(yearly.intentId),
    ]);
    const end = new Date(monthAfter(before.currentPeriodEnd));
    end.setUTCFullYear(end.getUTCFullYear() + 1);
    expect((await h.live()).currentPeriodEnd).toBe(end.toISOString());
  });

  it("asks the provider once for everyone waiting on the same payment", async () => {
    const h = harness();
    const first = await h.start();
    let asked = 0;
    const verify = h.provider.verifyTransaction.bind(h.provider);
    h.provider.verifyTransaction = async (reference) => {
      asked += 1;
      await new Promise((resolve) => setTimeout(resolve, 5));
      return verify(reference);
    };
    await Promise.all(
      Array.from({ length: 50 }, () => h.checkout.finalize(first.intentId, { source: "return" }))
    );
    expect(asked).toBe(1);
  });

  it("asks again for a webhook that lands while an older question is still open", async () => {
    const h = harness();
    const first = await h.start();
    const verify = h.provider.verifyTransaction.bind(h.provider);
    let release = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let asked = 0;
    h.provider.verifyTransaction = async (reference) => {
      asked += 1;
      const answer = await verify(reference);
      if (asked === 1) await gate;
      return answer;
    };
    const page = h.checkout.finalize(first.intentId, { source: "return" });
    await new Promise((resolve) => setTimeout(resolve, 5));
    await h.pay(first.providerReference);
    const webhook = h.checkout.finalize(first.intentId, { source: "webhook" });
    release();
    expect((await page).outcome).toBe("still_pending");
    expect((await webhook).outcome).toBe("credited");
  });

  it("opens one payment for a double click", async () => {
    const h = harness();
    const [one, two] = await Promise.all([h.start(), h.start()]);
    expect(two.intentId).toBe(one.intentId);
    expect(await h.store.listIntents(WORKSPACE)).toHaveLength(1);
  });
});

describe("days already paid", () => {
  it("are kept when a renewal is declined and then paid", async () => {
    const h = harness();
    const before = await h.subscribed(6);
    const declined = await h.start({ existingSubscriptionId: before.id });
    await h.pay(declined.providerReference, "declined");
    expect((await h.checkout.finalize(declined.intentId)).outcome).toBe("failed");
    const again = await h.start({ existingSubscriptionId: before.id });
    expect(again.intentId).not.toBe(declined.intentId);
    await h.pay(again.providerReference);
    await h.checkout.finalize(again.intentId);
    expect((await h.live()).currentPeriodEnd).toBe(monthAfter(before.currentPeriodEnd));
  });

  it("survive a declined payment on a subscription that was already stopping", async () => {
    const h = harness();
    const before = await h.subscribed(6);
    const renewal = await h.start({ existingSubscriptionId: before.id });
    await h.store.saveSubscription({
      ...(await h.live()),
      state: "CANCEL_AT_PERIOD_END",
      cancelAtPeriodEnd: true,
    });
    await h.pay(renewal.providerReference, "declined");
    expect((await h.checkout.finalize(renewal.intentId)).outcome).toBe("failed");
    expect((await h.live()).state).toBe("CANCEL_AT_PERIOD_END");
  });
});

describe("a payment always gives what it bought", () => {
  it("even when the subscription was cancelled while the payer was paying", async () => {
    const h = harness();
    const first = await h.start();
    const pending = await h.live();
    await h.store.saveSubscription({ ...pending, state: "CANCELLED" });
    await h.pay(first.providerReference);
    expect((await h.checkout.finalize(first.intentId)).outcome).toBe("credited");
    expect((await h.live()).state).toBe("ACTIVE");
  });

  it("when a refused card is followed by mobile money in another currency", async () => {
    const h = harness();
    const provider = h.provider as unknown as PaymentProvider;
    const create = provider.createCheckout.bind(provider);
    const keys: string[] = [];
    let refuse = true;
    provider.createCheckout = async (input): Promise<CheckoutResult> => {
      keys.push(input.idempotencyKey);
      if (refuse) throw new PaymentProviderError("card refused", 422, "invalid_method", false);
      return create(input);
    };
    await expect(h.start({ currency: "USD" })).rejects.toThrow("card refused");
    refuse = false;
    const second = await h.start({ currency: "EUR" });
    await h.pay(second.providerReference);
    // Before: the row kept the USD price, and this answered "amount_mismatch".
    expect((await h.checkout.finalize(second.intentId)).outcome).toBe("credited");
    expect((await h.store.getIntent(second.intentId))?.currency).toBe("EUR");
    expect(new Set(keys).size).toBe(2);
  });

  it("reuses the key after a timeout, because the payment may exist", async () => {
    const h = harness();
    const provider = h.provider as unknown as PaymentProvider;
    const create = provider.createCheckout.bind(provider);
    const keys: string[] = [];
    provider.createCheckout = async (input) => {
      keys.push(input.idempotencyKey);
      if (keys.length === 1) throw new PaymentProviderError("timeout", 0, "network_error", true);
      return create(input);
    };
    await expect(h.start()).rejects.toThrow("timeout");
    await h.start();
    expect(keys[1]).toBe(keys[0]);
    expect(await h.store.listIntents(WORKSPACE)).toHaveLength(1);
  });
});

describe("one trial per workspace", () => {
  it("is still used up once the trial was paid for, then cancelled", async () => {
    const h = harness();
    const trial = {
      workspaceId: WORKSPACE,
      planKey: "developer",
      customer: { email: "awa@example.test", name: "Awa" },
      provider: "sandbox" as const,
    };
    const granted = await h.checkout.startTrial(trial);
    if (!granted) throw new Error("no trial");
    const paid = await h.start({ existingSubscriptionId: granted.id });
    await h.pay(paid.providerReference);
    await h.checkout.finalize(paid.intentId);
    await h.store.saveSubscription({ ...(await h.live()), state: "CANCELLED" });
    expect(await h.checkout.startTrial(trial)).toBeNull();
  });
});

describe("webhooks that are not payments", () => {
  it.each(["webhook.test", "settlement.success", "wallet_transfer.completed"])(
    "answers 200 to %s",
    async (type) => {
      const h = harness();
      const webhooks = new WebhookProcessor(h.store, h.provider, h.checkout);
      const signed = await h.provider.signWebhook(type as never, { id: "x1", status: "SUCCESS" });
      const outcome = await webhooks.handle({ body: signed.body, headers: signed.headers });
      expect(outcome.status).toBe(200);
      expect(outcome.body.result).toBe("ignored_event_type");
    }
  );

  it("takes back an event whose process died, and not one still being handled", async () => {
    const h = harness();
    const at = (time: string) => ({
      id: "w1",
      provider: "sandbox" as const,
      providerEventId: "e1",
      type: "payment.success",
      receivedAt: time,
      signatureValid: true,
      processingState: "RECEIVED" as const,
      bodyDigest: "d",
    });
    expect(await h.store.claimWebhook(at("2026-03-01T10:00:00.000Z"))).toBe(true);
    expect(await h.store.claimWebhook(at("2026-03-01T10:00:30.000Z"))).toBe(false);
    expect(await h.store.claimWebhook(at("2026-03-01T10:05:00.000Z"))).toBe(true);
  });
});
