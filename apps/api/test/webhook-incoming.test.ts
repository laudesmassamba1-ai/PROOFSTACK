import { createHmac } from "node:crypto";
import { SasPayProvider } from "@proofcore/adapter-payments";
import { beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { migrate } from "../src/db/d1.js";
import { migrationFiles, NodeSqliteDatabase } from "../src/db/node-sqlite.js";

/**
 * SasPay calling us. Payloads follow the example of `/webhook-logs/` in their OpenAPI file:
 * `{ event: "transaction.success", data: { id, reference, type, status, amount, … } }`.
 */
const SECRET = "local-test-signing-value";
const PAYMENT = "7c1a2b3c-1111-2222-3333-444455556666";

let verify: () => Response;
let app: ReturnType<typeof createApp>["app"];
let services: ReturnType<typeof createApp>["services"];
let verifications: number;
let intentId: string;

const answer = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const paid = () =>
  answer({
    id: PAYMENT,
    status: "SUCCESS",
    requested_amount: "19.00",
    debited_amount: "19.00",
    currency: "USD",
  });

beforeEach(async () => {
  verifications = 0;
  verify = paid;
  const provider = new SasPayProvider({
    apiKey: "sk_test_local",
    webhookSecret: SECRET,
    fetchImpl: (async (input: string | URL | Request) => {
      const url = String(input);
      if (url.endsWith("/payments/softpay/")) {
        return answer({ id: PAYMENT, status: "PENDING", checkout_url: "https://pay.test/x" }, 201);
      }
      if (url.includes("/checkout-sessions/")) return answer({ detail: "no session" }, 404);
      verifications += 1;
      return verify();
    }) as typeof fetch,
  });
  const db = NodeSqliteDatabase.open(":memory:");
  await migrate(db, migrationFiles());
  ({ app, services } = createApp({ db, provider, env: { NODE_ENV: "test" } }));
  const signed = await app.request("/api/auth/sign-up/email", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      email: "buyer@example.test",
      password: "correct horse battery",
      name: "Awa Buyer",
    }),
  });
  const { workspace } = (await signed.json()) as { workspace: { id: string } };
  const { findPrice } = await import("@proofcore/billing");
  const price = findPrice("developer", "USD", "monthly");
  verify = () =>
    answer({
      id: PAYMENT,
      status: "SUCCESS",
      requested_amount: (Number(price?.minor) / 100).toFixed(2),
      currency: "USD",
    });
  const started = await services.checkout.start({
    workspaceId: workspace.id,
    planKey: "developer",
    period: "monthly",
    currency: "USD",
    customer: { email: "buyer@example.test", name: "Awa Buyer" },
    provider: "saspay",
    flow: "push",
    push: { country: "XX", network: "card" },
  });
  intentId = started.intentId;
});

const event = (id = PAYMENT) =>
  JSON.stringify({
    event: "transaction.success",
    data: { id, reference: "TXN-2026-000456", type: "PAYIN", status: "SUCCESS", currency: "USD" },
  });

function post(body: string, options: { at?: number; sign?: string; header?: string } = {}) {
  const timestamp = String(options.at ?? Math.floor(Date.now() / 1000));
  return app.request("/api/webhooks/saspay", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-webhook-timestamp": timestamp,
      "x-webhook-signature": createHmac("sha256", SECRET)
        .update(`${timestamp}.${options.sign ?? body}`)
        .digest("hex"),
      ...(options.header ? { "x-webhook-event": options.header } : {}),
    },
    body,
  });
}
const credited = async () => (await services.billing.getIntent(intentId))?.credited;

describe("SasPay webhooks", () => {
  it("credits once after asking SasPay, and answers 200 to a repeat", async () => {
    const first = await post(event());
    expect(await first.json()).toMatchObject({ ok: true, result: "credited" });
    expect(verifications).toBe(1);
    expect(await (await post(event())).json()).toMatchObject({ ok: true, duplicate: true });
    expect(verifications).toBe(1);
    expect(await credited()).toBe(true);
  });

  it("is not fooled by another event name in the header, which nothing signs", async () => {
    await post(event());
    const replay = await post(event(), { header: "transaction.other" });
    expect(await replay.json()).toMatchObject({ duplicate: true });
    expect(verifications).toBe(1);
  });

  it("checks the signature on the exact bytes, and refuses an old or future timestamp", async () => {
    const body = event();
    // Same JSON, other bytes.
    const reformatted = JSON.stringify(JSON.parse(body), null, 2);
    expect((await post(reformatted, { sign: body })).status).toBe(400);
    const now = Math.floor(Date.now() / 1000);
    expect((await post(body, { at: now - 301 })).status).toBe(400);
    expect((await post(body, { at: now + 320 })).status).toBe(400);
    expect(await credited()).toBe(false);
    expect((await post(body, { at: now - 280 })).status).toBe(200);
  });

  it("asks SasPay to call again when the payment cannot be verified yet", async () => {
    const works = verify;
    verify = () => answer({ error: "down" }, 503);
    expect((await post(event())).status).toBe(500);
    expect(await credited()).toBe(false);
    verify = works;
    expect(await (await post(event())).json()).toMatchObject({ result: "credited" });
    expect(await credited()).toBe(true);
  });

  it("credits nothing when the event says paid and SasPay says otherwise", async () => {
    const works = verify;
    verify = () =>
      works()
        .json()
        .then((body) => answer({ ...(body as object), status: "PENDING" })) as never;
    expect((await post(event())).status).toBe(200);
    expect(await credited()).toBe(false);
  });

  it("looks at open payments when an authentic event names a transaction we do not know", async () => {
    // What a hosted checkout does: we hold the session id, the event carries the transaction's.
    await services.db
      .prepare("UPDATE payment_intents SET created_at = ?")
      .bind(new Date(Date.now() - 5 * 60_000).toISOString())
      .run();
    expect((await post(event("99999999-1111-2222-3333-444455556666"))).status).toBe(404);
    for (let turn = 0; turn < 50 && !(await credited()); turn += 1) {
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    expect(await credited()).toBe(true);
  });

  it("refuses an oversized body sent without a length", async () => {
    const chunk = new TextEncoder().encode("x".repeat(64_000));
    let sent = 0;
    const stream = new ReadableStream({
      pull(controller) {
        sent += 1;
        if (sent > 40) controller.close();
        else controller.enqueue(chunk);
      },
    });
    const response = await app.request("/api/webhooks/saspay", {
      method: "POST",
      headers: { "x-webhook-signature": "a", "x-webhook-timestamp": "1" },
      body: stream,
      duplex: "half",
    } as RequestInit);
    expect(response.status).toBe(413);
    expect(sent, "stopped reading early").toBeLessThan(12);
  });
});
