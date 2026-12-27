import { SALES_TERMS_VERSION } from "@proofcore/contracts";
import { describe, expect, it } from "vitest";
import { isValidWebhookUrl } from "../src/outbound.js";
import { bootstrap } from "./harness.js";

/** What the billing routes owe a customer who cancels, comes back, or changes plan. */
async function customer() {
  const h = await bootstrap();
  const signed = await h.request("/api/auth/sign-up/email", {
    method: "POST",
    body: JSON.stringify({
      email: "buyer@example.com",
      password: "correct horse battery",
      name: "Awa",
      workspace: "Boutique",
    }),
  });
  expect(signed.status).toBe(201);
  const cookie = signed.headers.get("set-cookie")?.split(";")[0] ?? "";
  const { workspace } = (await signed.json()) as { workspace: { id: string } };
  const start = (extra: Record<string, unknown> = {}) =>
    h.request("/api/v1/checkout/start", {
      method: "POST",
      cookie,
      body: JSON.stringify({
        workspaceId: workspace.id,
        planKey: "developer",
        period: "monthly",
        currency: "USD",
        method: "card",
        acceptedTerms: SALES_TERMS_VERSION,
        ...extra,
      }),
    });
  const buy = async (planKey: string) => {
    const response = await start({ planKey });
    expect(response.status).toBe(201);
    const { intent } = (await response.json()) as { intent: { id: string } };
    const settled = await h.request(
      `/api/v1/checkout/${intent.id}/sandbox/settle?workspaceId=${workspace.id}`,
      { method: "POST", cookie, body: JSON.stringify({ outcome: "success" }) }
    );
    expect(settled.status).toBe(200);
  };
  const cancel = (atPeriodEnd: boolean) =>
    h.request("/api/v1/billing/cancel", {
      method: "POST",
      cookie,
      body: JSON.stringify({ workspaceId: workspace.id, atPeriodEnd }),
    });
  const setState = (state: string) =>
    h.services.db
      .prepare("UPDATE subscriptions SET state = ? WHERE workspace_id = ?")
      .bind(state, workspace.id)
      .run();
  return { h, start, buy, cancel, setState };
}

describe("cancelling", () => {
  it.each([
    ["ACTIVE", false],
    ["ACTIVE", true],
    ["PAST_DUE", true],
    ["GRACE_PERIOD", true],
    ["SUSPENDED", true],
  ] as const)("works from %s (at period end: %s)", async (state, atPeriodEnd) => {
    const c = await customer();
    await c.buy("developer");
    await c.setState(state);
    const response = await c.cancel(atPeriodEnd);
    expect(response.status).toBe(200);
  });

  it("does not stop the customer from buying the same plan again", async () => {
    const c = await customer();
    await c.buy("developer");
    expect((await c.cancel(false)).status).toBe(200);
    await c.buy("developer");
  });
});

describe("starting a checkout", () => {
  it("refuses a smaller plan while a larger one is paid, with the date it opens", async () => {
    const c = await customer();
    await c.buy("team");
    const response = await c.start({ planKey: "developer" });
    expect(response.status).toBe(409);
    expect(JSON.stringify(await response.json())).toContain("downgrade_before_period_end");
  });

  it("never sends the payer back to somebody else's site", async () => {
    const c = await customer();
    const response = await c.start({ returnUrl: "https://attacker.example/paid" });
    expect(response.status).toBe(400);
    expect(JSON.stringify(await response.json())).toContain("return_url_not_allowed");
  });
});

describe("a webhook address", () => {
  it("cannot reach an internal name by ending it with a dot", () => {
    expect(isValidWebhookUrl("https://metadata.google.internal./x", "production")).toBe(false);
    expect(isValidWebhookUrl("https://printer.local./x", "production")).toBe(false);
    expect(isValidWebhookUrl("https://hooks.example.com/x", "production")).toBe(true);
  });
});
