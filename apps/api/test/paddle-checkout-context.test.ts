import { describe, expect, it } from "vitest";
import { bootstrap } from "./harness.js";

const PADDLE_ENV = {
  PADDLE_API_KEY: "pdl_sdbx_apikey_harness",
  PADDLE_ENVIRONMENT: "sandbox",
  PADDLE_WEBHOOK_SECRET: "whsec_paddle_harness_secret",
};

describe("Paddle checkout context", () => {
  it("reads the country from edge headers and reports the server environment", async () => {
    const h = await bootstrap(PADDLE_ENV);
    const vercel = await h.request("/api/v1/paddle/checkout-context", {
      headers: { "x-vercel-ip-country": "gb" },
    });
    expect(vercel.status).toBe(200);
    expect(await vercel.json()).toEqual({ country: "GB", environment: "sandbox" });

    const cloudflare = await h.request("/api/v1/paddle/checkout-context", {
      headers: { "cf-ipcountry": "AU" },
    });
    expect(await cloudflare.json()).toEqual({ country: "AU", environment: "sandbox" });
  });

  it("returns null when no usable country header is present", async () => {
    const h = await bootstrap(PADDLE_ENV);
    for (const headers of [
      {},
      { "x-vercel-ip-country": "OTHERS" },
      { "x-vercel-ip-country": "1A" },
    ]) {
      const response = await h.request("/api/v1/paddle/checkout-context", { headers });
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ country: null, environment: "sandbox" });
    }
  });
});
