import { OPERATOR, SALES_TERMS_VERSION } from "@proofcore/contracts";
import { describe, expect, it } from "vitest";
import { sendDueBillingEmails } from "../src/billing-emails.js";
import { isBlockedHost } from "../src/http/blocked-hosts.js";
import { sweepOpenPayments } from "../src/retention-sweep.js";
import { bootstrap } from "./harness.js";

/**
 * What a paying customer is owed once PROOFCORE is open: a receipt, an honest decline, a
 * reminder before the prepaid period ends, their plan even if the webhook is lost, and a
 * seller they can identify.
 */
const NOW = new Date("2026-12-15T10:00:00.000Z");
const DAY = 24 * 60 * 60_000;

interface Mail {
  kind: string;
  to_address: string;
  subject: string;
  body_text: string;
}

async function customer() {
  const h = await bootstrap();
  let now = NOW;
  (h.services as { clock: () => Date }).clock = () => now;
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
  let cookie = signed.headers.get("set-cookie")?.split(";")[0] ?? "";
  const { workspace } = (await signed.json()) as { workspace: { id: string } };
  const mails = (kind: string) =>
    h.services.db
      .prepare("SELECT kind, to_address, subject, body_text FROM email_outbox WHERE kind = ?")
      .bind(kind)
      .all<Mail>();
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
  const settle = async (intentId: string, outcome: string) => {
    const response = await h.request(
      `/api/v1/checkout/${intentId}/sandbox/settle?workspaceId=${workspace.id}`,
      { method: "POST", cookie, body: JSON.stringify({ outcome }) }
    );
    expect(response.status).toBe(200);
  };
  const buy = async () => {
    const { intent } = (await (await start()).json()) as { intent: { id: string } };
    return intent.id;
  };
  return {
    h,
    cookie,
    workspaceId: workspace.id,
    mails,
    start,
    settle,
    buy,
    at: (date: Date) => {
      now = date;
    },
    /** A session lasts seven days: someone who comes back weeks later signs in again. */
    signInAgain: async () => {
      const response = await h.request("/api/auth/sign-in/email", {
        method: "POST",
        body: JSON.stringify({ email: "buyer@example.com", password: "correct horse battery" }),
      });
      expect(response.status).toBe(200);
      cookie = response.headers.get("set-cookie")?.split(";")[0] ?? "";
    },
  };
}

