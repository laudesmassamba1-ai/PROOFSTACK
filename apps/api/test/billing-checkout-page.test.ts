import { SasPayProvider } from "@proofcore/adapter-payments";
import { SALES_TERMS_VERSION } from "@proofcore/contracts";
import { afterEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { migrate } from "../src/db/d1.js";
import { migrationFiles, NodeSqliteDatabase } from "../src/db/node-sqlite.js";

/**
 * The checkout page's server half (`method`, `returnTo`, `/checkout/methods`).
 *
 * The page asks for no card number: "card" is SasPay's global card network, paid in USD on
 * SasPay's hosted page, and "mobile_money" is a push to a wallet. Without a method the
 * payer chooses a wallet on the hosted session. These tests pin what costs money when
 * it is wrong: the amount leaves as a decimal string, the push carries the intent's
 * Idempotency-Key, a redirect is returned only when the provider gave a non-empty URL,
 * and the plan is never active before `/payments/{id}/verify/` says SUCCESS.
 */

const WEB_ORIGIN = "http://localhost:5173";
const SESSION_ID = "c9a17e2c-4b1a-4f0e-9c3d-2a1b3c4d5e6f";

interface Call {
  method: string;
  path: string;
  body: Record<string, unknown>;
  headers: Headers;
}

type Responder = (call: Call) => { status?: number; body: unknown } | undefined;

async function deployment(respond: Responder) {
  const db = NodeSqliteDatabase.open(":memory:");
  await migrate(db, migrationFiles());

  const calls: Call[] = [];
  const provider = new SasPayProvider({
    apiKey: "sk_test_0123456789abcdef",
    webhookSecret: "whsec_test_secret_value",
    fetchImpl: (async (input: RequestInfo | URL, init?: RequestInit) => {
      const call: Call = {
        method: init?.method ?? "GET",
        path: new URL(String(input)).pathname.replace(/^\/api\/v1/, ""),
        body: JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>,
        headers: new Headers(init?.headers),
      };
      calls.push(call);
      const answer = respond(call);
      if (!answer) return new Response(JSON.stringify({ detail: "unmapped" }), { status: 404 });
      return new Response(JSON.stringify(answer.body), {
        status: answer.status ?? 200,
        headers: { "content-type": "application/json" },
      });
    }) as typeof fetch,
  });

  const { app } = createApp({ db, env: { NODE_ENV: "test", WEB_ORIGIN }, provider });

  const request = (path: string, init: RequestInit & { cookie?: string } = {}) => {
    const headers = new Headers(init.headers);
    headers.set("content-type", "application/json");
    headers.set("origin", WEB_ORIGIN);
    if (init.cookie) headers.set("cookie", init.cookie);
    return app.request(`http://localhost${path}`, { ...init, headers });
  };

  const response = await request("/api/auth/sign-up/email", {
    method: "POST",
    body: JSON.stringify({
      email: "checkout-page@example.com",
      password: "correct horse battery",
      name: "Ada Lovelace",
      workspace: "Acme",
    }),
  });
  expect(response.status).toBe(201);
  const signed = (await response.json()) as { workspace: { id: string } };
  const cookie = response.headers.get("set-cookie")?.split(";")[0] ?? "";
  const workspaceId = signed.workspace.id;

  const start = (body: Record<string, unknown>) =>
    request("/api/v1/checkout/start", {
      method: "POST",
      cookie,
      body: JSON.stringify({
        workspaceId,
        planKey: "developer",
        period: "monthly",
        acceptedTerms: SALES_TERMS_VERSION,
        ...body,
      }),
    });

  return { request, start, cookie, workspaceId, calls, close: async () => db.close() };
}

const NETWORKS: Responder = (call) => {
  if (call.path === "/countries/")
    return { body: [{ id: "c-bj", iso_code: "BJ", default_currency: "XOF" }] };
  if (call.path === "/networks/")
    return {
      body: {
        next: null,
        results: [{ code: "mtn_bj", name: "MTN Mobile Money", country: "c-bj", is_active: true }],
      },
    };
  return undefined;
};

describe("checkout page: hosted session and card", () => {
  let harness: Awaited<ReturnType<typeof deployment>>;
  afterEach(async () => {
    await harness.close();
  });

  it("creates a checkout session with a decimal-string amount and a return URL naming the intent", async () => {
    harness = await deployment((call) =>
      call.method === "POST" && call.path === "/checkout-sessions/"
        ? {
            status: 201,
            body: {
              id: SESSION_ID,
              status: "PENDING",
              checkout_url: `https://pay.saspay.me/checkout/${SESSION_ID}`,
            },
          }
        : undefined
    );
    const response = await harness.start({ currency: "XOF", returnTo: "checkout" });
    expect(response.status).toBe(201);
    const body = (await response.json()) as {
      redirectUrl?: string;
      intent: { id: string; idempotencyKey: string; amount: { currency: string; minor: string } };
    };
    expect(body.redirectUrl).toBe(`https://pay.saspay.me/checkout/${SESSION_ID}`);
    expect(body.intent.amount).toEqual({ currency: "XOF", minor: "5900" });
    expect(body.intent.idempotencyKey).toMatch(/\S{16,}/);

    const sessions = harness.calls.filter((call) => call.path === "/checkout-sessions/");
    expect(sessions).toHaveLength(1);
    expect(sessions[0]?.body.amount).toBe("5900.00");
    expect(typeof sessions[0]?.body.amount).toBe("string");
    expect(sessions[0]?.body.return_url).toBe(
      `${WEB_ORIGIN}/app/billing/checkout/return?intent=${encodeURIComponent(body.intent.id)}`
    );
    // No network is sent: the payer picks a wallet on SasPay's own page.
    expect(sessions[0]?.body).not.toHaveProperty("network");
    expect(harness.calls.some((call) => call.path === "/payments/softpay/")).toBe(false);

    // Starting again for the same period reuses the intent and its key: no second session.
    const again = await harness.start({ currency: "XOF", returnTo: "checkout" });
    const second = (await again.json()) as { intent: { id: string; idempotencyKey: string } };
    expect(second.intent.id).toBe(body.intent.id);
    expect(second.intent.idempotencyKey).toBe(body.intent.idempotencyKey);
    expect(harness.calls.filter((call) => call.path === "/checkout-sessions/")).toHaveLength(1);
  });

  it("keeps the plan inactive until /payments/{id}/verify/ says SUCCESS", async () => {
    let paid = false;
    harness = await deployment((call) => {
      if (call.method === "POST" && call.path === "/checkout-sessions/")
        return {
          status: 201,
          body: { id: SESSION_ID, status: "PENDING", checkout_url: "https://pay.saspay.me/x" },
        };
      if (call.path === `/checkout-sessions/${SESSION_ID}/status/`)
        // The session claims PAID before the transaction is verified: that is not enough.
        return {
          body: paid
            ? { id: SESSION_ID, status: "PAID", transaction_id: "tx-1" }
            : { id: SESSION_ID, status: "PAID", transaction_id: null },
        };
      if (call.path === `/checkout-sessions/${SESSION_ID}/`)
        return { body: { id: SESSION_ID, amount: "5900.00", currency: "XOF", status: "PAID" } };
      if (call.path === "/payments/tx-1/verify/")
        return {
          body: { id: "tx-1", status: "SUCCESS", currency: "XOF", requested_amount: "5900.00" },
        };
      return undefined;
    });
    const started = await harness.start({ currency: "XOF", returnTo: "checkout" });
    const { intent } = (await started.json()) as { intent: { id: string } };
    const poll = async () => {
      const response = await harness.request(
        `/api/v1/checkout/${intent.id}?workspaceId=${harness.workspaceId}`,
        { cookie: harness.cookie }
      );
      expect(response.status).toBe(200);
      return (await response.json()) as { state: string; entitled: boolean };
    };
    const billing = async () => {
      const response = await harness.request(`/api/v1/billing?workspaceId=${harness.workspaceId}`, {
        cookie: harness.cookie,
      });
      return ((await response.json()) as { subscription: { entitled: boolean; planKey: string } })
        .subscription;
    };

    const before = await poll();
    expect(before.entitled).toBe(false);
    expect(before.state).toBe("PENDING");
    expect((await billing()).entitled).toBe(false);
    expect(harness.calls.some((call) => call.path.endsWith("/verify/"))).toBe(false);

    paid = true;
    const after = await poll();
    expect(after.state).toBe("SUCCEEDED");
    expect(after.entitled).toBe(true);
    const sub = await billing();
    expect(sub.entitled).toBe(true);
    expect(sub.planKey).toBe("developer");
  });

  it("opens a new session after a cancelled one instead of returning the dead page", async () => {
    let created = 0;
    harness = await deployment((call) => {
      if (call.method === "POST" && call.path === "/checkout-sessions/") {
        created += 1;
        return {
          status: 201,
          body: {
            id: `${created}${SESSION_ID.slice(1)}`,
            status: "PENDING",
            checkout_url: `https://pay.saspay.me/checkout/${created}`,
          },
        };
      }
      if (call.path.endsWith("/status/"))
        return { body: { id: "s", status: "CANCELLED", transaction_id: null } };
      if (call.path.startsWith("/checkout-sessions/"))
        return { body: { id: "s", amount: "5900.00", currency: "XOF", status: "CANCELLED" } };
      return undefined;
    });
    const card = { currency: "XOF", returnTo: "checkout" };
    const read = async (response: Response) =>
      (await response.json()) as {
        redirectUrl?: string;
        intent: { id: string; state: string; idempotencyKey: string };
      };
    const first = await read(await harness.start(card));
    const polled = await harness.request(
      `/api/v1/checkout/${first.intent.id}?workspaceId=${harness.workspaceId}`,
      { cookie: harness.cookie }
    );
    expect(await polled.json()).toMatchObject({ state: "CANCELLED", entitled: false });

    const retry = await read(await harness.start(card));
    expect(retry.redirectUrl).toBe("https://pay.saspay.me/checkout/2");
    expect(retry.intent.state).toBe("PENDING");
    expect(retry.intent.id).not.toBe(first.intent.id);
    expect(retry.intent.idempotencyKey).not.toBe(first.intent.idempotencyKey);
    // Clicking twice on "retry" stays on the same attempt.
    expect((await read(await harness.start(card))).intent.id).toBe(retry.intent.id);
    expect(created).toBe(2);
  });

  it("pays by card in USD on the global card network, with a return URL and a key", async () => {
    harness = await deployment((call) =>
      call.method === "POST" && call.path === "/payments/softpay/"
        ? {
            status: 201,
            body: {
              id: "pay-card",
              status: "PENDING",
              checkout_url: "https://pay.saspay.me/card/1",
            },
          }
        : undefined
    );
    const response = await harness.start({ method: "card", returnTo: "checkout" });
    expect(response.status).toBe(201);
    const body = (await response.json()) as {
      redirectUrl?: string;
      intent: { id: string; idempotencyKey: string; amount: { currency: string } };
    };
    expect(body.redirectUrl).toBe("https://pay.saspay.me/card/1");
    expect(body.intent.amount.currency).toBe("USD");
    const [sent] = harness.calls;
    expect(sent?.path).toBe("/payments/softpay/");
    expect(sent?.headers.get("idempotency-key")).toBe(body.intent.idempotencyKey);
    expect(sent?.body).toMatchObject({
      network: "card",
      country: "XX",
      currency: "USD",
      return_url: `${WEB_ORIGIN}/app/billing/checkout/return?intent=${encodeURIComponent(body.intent.id)}`,
    });
    expect(sent?.body.amount).toMatch(/^\d+\.\d{2}$/);

    // A card cannot be charged in francs: refused before SasPay is called.
    const francs = await harness.start({ method: "card", currency: "XOF", returnTo: "checkout" });
    expect(francs.status).toBe(400);
    expect(harness.calls).toHaveLength(1);
  });

  it("lets a payer try again after a decline, once SasPay confirms the decline", async () => {
    let created = 0;
    let verdict = "FAILED";
    harness = await deployment((call) => {
      if (call.method === "POST" && call.path === "/payments/softpay/") {
        created += 1;
        return {
          body: {
            id: `pay-${created}`,
            status: "PENDING",
            checkout_url: `https://pay.saspay.me/card/${created}`,
          },
        };
      }
      if (call.path.endsWith("/verify/")) {
        const amount = String(harness.calls[0]?.body.amount);
        return { body: { status: verdict, currency: "USD", requested_amount: amount } };
      }
      return undefined;
    });
    const card = { method: "card", returnTo: "checkout" };
    const read = async (response: Response) =>
      (await response.json()) as { redirectUrl?: string; intent: { id: string; state: string } };
    const poll = (id: string) =>
      harness.request(`/api/v1/checkout/${id}?workspaceId=${harness.workspaceId}`, {
        cookie: harness.cookie,
      });
    const first = await read(await harness.start(card));
    expect(await (await poll(first.intent.id)).json()).toMatchObject({ state: "FAILED" });

    const retry = await read(await harness.start(card));
    expect(retry.redirectUrl).toBe("https://pay.saspay.me/card/2");
    expect(retry.intent.id).not.toBe(first.intent.id);
    expect(created).toBe(2);

    // The second one is declined too, then SasPay settles it late: no third charge.
    expect(await (await poll(retry.intent.id)).json()).toMatchObject({ state: "FAILED" });
    verdict = "SUCCESS";
    expect((await harness.start(card)).status).toBe(201);
    expect(created).toBe(2);
    expect(await (await poll(retry.intent.id)).json()).toMatchObject({
      state: "SUCCEEDED",
      entitled: true,
    });
  });

  it("opens a new payment after every decline, not only after the first", async () => {
    let created = 0;
    harness = await deployment((call) => {
      if (call.method === "POST" && call.path === "/payments/softpay/") {
        created += 1;
        return { body: { id: `pay-${created}`, status: "PENDING", checkout_url: "" } };
      }
      if (call.path.endsWith("/verify/")) {
        const sent = harness.calls.find((entry) => entry.path === "/payments/softpay/");
        const amount = String(sent?.body.amount);
        return { body: { status: "FAILED", currency: "XOF", requested_amount: amount } };
      }
      return NETWORKS(call);
    });
    const ids = new Set<string>();
    for (let round = 1; round <= 4; round += 1) {
      const response = await harness.start({
        method: "mobile_money",
        currency: "XOF",
        country: "BJ",
        network: "mtn_bj",
        phone: "+229 01 97 00 00 00",
      });
      const body = (await response.json()) as { intent: { id: string; state: string } };
      expect(body.intent.state).toBe("PENDING");
      ids.add(body.intent.id);
      expect(created).toBe(round);
      await harness.request(
        `/api/v1/checkout/${body.intent.id}?workspaceId=${harness.workspaceId}`,
        { cookie: harness.cookie }
      );
    }
    expect(ids.size).toBe(4);
  });

  it("stops offering the card once SasPay says the account cannot take one", async () => {
    harness = await deployment((call) =>
      call.path === "/payments/softpay/"
        ? {
            status: 403,
            body: { error: { code: "card_payments_disabled", message: "Indisponible." } },
          }
        : NETWORKS(call)
    );
    const refused = await harness.start({ method: "card", returnTo: "checkout" });
    expect(refused.status).toBe(409);
    expect(((await refused.json()) as { error: { code: string } }).error.code).toBe(
      "card_not_available"
    );
    const methods = await harness.request(
      `/api/v1/checkout/methods?workspaceId=${harness.workspaceId}`,
      { cookie: harness.cookie }
    );
    expect(await methods.json()).toMatchObject({
      card: { available: false },
      mobileMoney: { available: true },
    });
  });

  it("refuses a card start when a push for the same period has no hosted page", async () => {
    harness = await deployment((call) => {
      if (call.method === "POST" && call.path === "/payments/softpay/")
        return { body: { id: "pay-1", status: "PENDING", checkout_url: "" } };
      return NETWORKS(call);
    });
    const push = await harness.start({
      method: "mobile_money",
      currency: "XOF",
      country: "BJ",
      network: "mtn_bj",
      phone: "+229 97 00 00 00",
    });
    expect(push.status).toBe(201);
    const card = await harness.start({ method: "card", returnTo: "checkout" });
    expect(card.status).toBe(409);
    expect(((await card.json()) as { error: { code: string } }).error.code).toBe(
      "payment_in_progress"
    );
  });
});

describe("checkout page: mobile money is a softpay push", () => {
  let harness: Awaited<ReturnType<typeof deployment>>;
  afterEach(async () => {
    await harness.close();
  });

  it("sends the push with the intent's Idempotency-Key and no redirect when checkout_url is empty", async () => {
    harness = await deployment((call) => {
      if (call.method === "POST" && call.path === "/payments/softpay/")
        return { body: { id: "pay-1", status: "PENDING", checkout_url: "" } };
      return NETWORKS(call);
    });
    const response = await harness.start({
      method: "mobile_money",
      currency: "XOF",
      country: "bj",
      network: "mtn_bj",
      phone: "+229 97-00-00-00",
    });
    expect(response.status).toBe(201);
    const body = (await response.json()) as {
      redirectUrl?: string;
      intent: { idempotencyKey: string };
    };
    expect(body.redirectUrl).toBeUndefined();
    const softpay = harness.calls.find((call) => call.path === "/payments/softpay/");
    expect(softpay?.headers.get("idempotency-key")).toBe(body.intent.idempotencyKey);
    expect(softpay?.body).toMatchObject({
      amount: "5900.00",
      currency: "XOF",
      country: "BJ",
      network: "mtn_bj",
      customer: { phone: "+22997000000" },
    });
  });

  it("returns the redirect when softpay answers with a non-empty checkout_url", async () => {
    harness = await deployment((call) => {
      if (call.method === "POST" && call.path === "/payments/softpay/")
        return {
          body: { id: "pay-2", status: "PENDING", checkout_url: "https://pay.saspay.me/wave/2" },
        };
      return NETWORKS(call);
    });
    const response = await harness.start({
      method: "mobile_money",
      currency: "XOF",
      country: "BJ",
      network: "mtn_bj",
      phone: "+22997000000",
    });
    expect(((await response.json()) as { redirectUrl?: string }).redirectUrl).toBe(
      "https://pay.saspay.me/wave/2"
    );
  });

  it("refuses an invalid phone, a missing country and an unknown network before calling SasPay", async () => {
    harness = await deployment(NETWORKS);
    const bad = await harness.start({
      method: "mobile_money",
      currency: "XOF",
      phone: "12ab5678",
      network: "mtn_bj",
    });
    expect(bad.status).toBe(422);
    const body = (await bad.json()) as {
      error: { code: string; details: { fields: Record<string, string> } };
    };
    expect(body.error.code).toBe("invalid_payment_details");
    expect(body.error.details.fields).toEqual({ phone: "invalid", country: "required" });

    const unknown = await harness.start({
      method: "mobile_money",
      currency: "XOF",
      phone: "+22997000000",
      country: "BJ",
      network: "invented_network",
    });
    expect(unknown.status).toBe(422);
    expect(
      ((await unknown.json()) as { error: { details: { fields: Record<string, string> } } }).error
        .details.fields
    ).toEqual({ network: "unsupported" });

    const wrongCurrency = await harness.start({
      method: "mobile_money",
      currency: "XAF",
      phone: "+22997000000",
      country: "BJ",
      network: "mtn_bj",
    });
    expect(wrongCurrency.status).toBe(422);

    expect(harness.calls.some((call) => call.method === "POST")).toBe(false);
  });

  it.each([
    { name: "hides the card while the account has no card rate", open: false },
    { name: "offers the card as soon as the account has a card rate", open: true },
  ])("$name", async ({ open }) => {
    harness = await deployment((call) =>
      call.path === "/pricing/my-rates/"
        ? {
            body: [
              { network_code: "mtn_bj", payin: { available: true } },
              ...(open ? [{ network_code: "card", payin: { available: true } }] : []),
            ],
          }
        : NETWORKS(call)
    );
    const response = await harness.request(
      `/api/v1/checkout/methods?workspaceId=${harness.workspaceId}`,
      { cookie: harness.cookie }
    );
    expect(await response.json()).toMatchObject({ card: { available: open } });
  });

  it("lists the methods with the provider's own networks", async () => {
    harness = await deployment(NETWORKS);
    const response = await harness.request(
      `/api/v1/checkout/methods?workspaceId=${harness.workspaceId}`,
      { cookie: harness.cookie }
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      provider: "saspay",
      sandbox: false,
      card: { available: true, currencies: ["USD"] },
      mobileMoney: {
        available: true,
        countries: ["BJ"],
        networks: [{ code: "mtn_bj", name: "MTN Mobile Money", country: "BJ" }],
      },
    });
  });
});
