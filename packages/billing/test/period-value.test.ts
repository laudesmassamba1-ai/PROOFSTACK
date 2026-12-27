import { SandboxProvider } from "@proofcore/adapter-payments";
import { FixedClock } from "@proofcore/core";
import { describe, expect, it } from "vitest";
import {
  assertSubscriptionTransition,
  CheckoutService,
  MemoryBillingStore,
  resolveEntitlements,
} from "../src/index.js";

/** What a customer paid for is never shortened, blocked or taken back. */

const WORKSPACE = "ws_value";
const customer = { email: "ada@example.com", name: "Ada Lovelace" };

function harness(start = "2026-03-01T10:00:00.000Z") {
  const store = new MemoryBillingStore();
  const provider = new SandboxProvider({ outcome: "pending" });
  const clock = new FixedClock(start);
  const checkout = new CheckoutService(store, provider, () => new Date(clock.now()));
  const buy = async (planKey: string, period: "monthly" | "yearly" = "monthly") => {
    const current = await store.liveSubscription(WORKSPACE);
    const started = await checkout.start({
      workspaceId: WORKSPACE,
      planKey,
      period,
      currency: "USD",
      customer,
      provider: "sandbox",
      ...(current ? { existingSubscriptionId: current.id } : {}),
    });
    // A reused attempt that was already paid has nothing left to settle.
    if (started.state === "PENDING") provider.settle(started.providerReference, "success");
    return { started, result: await checkout.finalize(started.intentId, { source: "return" }) };
  };
  const access = () => resolveEntitlements(store, WORKSPACE, new Date(clock.now()));
  return { store, provider, clock, checkout, buy, access };
}

describe("a period that was paid for", () => {
  it("can be bought again after an immediate cancellation in the same month", async () => {
    const { store, buy, access } = harness();
    const first = await buy("developer");
    const live = await store.liveSubscription(WORKSPACE);
    if (!live) throw new Error("no subscription");
    await store.saveSubscription({ ...live, state: "CANCELLED" });
    expect((await access()).entitled).toBe(false);

    const second = await buy("developer");
    expect(second.started.intentId).not.toBe(first.started.intentId);
    expect(second.result.outcome).toBe("credited");
    expect((await access()).entitled).toBe(true);
  });

  it("can be bought again after switching to another plan and back", async () => {
    const { store, buy, access } = harness();
    const cancel = async () => {
      const live = await store.liveSubscription(WORKSPACE);
      if (live) await store.saveSubscription({ ...live, state: "CANCELLED" });
    };
    await buy("team");
    await cancel();
    await buy("developer");
    await buy("team");
    expect((await access()).planKey).toBe("team");
    expect(await store.listInvoices(WORKSPACE)).toHaveLength(3);
  });

  it("ends on the last day of a short month, not in the month after", async () => {
    const { buy } = harness("2026-01-31T10:00:00.000Z");
    const { result } = await buy("developer");
    expect(result.subscription?.currentPeriodEnd).toBe("2026-02-28T10:00:00.000Z");
  });

  it("is not lost when a smaller plan is paid before it ends", async () => {
    const { clock, buy, access } = harness();
    await buy("team", "yearly");
    clock.advance(10 * 86_400_000);
    await expect(buy("starter")).rejects.toMatchObject({ code: "downgrade_before_period_end" });
    expect((await access()).planKey).toBe("team");
  });

  it("is lengthened, not replaced, by a smaller payment that was already open", async () => {
    const { store, provider, checkout, buy, access } = harness();
    const small = await checkout.start({
      workspaceId: WORKSPACE,
      planKey: "starter",
      period: "monthly",
      currency: "USD",
      customer,
      provider: "sandbox",
    });
    await buy("team");
    const before = await access();
    provider.settle(small.providerReference, "success");
    expect((await checkout.finalize(small.intentId)).outcome).toBe("credited");
    const after = await access();
    expect(after.planKey).toBe("team");
    const gained = Date.parse(after.periodEnd) - Date.parse(before.periodEnd);
    expect(gained).toBeGreaterThan(86_400_000);
    // Less than a whole month: a starter payment must not buy a month of Team.
    expect(gained).toBeLessThan(28 * 86_400_000);
    expect(await store.listInvoices(WORKSPACE)).toHaveLength(2);
  });
});

describe("a cancellation", () => {
  it.each([
    ["ACTIVE", "CANCELLED"],
    ["PAST_DUE", "CANCEL_AT_PERIOD_END"],
    ["GRACE_PERIOD", "CANCEL_AT_PERIOD_END"],
  ] as const)("is accepted from %s to %s", (from, to) => {
    expect(() => assertSubscriptionTransition(from, to)).not.toThrow();
  });
});