describe("opening payments", () => {
  it("welcomes a new account with one confirmation link", async () => {
    const c = await customer();
    await new Promise((resolve) => setTimeout(resolve, 20));
    const [mail, ...others] = await c.mails("email_verify");
    expect(others).toHaveLength(0);
    expect(mail?.to_address).toBe("buyer@example.com");
    expect(mail?.body_text).toContain("/verify-email#token=");
  });

  it("sends one receipt per payment, however many paths report it", async () => {
    const c = await customer();
    const intentId = await c.buy();
    await c.settle(intentId, "success");
    await c.h.request(`/api/v1/checkout/${intentId}?workspaceId=${c.workspaceId}`, {
      cookie: c.cookie,
    });
    await sendDueBillingEmails(c.h.services);
    const receipts = await c.mails("payment_receipt");
    expect(receipts).toHaveLength(1);
    expect(receipts[0]?.body_text).toMatch(/Reçu +PC-R-\d{8}-/);
    expect(receipts[0]?.body_text).toMatch(/\$/);
    expect(receipts[0]?.body_text).toContain("Rien ne se renouvelle seul");
  });

  it("gives a till receipt as a PDF, to the workspace that paid and to nobody else", async () => {
    const c = await customer();
    const intentId = await c.buy();
    await c.settle(intentId, "success");
    const status = (await (
      await c.h.request(`/api/v1/checkout/${intentId}?workspaceId=${c.workspaceId}`, {
        cookie: c.cookie,
      })
    ).json()) as { receiptId: string };
    const url = (workspaceId: string) =>
      `/api/v1/billing/invoices/${status.receiptId}/receipt.pdf?workspaceId=${workspaceId}`;
    const response = await c.h.request(url(c.workspaceId), { cookie: c.cookie });
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("application/pdf");
    const file = await response.text();
    expect(file.startsWith("%PDF-1.4")).toBe(true);
    expect(file).toContain("PC-R-");
    // The demonstration provider took no money: the document must not pass for a real one.
    expect(file).toContain("*** D\\311MONSTRATION ***");

    const other = await c.h.signUp("other@example.com", "Autre");
    const refused = await c.h.request(url(other.workspaceId), { cookie: other.cookie });
    expect(refused.status).toBe(404);
  });

  it("tells a customer their payment was declined, and sends no receipt", async () => {
    const c = await customer();
    await c.settle(await c.buy(), "declined");
    expect(await c.mails("payment_failed")).toHaveLength(1);
    expect(await c.mails("payment_receipt")).toHaveLength(0);
  });

  it("reminds seven days and one day before the end, then says it ended, once each", async () => {
    const c = await customer();
    await c.settle(await c.buy(), "success");
    const row = await c.h.services.db
      .prepare("SELECT current_period_end AS ends FROM subscriptions WHERE workspace_id = ?")
      .bind(c.workspaceId)
      .first<{ ends: string }>();
    const end = new Date(String(row?.ends)).getTime();
    const pass = async (time: number) => {
      c.at(new Date(time));
      await sendDueBillingEmails(c.h.services);
      await sendDueBillingEmails(c.h.services);
    };
    await pass(end - 10 * DAY);
    expect(await c.mails("period_7d")).toHaveLength(0);
    await pass(end - 6 * DAY);
    await pass(end - DAY / 2);
    await pass(end + DAY);
    for (const kind of ["period_7d", "period_1d", "period_ended"]) {
      expect(await c.mails(kind), kind).toHaveLength(1);
    }
  });

  it("gives the plan to a payer whose webhook was lost and who closed the page", async () => {
    const c = await customer();
    const intentId = await c.buy();
    const intent = await c.h.services.billing.getIntent(intentId);
    const provider = c.h.services.provider as unknown as {
      settle(ref: string, outcome: string): string;
    };
    if (!intent?.providerReference) throw new Error("no provider reference");
    intent.providerReference = provider.settle(intent.providerReference, "success");
    await c.h.services.billing.saveIntent(intent);
    // The harness clock, not the machine's: a week after NOW the payment left the window.
    c.at(new Date(NOW.getTime() + 20 * 60_000));
    expect(await sweepOpenPayments(c.h.services)).toBe(1);
    expect((await c.h.services.billing.getIntent(intentId))?.credited).toBe(true);
    expect(await c.mails("payment_receipt")).toHaveLength(1);
  });

  it("refuses a payment without the current terms of sale, and records the acceptance", async () => {
    const c = await customer();
    expect((await c.start({ acceptedTerms: "2020-01-01" })).status).toBe(422);
    expect((await c.start({ acceptedTerms: undefined })).status).toBe(422);
    expect((await c.start()).status).toBe(201);
    const row = await c.h.services.db
      .prepare("SELECT detail FROM audit_logs WHERE action = 'terms.accepted'")
      .first<{ detail: string }>();
    expect(String(row?.detail)).toContain(SALES_TERMS_VERSION);
  });

  it("takes no real money while the seller cannot be identified", async () => {
    const c = await customer();
    const provider = c.h.services.provider;
    const sandbox = provider.getCapabilities();
    provider.getCapabilities = () => ({ ...sandbox, provider: "saspay", live: true });
    c.h.services.operator = { ...OPERATOR, salesOpen: true, responsiblePerson: null };
    const refused = await c.start();
    expect(refused.status).toBe(503);
    expect(await refused.text()).toContain("sales_not_open");

    c.h.services.operator = {
      ...OPERATOR,
      responsiblePerson: "Test Person",
      address: "1 Test Street",
      country: "Testland",
      salesOpen: false,
    };
    // Naming who runs a free service does not open sales by itself.
    expect((await c.start()).status).toBe(503);
    c.h.services.operator = { ...c.h.services.operator, salesOpen: true };
    expect((await c.start()).status).not.toBe(503);
  });

  it("lets a customer renew before the end and adds the period to the days left", async () => {
    const c = await customer();
    await c.settle(await c.buy(), "success");
    const ends = async () => {
      const row = await c.h.services.db
        .prepare("SELECT current_period_end AS ends FROM subscriptions WHERE workspace_id = ?")
        .bind(c.workspaceId)
        .first<{ ends: string }>();
      return new Date(String(row?.ends));
    };
    const first = await ends();
    expect((await c.start()).status).toBe(409);

    c.at(new Date(first.getTime() - 3 * DAY));
    await c.signInAgain();
    await c.settle(await c.buy(), "success");
    const expected = new Date(first);
    expected.setUTCMonth(expected.getUTCMonth() + 1);
    if (expected.getUTCDate() !== first.getUTCDate()) expected.setUTCDate(0);
    expect(await ends()).toEqual(expected);
  });
});

describe("running an open service", () => {
  it("obeys a site owner who asked not to be analysed, subdomains included", async () => {
    process.env.BLOCKED_SCAN_HOSTS = "opted-out-site.com";
    try {
      const c = await customer();
      const scan = (url: string) =>
        c.h.request("/api/v1/audits", {
          method: "POST",
          cookie: c.cookie,
          body: JSON.stringify({ workspaceId: c.workspaceId, url }),
        });
      for (const url of ["https://opted-out-site.com/", "https://shop.opted-out-site.com/x"]) {
        const response = await scan(url);
        expect(await response.text()).toContain("site_opted_out");
        expect(response.status).toBe(403);
      }
      expect(isBlockedHost("https://not-opted-out-site.com/")).toBe(false);
    } finally {
      delete process.env.BLOCKED_SCAN_HOSTS;
    }
  });

  it("keeps the mail queue thirty days, as the privacy page says", async () => {
    const c = await customer();
    await c.settle(await c.buy(), "success");
    const count = async () => (await c.mails("payment_receipt")).length;
    await c.h.services.store.purgeOldEmails(new Date(NOW.getTime() + 29 * DAY).toISOString());
    expect(await count()).toBe(1);
    await c.h.services.store.purgeOldEmails(new Date(Date.now() + 400 * DAY).toISOString());
    expect(await count()).toBe(0);
  });
});
