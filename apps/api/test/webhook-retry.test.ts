import type { SandboxProvider } from "@proofcore/adapter-payments";
import { type CheckoutService, WebhookProcessor } from "@proofcore/billing";
import { beforeEach, describe, expect, it } from "vitest";
import { bootstrap, type Harness } from "./harness.js";

/**
 * Retry of a failed payment webhook, against the real SQL store.
 *
 * The package-level test proves the orchestration on the in-memory store. This one
 * proves the statement the deployment actually runs: the claim is a conditional
 * `UPDATE … WHERE processing_state = 'FAILED_RETRYABLE'` followed by `INSERT OR
 * IGNORE`, so a redelivery finishes the work and two simultaneous redeliveries cannot
 * both process it.
 *
 * Limit, named on purpose: the `500` answer that asks the provider to redeliver comes
 * from `routes/webhooks.ts` and is not re-asserted here. The event is made to fail
 * through the checkout call, which is the same throw that route catches.
 */

async function failing(checkout: CheckoutService) {
  let failures = 0;
  return {
    async finalize(
      intentId: string,
      options: { source: "return" | "webhook" | "reconciliation" } = { source: "webhook" }
    ) {
      if (failures === 0) {
        failures += 1;
        throw new Error("SQLITE_BUSY: database is locked");
      }
      return checkout.finalize(intentId, options);
    },
  } as unknown as CheckoutService;
}

describe("payment webhook retry (SQL store)", () => {
  let h: Harness;
  beforeEach(async () => {
    h = await bootstrap();
  });

  async function paidIntent() {
    const owner = await h.signUp(`retry.${Date.now()}@example.test`);
    const started = await h.services.checkout.start({
      workspaceId: owner.workspaceId,
      planKey: "developer",
      period: "monthly",
      currency: "USD",
      customer: { email: `retry.${Date.now()}@example.test`, name: "Grace Hopper" },
      provider: "sandbox",
    });
    const provider = h.services.provider as SandboxProvider;
    provider.settle(started.providerReference, "success");
    return { workspaceId: owner.workspaceId, started, provider };
  }

  it("reclaims a FAILED_RETRYABLE row so the credit lands once", async () => {
    const { workspaceId, started, provider } = await paidIntent();
    const webhooks = new WebhookProcessor(
      h.services.billing,
      provider,
      await failing(h.services.checkout),
      h.services.clock
    );
    const signed = await provider.signWebhook("payment.success", {
      id: started.providerReference,
      status: "SUCCESS",
    });

    await expect(webhooks.handle({ body: signed.body, headers: signed.headers })).rejects.toThrow();
    const stuck = await h.services.billing.listWebhooks(10);
    expect(stuck).toHaveLength(1);
    expect(stuck[0]?.processingState).toBe("FAILED_RETRYABLE");
    expect(stuck[0]?.error).toMatch(/SQLITE_BUSY/);
    expect(await h.services.billing.listInvoices(workspaceId)).toHaveLength(0);

    const retried = await webhooks.handle({ body: signed.body, headers: signed.headers });
    expect(retried.status).toBe(200);
    expect(retried.body.result).toBe("credited");
    expect(await h.services.billing.listInvoices(workspaceId)).toHaveLength(1);

    const settled = await h.services.billing.listWebhooks(10);
    expect(settled).toHaveLength(1);
    expect(settled[0]?.processingState).toBe("PROCESSED");
    expect(settled[0]?.error).toBeUndefined();
  });

  it("lets only one of two simultaneous redeliveries claim the row", async () => {
    const { workspaceId, started, provider } = await paidIntent();
    const webhooks = new WebhookProcessor(
      h.services.billing,
      provider,
      await failing(h.services.checkout),
      h.services.clock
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
    expect(results.filter((entry) => entry.body.result === "credited")).toHaveLength(1);
    expect(results.filter((entry) => entry.body.duplicate === true)).toHaveLength(1);
    expect(await h.services.billing.listInvoices(workspaceId)).toHaveLength(1);
  });
});
