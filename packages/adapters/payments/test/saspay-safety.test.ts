import { Money } from "@proofcore/core";
import { describe, expect, it } from "vitest";
import { SASPAY_LIVE_BASE, SASPAY_SANDBOX_BASE, SasPayProvider } from "../src/index.js";

const SECRET = "whsec_test_secret_value";
const TEST_KEY = "sk_test_0123456789abcdef";

function provider(
  answer: (path: string) => Response,
  extra: { requestTimeoutMs?: number; baseUrl?: string; apiKey?: string } = {}
) {
  const calls: { path: string; body: Record<string, unknown> }[] = [];
  const instance = new SasPayProvider({
    apiKey: TEST_KEY,
    webhookSecret: SECRET,
    ...extra,
    fetchImpl: (async (input: string, init?: RequestInit) => {
      const path = new URL(input).pathname.replace("/api/v1", "");
      calls.push({ path, body: JSON.parse(String(init?.body ?? "{}")) });
      const response = answer(path);
      // Like the real fetch: aborting the request also cuts the body being read.
      init?.signal?.addEventListener("abort", () => {
        abort?.(new Error("aborted"));
      });
      return response;
    }) as unknown as typeof fetch,
  });
  let abort: ((error: Error) => void) | undefined;
  return {
    instance,
    calls,
    onAbort: (run: (error: Error) => void) => {
      abort = run;
    },
  };
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

const push = (network: string, country = "CI") => ({
  idempotencyKey: "k1",
  amount: Money.of("XOF", 5000n),
  description: "PROOFCORE",
  customer: { email: "awa@example.test", name: "Awa Sossou", phone: "+2250700000000" },
  metadata: {},
  returnUrl: "https://proofcore.online/app/billing",
  push: { country, network },
  flow: "push" as const,
});

describe("real money follows the address, not the key", () => {
  const live = (apiKey: string, baseUrl?: string) =>
    new SasPayProvider({
      apiKey,
      webhookSecret: SECRET,
      ...(baseUrl ? { baseUrl } : {}),
    }).getCapabilities().live;
  it("calls a test key on the live address live", () => {
    expect(live(TEST_KEY, SASPAY_LIVE_BASE)).toBe(true);
  });
  it("keeps the default addresses", () => {
    expect(live(TEST_KEY)).toBe(false);
    expect(live(TEST_KEY, `${SASPAY_SANDBOX_BASE}/`)).toBe(false);
    expect(live("sk_live_0123456789abcdef")).toBe(true);
  });
});

describe("wallets that want a code", () => {
  const session = { id: "s1", status: "PENDING", checkout_url: "https://pay.saspay.me/x" };
  it("opens SasPay's page when Orange Money wants a code first", async () => {
    const p = provider((path) =>
      path === "/payments/softpay/"
        ? json({ success: false, error: { message: "OTP", code: "prepayment_otp_missing" } }, 422)
        : json({ data: session }, 201)
    );
    const result = await p.instance.createCheckout(push("orange_ci"));
    expect(result.checkoutUrl).toBe("https://pay.saspay.me/x");
    expect(p.calls.map((call) => call.path)).toEqual(["/payments/softpay/", "/checkout-sessions/"]);
    expect(p.calls[1]?.body).toMatchObject({ country: "CI", amount: "5000.00", currency: "XOF" });
  });
  it("goes straight to the page when the code comes after the push", async () => {
    const p = provider(() => json({ data: session }, 201));
    await p.instance.createCheckout(push("wizall_sn", "SN"));
    expect(p.calls.map((call) => call.path)).toEqual(["/checkout-sessions/"]);
  });
  it("does not hide any other refusal", async () => {
    const p = provider(() => json({ message: "Réseau inconnu", code: "invalid_method" }, 422));
    await expect(p.instance.createCheckout(push("mtn_xx"))).rejects.toMatchObject({
      code: "invalid_method",
      message: "Réseau inconnu",
      retryable: false,
    });
    expect(p.calls).toHaveLength(1);
  });
});

it("gives up on an answer whose body never ends", async () => {
  let controller: ReadableStreamDefaultController | undefined;
  const p = provider(
    () =>
      new Response(
        new ReadableStream({
          start(c) {
            controller = c;
          },
        })
      ),
    { requestTimeoutMs: 50 }
  );
  p.onAbort((error) => controller?.error(error));
  await expect(p.instance.verifyTransaction("short")).rejects.toMatchObject({
    code: "network_error",
    retryable: true,
  });
}, 3_000);
