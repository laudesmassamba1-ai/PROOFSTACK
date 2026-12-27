import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { requestPaymentSweep, sweepOpenPayments } from "../src/retention-sweep.js";
import { bootstrap, type Harness } from "./harness.js";

/** Many people paying at once, against a provider that allows 300 calls a minute. */
describe("a crowd of payers", () => {
  let h: Harness;
  let workspaceId: string;
  let cookie: string;
  beforeEach(async () => {
    h = await bootstrap();
    ({ workspaceId, cookie } = await h.signUp("crowd@example.test"));
  });

  async function openPayments(howMany: number, minutesAgo: (index: number) => number) {
    const { intentId } = await h.services.checkout.start({
      workspaceId,
      planKey: "developer",
      period: "monthly",
      currency: "USD",
      customer: { email: "crowd@example.test", name: "Awa" },
      provider: "sandbox",
    });
    const model = await h.services.billing.getIntent(intentId);
    if (!model) throw new Error("no intent");
    const ids: string[] = [];
    for (let index = 0; index < howMany; index += 1) {
      const id = `pi_${String(index).padStart(4, "0")}`;
      ids.push(id);
      await h.services.billing.saveIntent({
        ...model,
        id,
        idempotencyKey: `k_${id}`,
        providerReference: `ref_${id}`,
        createdAt: new Date(Date.now() - minutesAgo(index) * 60_000).toISOString(),
      });
    }
    return { ids, model };
  }

  it("reaches an old payment that many abandoned ones came after", async () => {
    const { ids } = await openPayments(180, (index) => 180 + index);
    const seen = new Set<string>();
    vi.spyOn(h.services.checkout, "finalize").mockImplementation(async (id) => {
      seen.add(id);
      return { outcome: "still_pending" } as never;
    });
    for (let pass = 0; pass < 4; pass += 1) await sweepOpenPayments(h.services);
    expect(ids.filter((id) => !seen.has(id))).toEqual([]);
  });

  it("checks the other payments when one cannot be read", async () => {
    await openPayments(3, (index) => 5 + index);
    const seen: string[] = [];
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.spyOn(h.services.checkout, "finalize").mockImplementation(async (id) => {
      seen.push(id);
      if (id === "pi_0000") throw new Error("unreadable");
      return { outcome: "still_pending" } as never;
    });
    await sweepOpenPayments(h.services);
    expect(seen).toEqual(["pi_0000", "pi_0001", "pi_0002"]);
  });

  it("shares one pass between unmatched webhooks that arrive together", async () => {
    await openPayments(5, (index) => 5 + index);
    const finalize = vi
      .spyOn(h.services.checkout, "finalize")
      .mockResolvedValue({ outcome: "still_pending" } as never);
    await requestPaymentSweep(h.services);
    for (let index = 0; index < 100; index += 1) void requestPaymentSweep(h.services);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(finalize).toHaveBeenCalledTimes(5);
  });

  it("keeps half of the provider's calls for webhooks while pages wait", async () => {
    const { ids } = await openPayments(12, () => 1);
    const finalize = vi
      .spyOn(h.services.checkout, "finalize")
      .mockResolvedValue({ outcome: "still_pending" } as never);
    const real = h.services.provider.getCapabilities();
    h.services.provider.getCapabilities = () => ({ ...real, provider: "saspay" });
    for (let round = 0; round < 10; round += 1) {
      for (const id of ids) {
        const page = await h.request(`/api/v1/checkout/${id}?workspaceId=${workspaceId}`, {
          cookie,
        });
        expect(page.status).toBe(200);
        expect(((await page.json()) as { state: string }).state).toBe("PENDING");
      }
    }
    expect(finalize).toHaveBeenCalledTimes(75);
  });
});

describe("nginx", () => {
  const read = (path: string) =>
    readFileSync(new URL(`../../../deploy/nginx/${path}`, import.meta.url), "utf8");
  const ops = read("snippets/proofcore-ops.conf");
  const block = (name: string) => ops.slice(ops.indexOf(name)).split("\n}")[0] ?? "";

  it("never counts payment webhooks or session reads as sign-in attempts", () => {
    expect(block("location ^~ /api/webhooks/")).toContain("zone=webhooks");
    expect(block("location = /api/auth/session")).toContain("zone=api");
    expect(block("location ~ ^/api/(?:auth")).toContain("zone=auth");
    expect(block("location ~ ^/api/(?:auth")).not.toMatch(/\|webhooks\)/);
    expect(read("nginx.conf")).toContain("limit_req_status 429;");
  });
});
