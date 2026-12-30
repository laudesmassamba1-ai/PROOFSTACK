import {
  CARD_COUNTRY,
  CARD_NETWORK,
  type PaymentNetwork,
  PaymentProviderError,
} from "@proofcore/adapter-payments";
import {
  assertSubscriptionTransition,
  checkEntitlement,
  findPlan,
  findPrice,
  grantsAccess,
  planRank,
  RETURN_INTENT_TOKEN,
  renewalOpen,
  resolveEntitlements,
} from "@proofcore/billing";
import {
  type BillingPeriod,
  mayTakeMoney,
  receiptPdf,
  receiptRows,
  SALES_TERMS_VERSION,
} from "@proofcore/contracts";
import { iso, Money } from "@proofcore/core";
import { type Context, Hono } from "hono";
import { z } from "zod";
import { createApiKeyToken } from "../auth.js";
import { sendPaymentFailedEmail, sendReceiptEmail } from "../billing-emails.js";
import { isOperator, originAllowed } from "../env.js";
import { entitlementMap, subscriptionView, usageCounters } from "../http/dto.js";
import { HttpError, RateLimiter } from "../http/errors.js";
import { readBody, requireUser, requireWorkspace } from "../http/guards.js";
import type { AppEnv, Services } from "../http/services.js";
import { notifyAudit } from "../notifications.js";
import { isSandbox } from "../providers.js";
import type { UserRecord } from "../store/app-store.js";
import { afterResponse } from "./account.js";

const startCheckoutSchema = z
  .object({
    workspaceId: z.string().min(1),
    planKey: z.string().min(1),
    period: z.enum(["monthly", "yearly"]),
    currency: z.string().length(3).optional(),
    country: z.string().length(2).optional(),
    network: z.string().max(32).optional(),
    phone: z.string().min(6).max(24).optional(),
    returnUrl: z.string().url().optional(),
    /**
     * The checkout page names the method. `card` always goes to the provider's hosted
     * page: the card number is typed there and never reaches this API. `mobile_money`
     * is a push to the phone and requires a valid phone, country and network.
     */
    method: z.enum(["card", "mobile_money"]).optional(),
    /** The version of the terms of sale ticked on the checkout page. */
    acceptedTerms: z.string().max(32).optional(),
    /** `checkout` sends the payer back to the checkout return page of this intent. */
    returnTo: z.literal("checkout").optional(),
  })
  .strict();

/** Digits with an optional leading +, 8 to 15 digits (E.164 length), separators allowed. */
const PHONE_PATTERN = /^\+?[0-9]{8,15}$/;

export function normalizePhone(raw: string): string {
  return raw.replace(/[\s.\-()]/g, "");
}

const cancelSchema = z
  .object({ workspaceId: z.string().min(1), atPeriodEnd: z.boolean().default(true) })
  .strict();

const changePlanSchema = z
  .object({ workspaceId: z.string().min(1), planKey: z.string().min(1) })
  .strict();

const startTrialSchema = z
  .object({ workspaceId: z.string().min(1), planKey: z.string().min(1) })
  .strict();

const settleSchema = z
  .object({ outcome: z.enum(["success", "declined", "cancelled", "expired"]) })
  .strict();

const apiKeySchema = z
  .object({
    workspaceId: z.string().min(1),
    projectId: z.string().optional(),
    label: z.string().min(1).max(60),
    scopes: z
      .array(z.enum(["project:read", "runs:write", "reports:read", "usage:read"]))
      .min(1)
      .default(["runs:write", "reports:read"]),
  })
  .strict();

export function billingRoutes(services: Services): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  // SasPay allows 300 calls a minute for the whole account, and one check can take two. The
  // waiting pages get at most half of it, so webhooks and new payments always go through.
  // Past the budget a page shows the last known state; the webhook still credits it.
  const pollBudget = new RateLimiter(75, 60_000);
  const pollPerPayment = new RateLimiter(20, 60_000);

  app.use("*", async (c, next) => {
    await requireUser(c, services);
    await next();
  });

  // -------------------------------------------------------------- checkout

  app.post("/checkout/start", async (c) => {
    const body = await readBody(c, startCheckoutSchema);
    const { workspace } = await requireWorkspace(c, services, body.workspaceId, ["owner", "admin"]);
    const user = c.get("user");

    const plan = findPlan(body.planKey);
    if (!plan) throw new HttpError(404, "unknown_plan", `No plan named ${body.planKey}.`);
    if (!plan.active || !plan.publiclyAvailable) {
      throw new HttpError(
        400,
        "plan_not_purchasable",
        "This plan is not available for self-serve checkout."
      );
    }

    const effective = await resolveEntitlements(services.billing, workspace.id, services.clock());
    const live = await services.billing.liveSubscription(workspace.id);
    if (live?.provider === "paddle") {
      throw new HttpError(
        409,
        "paddle_managed",
        "This subscription is billed by Paddle (card / PayPal). Manage it from the Paddle customer portal."
      );
    }
    if (
      effective.entitled &&
      effective.planKey === plan.key &&
      !renewalOpen(effective, services.clock())
    ) {
      throw new HttpError(409, "already_subscribed", `This workspace is already on ${plan.name}.`);
    }

    const capability = services.provider.getCapabilities();

    // A production deployment without SasPay credentials falls back to the sandbox
    // provider. Starting a real checkout there would produce a pending intent nobody can
    // pay for, so it says so instead — and the settle endpoint below refuses to adjudicate
    // it (see `allowSandboxBilling`).
    if (capability.provider === "sandbox" && !sandboxBillingAllowed(services)) {
      throw new HttpError(
        503,
        "payment_provider_not_configured",
        "Payments are not enabled on this deployment. An operator must set SASPAY_API_KEY and SASPAY_WEBHOOK_SECRET before checkout can be used."
      );
    }

    if (body.method && body.acceptedTerms !== SALES_TERMS_VERSION) {
      throw new HttpError(
        422,
        "terms_not_accepted",
        "The current terms of sale must be accepted before paying."
      );
    }
    // Nobody can be asked for real money by a seller they cannot identify.
    if (capability.live && !mayTakeMoney(services.operator)) {
      throw new HttpError(
        503,
        "sales_not_open",
        "Payments are not open yet: the seller's identity must be published first."
      );
    }

    // A test key takes no money but opens the plan all the same: left to everybody online,
    // it would hand out paid plans to whoever types a test phone number.
    if (!paymentsOpen(services, user)) {
      throw new HttpError(503, "sales_not_open", "Payments are not open yet.");
    }

    const currency = chooseCurrency(
      plan.key,
      body.period,
      body.currency,
      body.method === "card"
        ? (capability.cardCurrencies ?? capability.currencies)
        : capability.currencies
    );
    if (!currency) {
      throw new HttpError(
        400,
        "no_chargeable_currency",
        `No configured price exists for this plan and period in ${body.currency ?? "a supported currency"}.`
      );
    }
    let push =
      body.method !== "card" && body.network && body.country && capability.pushToPhone
        ? { country: body.country.toUpperCase(), network: body.network }
        : undefined;
    let phone = body.phone;

    if (body.method === "card" && !(capability.card && capability.hostedCheckout)) {
      throw new HttpError(
        400,
        "card_not_available",
        "The configured payment provider does not offer card payment on a hosted page."
      );
    }
    // SasPay takes a card as a softpay payment on its global "card" network. It answers
    // with a hosted page; the checkout session of the spec only proposes wallets.
    if (body.method === "card" && capability.provider === "saspay") {
      push = { country: CARD_COUNTRY, network: CARD_NETWORK };
    }
    if (body.method === "mobile_money") {
      if (!capability.pushToPhone) {
        throw new HttpError(
          400,
          "mobile_money_not_available",
          "The configured payment provider does not offer a mobile-money push."
        );
      }
      const fields: Record<string, string> = {};
      const normalized = body.phone ? normalizePhone(body.phone) : "";
      if (!normalized) fields.phone = "required";
      else if (!PHONE_PATTERN.test(normalized)) fields.phone = "invalid";
      const country = body.country?.toUpperCase();
      if (!country) fields.country = "required";
      else if (!capability.countries.includes(country)) fields.country = "unsupported";
      if (!body.network) fields.network = "required";
      else if (country && !fields.country) {
        const networks = await networksFor(services);
        const network = networks.find((n) => n.code === body.network && n.country === country);
        if (!network) fields.network = "unsupported";
        // A wallet in Benin is charged in XOF, one in Congo in XAF: the provider would
        // refuse the other one after the intent was already opened.
        else if (network.currency && network.currency !== currency) fields.currency = "mismatch";
      }
      if (Object.keys(fields).length > 0) {
        throw new HttpError(422, "invalid_payment_details", "Some payment details are invalid.", {
          fields,
        });
      }
      push = { country: country as string, network: body.network as string };
      phone = normalized;
    }

    if (body.returnUrl) {
      // The provider sends the payer there with our name on it: only to our own pages.
      const { origin } = new URL(body.returnUrl);
      if (!originAllowed(services.config.webOrigins, origin)) {
        throw new HttpError(400, "return_url_not_allowed", "returnUrl must be a PROOFCORE page.");
      }
    }
    const returnUrl =
      body.returnTo === "checkout"
        ? `${services.config.webOrigin}/app/billing/checkout/return?intent=${RETURN_INTENT_TOKEN}`
        : (body.returnUrl ?? `${services.config.webOrigin}/app/billing`);

    const current = await services.billing.liveSubscription(workspace.id);
    const starting = services.checkout.start({
      workspaceId: workspace.id,
      planKey: plan.key,
      period: body.period,
      currency,
      customer: {
        email: user.email,
        name: user.name,
        ...(phone ? { phone } : {}),
      },
      provider: capability.provider,
      flow: push ? "push" : "hosted",
      ...(push ? { push } : {}),
      returnUrl,
      ...(current ? { existingSubscriptionId: current.id } : {}),
      now: services.clock(),
    });
    const result = await starting.catch((error: unknown) => {
      if (error instanceof PaymentProviderError && error.code === "card_payments_disabled") {
        // The account cannot take cards: stop offering one, and say it in our own words.
        cardCache.set(services.provider, { at: Date.now(), open: false });
        throw new HttpError(
          409,
          "card_not_available",
          "Card payment is not open yet. Nothing was charged. Pay with mobile money instead."
        );
      }
      throw error;
    });

    if (body.acceptedTerms) {
      await services.store.appendAudit({
        workspaceId: workspace.id,
        actor: user.id,
        action: "terms.accepted",
        detail: { document: "sales", version: body.acceptedTerms, intentId: result.intentId },
      });
    }

    // A card payment needs the hosted page. If this billing period already has a push
    // payment open, the engine reuses it (one charge per period) and there is no page to
    // send the payer to: say so instead of answering as if a card page were waiting.
    if (
      body.method === "card" &&
      capability.provider !== "sandbox" &&
      (!result.checkoutUrl || result.amount.currency !== currency)
    ) {
      throw new HttpError(
        409,
        "payment_in_progress",
        "A payment for this plan and period is already in progress. Follow it until it completes or expires.",
        { intentId: result.intentId, state: result.state }
      );
    }

    return c.json(
      {
        intent: {
          id: result.intentId,
          state: result.state,
          amount: { currency: result.amount.currency, minor: result.amount.minor.toString() },
          idempotencyKey: result.idempotencyKey,
          provider: capability.provider,
          automatedRenewal: result.automatedRenewal,
        },
        // The sandbox provider's synthetic URL has no hosted page. Returning it
        // would send an integrator to a 404, so the sandbox answers with
        // instructions and the control surface instead.
        ...(result.checkoutUrl && capability.provider !== "sandbox"
          ? { redirectUrl: result.checkoutUrl }
          : {}),
        ...(result.instructions ? { instructions: result.instructions } : {}),
      },
      201
    );
  });

  /**
   * What the checkout page may offer. Card is always the provider's hosted page; the
   * page never shows a field for a card number. Mobile money lists the networks the
   * provider itself returns, never a hard-coded list.
   */
  app.get("/checkout/methods", async (c) => {
    await requireWorkspace(c, services, c.req.query("workspaceId"));
    const capability = services.provider.getCapabilities();
    const sandbox = capability.provider === "sandbox";
    const card = cardOpenFor(services);
    let networks: PaymentNetwork[] = [];
    let networksUnavailable = false;
    if (capability.pushToPhone) {
      try {
        networks = await networksFor(services);
      } catch {
        networksUnavailable = true;
      }
    }
    const countries = [...new Set(networks.map((network) => network.country))].filter((country) =>
      capability.countries.includes(country)
    );
    return c.json({
      provider: capability.provider,
      providerName: capability.displayName,
      sandbox,
      paymentAvailable: paymentsOpen(services, c.get("user")),
      currencies: capability.currencies,
      card: {
        available: await card,
        currencies: capability.cardCurrencies ?? capability.currencies,
      },
      mobileMoney: {
        available: capability.pushToPhone && networks.length > 0,
        ...(networksUnavailable ? { reason: "networks_unavailable" } : {}),
        countries,
        networks: networks.filter((network) => countries.includes(network.country)),
      },
    });
  });

  /**
   * Poll a payment. The server verifies with the provider; the browser cannot turn
   * this into a success by asking politely. `entitled` is resolved from the
   * subscription row after finalisation, never from the request.
   */
  app.get("/checkout/:intentId", async (c) => {
    const { workspace } = await requireWorkspace(c, services, c.req.query("workspaceId"));
    const intent = await services.billing.getIntent(c.req.param("intentId"));
    if (!intent || intent.workspaceId !== workspace.id) {
      throw new HttpError(404, "intent_not_found", "Payment attempt not found.");
    }

    const mayAsk =
      isSandbox(services.provider) ||
      (pollPerPayment.check(intent.id).allowed && pollBudget.check("all").allowed);
    if (!intent.credited && intent.providerReference && mayAsk) {
      try {
        const { outcome } = await services.checkout.finalize(intent.id, { source: "return" });
        // Often the first to know: without this the receipt waited for the daily pass.
        if (outcome === "credited" || outcome === "failed") {
          afterResponse(
            c,
            notifyFinalize(services, workspace.id, outcome, intent.planKey, intent.id)
          );
        }
      } catch {
        // Provider unreachable: report pending and let the webhook/reconciliation finish.
      }
    }

    const fresh = (await services.billing.getIntent(intent.id)) ?? intent;
    const effective = await resolveEntitlements(services.billing, workspace.id, services.clock());
    const entitled = fresh.credited && effective.entitled && effective.planKey === fresh.planKey;

    const receipt = fresh.credited ? await services.billing.findInvoiceByIntent(fresh.id) : null;
    return c.json({
      intentId: fresh.id,
      ...(receipt ? { receiptId: receipt.id } : {}),
      state: fresh.state,
      planKey: fresh.planKey,
      period: fresh.period,
      amount: { currency: fresh.currency, minor: fresh.amountMinor },
      sandbox: isSandbox(services.provider),
      ...(fresh.failureReason ? { providerStatus: fresh.failureReason } : {}),
      verifiedAt: fresh.credited ? fresh.updatedAt : undefined,
      entitled,
      message: messageFor(fresh.state, entitled),
      nextAction: nextActionFor(fresh.state, entitled),
      // The sandbox URL is synthetic and has no page behind it (see /checkout/start).
      ...(fresh.providerCheckoutUrl && !isSandbox(services.provider)
        ? { redirectUrl: fresh.providerCheckoutUrl }
        : {}),
    });
  });

  /**
   * Sandbox control surface. Present only when the deployment runs the sandbox
   * provider; a production SasPay deployment answers 404 here.
   */
  app.post("/checkout/:intentId/sandbox/settle", async (c) => {
    // Two conditions, both required: the provider must be the sandbox, and the deployment
    // must allow settling it. Production is refused unless ALLOW_SANDBOX_BILLING=true —
    // otherwise a missing SASPAY_API_KEY is a free upgrade path for any workspace owner.
    if (!isSandbox(services.provider) || !sandboxBillingAllowed(services)) {
      throw new HttpError(
        404,
        "not_found",
        "The sandbox control surface is not available on this deployment."
      );
    }
    const { workspace } = await requireWorkspace(c, services, c.req.query("workspaceId"), [
      "owner",
      "admin",
    ]);
    const intent = await services.billing.getIntent(c.req.param("intentId"));
    if (!intent || intent.workspaceId !== workspace.id) {
      throw new HttpError(404, "intent_not_found", "Payment attempt not found.");
    }
    if (!intent.providerReference)
      throw new HttpError(409, "no_provider_reference", "This attempt has no provider session.");
    const body = await readBody(c, settleSchema);
    // The settled reference carries the outcome. Persist it before verifying: a Worker
    // isolate may not share the sandbox provider's in-memory transaction map.
    intent.providerReference = services.provider.settle(intent.providerReference, body.outcome, {
      amount: Money.of(intent.currency, BigInt(intent.amountMinor)),
    });
    await services.billing.saveIntent(intent);
    const result = await services.checkout.finalize(intent.id, { source: "return" });
    // The billing engine writes the real audit row (finalize.credited or
    // finalize.payment_failed). Project it into the inbox of the workspace members.
    if (result.outcome === "credited" || result.outcome === "failed") {
      await notifyFinalize(services, workspace.id, result.outcome, intent.planKey, intent.id);
    }
    return c.json({ outcome: result.outcome, state: result.intent.state });
  });

  // --------------------------------------------------------------- summary

  app.get("/billing", async (c) => {
    const { workspace } = await requireWorkspace(c, services, c.req.query("workspaceId"));
    const snapshot = await services.meter.snapshot(workspace.id, services.clock());
    const subscription = await subscriptionView(services, workspace.id, snapshot.entitlements);
    const invoices = await services.billing.listInvoices(workspace.id);
    const intents = await services.billing.listIntents(workspace.id);
    const capabilities = services.provider.getCapabilities();

    return c.json({
      subscription: subscription.view,
      entitlements: entitlementMap(subscription.effective),
      usage: usageCounters(subscription.effective, snapshot.usage),
      provider: {
        name: capabilities.displayName,
        slug: capabilities.provider,
        automatedRecurring: capabilities.automatedRecurring,
        refunds: capabilities.refunds,
        currencies: capabilities.currencies,
        webhookSignatureScheme: capabilities.webhookSignatureScheme,
        notes: capabilities.notes,
      },
      payments: intents.slice(0, 20).map((intent) => ({
        id: intent.id,
        state: intent.state,
        planKey: intent.planKey,
        period: intent.period,
        amount: { currency: intent.currency, minor: intent.amountMinor },
        providerReference: intent.providerReference,
        credited: intent.credited,
        createdAt: intent.createdAt,
        updatedAt: intent.updatedAt,
        ...(intent.failureReason ? { failureReason: intent.failureReason } : {}),
      })),
      invoices,
    });
  });

  /** One receipt, only for a member of the workspace that paid. */
  const receiptOf = async (c: Context<AppEnv>) => {
    const { workspace } = await requireWorkspace(c, services, c.req.query("workspaceId"));
    const invoice = await services.billing.getInvoice(c.req.param("invoiceId") ?? "");
    if (!invoice || invoice.workspaceId !== workspace.id) {
      throw new HttpError(404, "receipt_not_found", "Receipt not found.");
    }
    return invoice;
  };

  app.get("/billing/invoices/:invoiceId", async (c) => c.json({ invoice: await receiptOf(c) }));

  app.get("/billing/invoices/:invoiceId/receipt.pdf", async (c) => {
    const invoice = await receiptOf(c);
    const locale = c.req.query("locale") === "en" ? "en" : "fr";
    const rows = receiptRows(invoice, { operator: services.operator, locale });
    return new Response(receiptPdf(rows, invoice.number), {
      headers: {
        "content-type": "application/pdf",
        "content-disposition": `attachment; filename="${invoice.number}.pdf"`,
        "cache-control": "private, no-store",
      },
    });
  });

  /**
   * Start the trial the catalogue already advertises.
   *
   * `plan.trialDays` has been in the plan seeds (14 days) and `startTrial` has been in
   * the billing engine since the beginning, but no route exposed it: the trial was a
   * number in a catalogue nobody could act on. This is that route, and it is
   * deliberately narrow.
   *
   *   - **Once per workspace, ever.** The engine enforces it and returns null; the
   *     route turns that into a 409 that says so, rather than silently extending.
   *   - **No payment method.** A trial that needs a card is a subscription with a
   *     delay, and this deployment cannot auto-charge anyway (SasPay is prepaid).
   *   - **It is a real subscription row**, state TRIALING, so every gate in the product
   *     resolves it through the same entitlements code as a paid plan. Nothing about
   *     the trial is special-cased downstream.
   */
  app.post("/billing/trial", async (c) => {
    const body = await readBody(c, startTrialSchema);
    const { workspace } = await requireWorkspace(c, services, body.workspaceId, ["owner", "admin"]);
    const user = c.get("user");

    const plan = findPlan(body.planKey);
    if (!plan) throw new HttpError(404, "unknown_plan", `No plan named ${body.planKey}.`);
    if (!plan.active || !plan.publiclyAvailable) {
      throw new HttpError(
        400,
        "plan_not_purchasable",
        "This plan is not available for self-serve checkout."
      );
    }
    if (plan.trialDays <= 0) {
      throw new HttpError(
        400,
        "trial_not_offered",
        `${plan.name} does not include a trial period.`
      );
    }

    const live = await services.billing.liveSubscription(workspace.id);
    if (live?.provider === "paddle") {
      throw new HttpError(
        409,
        "paddle_managed",
        "This subscription is billed by Paddle (card / PayPal). Manage it from the Paddle customer portal."
      );
    }
    const existing = await resolveEntitlements(services.billing, workspace.id, services.clock());
    if (existing.entitled) {
      throw new HttpError(
        409,
        "already_subscribed",
        `This workspace already has access through ${existing.planName}.`
      );
    }

    const subscription = await services.checkout.startTrial({
      workspaceId: workspace.id,
      planKey: plan.key,
      customer: { email: user.email, name: user.name },
      provider: services.provider.getCapabilities().provider,
      now: services.clock(),
    });

    if (!subscription) {
      // The engine refuses a second trial. Saying "already used" is the honest answer;
      // extending it silently would make the one-trial rule a lie.
      throw new HttpError(
        409,
        "trial_already_used",
        "This workspace has already used its trial period."
      );
    }

    return c.json(
      {
        subscription: {
          planKey: subscription.planKey,
          state: subscription.state,
          trialEndsAt: subscription.trialEndsAt,
        },
        trialDays: plan.trialDays,
      },
      201
    );
  });

  app.post("/billing/cancel", async (c) => {
    const body = await readBody(c, cancelSchema);
    const { workspace } = await requireWorkspace(c, services, body.workspaceId, ["owner", "admin"]);
    const subscription = await services.billing.liveSubscription(workspace.id);
    if (!subscription)
      throw new HttpError(409, "no_subscription", "There is no paid subscription to cancel.");
    if (subscription.provider === "paddle") {
      throw new HttpError(
        409,
        "paddle_managed",
        "This subscription is billed by Paddle (card / PayPal). Cancel it from the Paddle customer portal."
      );
    }

    const now = services.clock();
    // Without a running period there is nothing to keep until its end: it stops now.
    const atPeriodEnd =
      body.atPeriodEnd &&
      grantsAccess(
        subscription.state,
        now,
        new Date(subscription.currentPeriodEnd),
        subscription.trialEndsAt ? new Date(subscription.trialEndsAt) : null
      );
    const nextState = atPeriodEnd ? "CANCEL_AT_PERIOD_END" : "CANCELLED";
    if (subscription.state !== nextState)
      assertSubscriptionTransition(subscription.state, nextState);
    await services.billing.saveSubscription({
      ...subscription,
      state: nextState,
      cancelAtPeriodEnd: atPeriodEnd,
      pendingPlanKey: null,
      updatedAt: iso(now),
    });
    await services.store.appendAudit({
      workspaceId: workspace.id,
      actor: c.get("user").id,
      action: atPeriodEnd
        ? "subscription.cancel_at_period_end"
        : "subscription.cancelled_immediately",
      detail: {
        subscriptionId: subscription.id,
        planKey: subscription.planKey,
        accessEndsAt: subscription.currentPeriodEnd,
      },
    });

    return c.json({
      state: nextState,
      // The customer already paid for this period; say so rather than revoking it.
      accessEndsAt: atPeriodEnd ? subscription.currentPeriodEnd : iso(now),
      message: atPeriodEnd
        ? `Cancellation recorded. You keep ${subscription.planKey} access until ${subscription.currentPeriodEnd}, and no further charge will be made.`
        : "Subscription cancelled immediately. Your data is kept and your workspace resolves to the Free plan.",
    });
  });

  app.post("/billing/change-plan", async (c) => {
    const body = await readBody(c, changePlanSchema);
    const { workspace } = await requireWorkspace(c, services, body.workspaceId, ["owner", "admin"]);
    const target = findPlan(body.planKey);
    if (!target) throw new HttpError(404, "unknown_plan", `No plan named ${body.planKey}.`);
    const subscription = await services.billing.liveSubscription(workspace.id);
    if (!subscription)
      throw new HttpError(409, "no_subscription", "There is no subscription to change.");
    if (subscription.provider === "paddle") {
      throw new HttpError(
        409,
        "paddle_managed",
        "This subscription is billed by Paddle (card / PayPal). Change it from the Paddle customer portal."
      );
    }
    if (subscription.planKey === target.key) {
      return c.json({ mode: "none", message: `Already on ${target.name}.` });
    }
    if (planRank(target.key) > planRank(subscription.planKey)) {
      return c.json({
        mode: "checkout_required",
        message: `Start a checkout for ${target.name}: upgrades are effective only after the payment is verified.`,
        planKey: target.key,
      });
    }

    // A downgrade is queued and applied by the next verified payment, never mid-period.
    await services.billing.saveSubscription({
      ...subscription,
      pendingPlanKey: target.key,
      cancelAtPeriodEnd: true,
      updatedAt: iso(services.clock()),
    });
    await services.store.appendAudit({
      workspaceId: workspace.id,
      actor: c.get("user").id,
      action: "subscription.downgrade_queued",
      detail: {
        from: subscription.planKey,
        to: target.key,
        effectiveAt: subscription.currentPeriodEnd,
      },
    });
    return c.json({
      mode: "queued",
      effectiveAt: subscription.currentPeriodEnd,
      message: `${target.name} will start at the end of the current period (${subscription.currentPeriodEnd}). You keep ${subscription.planKey} until then.`,
    });
  });

  // -------------------------------------------------------------- API keys

  app.get("/api-keys", async (c) => {
    const { workspace } = await requireWorkspace(c, services, c.req.query("workspaceId"), [
      "owner",
      "admin",
    ]);
    const keys = await services.store.listApiKeys(workspace.id);
    // Never return the hash; it is not a credential the client can use.
    return c.json({
      items: keys.map((key) => ({
        id: key.id,
        label: key.label,
        prefix: key.prefix,
        projectId: key.projectId,
        scopes: key.scopes,
        createdAt: key.createdAt,
        lastUsedAt: key.lastUsedAt,
        revokedAt: key.revokedAt,
        expiresAt: key.expiresAt,
      })),
    });
  });

  app.post("/api-keys", async (c) => {
    const body = await readBody(c, apiKeySchema);
    const { workspace } = await requireWorkspace(c, services, body.workspaceId, ["owner", "admin"]);

    const effective = await resolveEntitlements(services.billing, workspace.id, services.clock());
    const decision = checkEntitlement(effective, { key: "api_access" });
    if (!decision.allowed) {
      throw new HttpError(
        403,
        "api_access_not_included",
        `API access is not included in ${effective.planName}.`,
        {
          ...(decision.requiredPlanKey ? { requiredPlanKey: decision.requiredPlanKey } : {}),
        }
      );
    }
    if (body.projectId) {
      const project = await services.store.getProject(workspace.id, body.projectId);
      if (!project)
        throw new HttpError(404, "project_not_found", "Project not found in this workspace.");
    }

    const { token, tokenHash, prefix } = await createApiKeyToken();
    const key = await services.store.createApiKey({
      workspaceId: workspace.id,
      ...(body.projectId ? { projectId: body.projectId } : {}),
      label: body.label,
      prefix,
      tokenHash,
      scopes: body.scopes,
    });
    await services.store.appendAudit({
      workspaceId: workspace.id,
      actor: c.get("user").id,
      action: "api_key.created",
      detail: { keyId: key.id, label: key.label, scopes: key.scopes },
    });
    await notifyLatestAudit(services, workspace.id, "api_key.created");

    return c.json(
      {
        id: key.id,
        label: key.label,
        prefix: key.prefix,
        scopes: key.scopes,
        createdAt: key.createdAt,
        token,
        warning: "This token is shown once. Store it in CI secrets; it cannot be recovered later.",
      },
      201
    );
  });

  app.delete("/api-keys/:keyId", async (c) => {
    const { workspace } = await requireWorkspace(c, services, c.req.query("workspaceId"), [
      "owner",
      "admin",
    ]);
    const revoked = await services.store.revokeApiKey(workspace.id, c.req.param("keyId"));
    if (!revoked)
      throw new HttpError(404, "api_key_not_found", "API key not found or already revoked.");
    await services.store.appendAudit({
      workspaceId: workspace.id,
      actor: c.get("user").id,
      action: "api_key.revoked",
      detail: { keyId: c.req.param("keyId") },
    });
    await notifyLatestAudit(services, workspace.id, "api_key.revoked");
    return c.json({ ok: true });
  });

  return app;
}

/** Project the audit row a route has just committed into the workspace inbox. */
async function notifyLatestAudit(
  services: Services,
  workspaceId: string,
  action: string
): Promise<void> {
  const rows = await services.db
    .prepare(
      "SELECT id FROM audit_logs WHERE workspace_id = ? AND action = ? ORDER BY at DESC LIMIT 1"
    )
    .bind(workspaceId, action)
    .all<{ id: string }>();
  const auditId = rows[0]?.id;
  if (auditId) await notifyAudit(services, workspaceId, auditId);
}

/** Plans are public: the marketing page and the dashboard read the same catalogue. */
export function planRoutes(services: Services): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  const capabilities = services.provider.getCapabilities();
  app.get("/plans", async (c) => {
    const currency = c.req.query("currency")?.toUpperCase() ?? "USD";
    return c.json({
      items: (await import("@proofcore/billing")).plansForDisplay(),
      displayCurrency: findPrice("developer", currency, "monthly") ? currency : "USD",
      recurringSupported: capabilities.automatedRecurring,
      provider: capabilities.provider,
      // `currencies` is what the configured gateway can actually charge, which is not the
      // same as what the catalogue displays. The onboarding journey names a currency when
      // it starts a checkout, and sending one the provider refuses fails before the
      // provider is even called (`no_chargeable_currency`).
      currencies: capabilities.currencies,
      // A deployment whose provider is the sandbox cannot take money. Saying so here keeps
      // the journey from offering "pay now" as if a card were going to be charged. This is
      // the condition `/checkout/start` enforces, read from the same helper rather than
      // restated: a second copy would eventually disagree with the one that refuses.
      paymentAvailable: paymentsOpen(services),
      billingModelNote: capabilities.automatedRecurring
        ? "Recurring charges are supported by the configured provider."
        : `The configured provider (${capabilities.displayName}) cannot charge a saved mandate on a schedule. Paid plans are prepaid periods renewed manually; no automatic renewal is implied.`,
    });
  });
  return app;
}

/** Local/test deployments settle the sandbox freely; production needs an explicit opt-in. */
/**
 * Find the billing audit row written by the finalisation just performed and project it.
 * The action is the authority: a payment is only called credited when the billing engine
 * wrote `finalize.credited`, never from a browser redirect or a provider claim.
 */
export async function notifyFinalize(
  services: Services,
  workspaceId: string,
  outcome: "credited" | "failed",
  planKey: string,
  intentId: string
): Promise<void> {
  // The payment is already recorded: a mail problem must never undo or hide it. The daily
  // sweep sends again whatever did not leave.
  await (outcome === "credited" ? sendReceiptEmail : sendPaymentFailedEmail)(
    services,
    intentId
  ).catch((error: unknown) => {
    console.error("[mail] payment e-mail failed", error instanceof Error ? error.message : error);
  });
  const action = outcome === "credited" ? "finalize.credited" : "finalize.payment_failed";
  const rows = await services.db
    .prepare(
      "SELECT id FROM audit_logs WHERE workspace_id = ? AND action = ? ORDER BY at DESC LIMIT 1"
    )
    .bind(workspaceId, action)
    .all<{ id: string }>();
  const auditId = rows[0]?.id;
  if (!auditId) return;
  await notifyAudit(services, workspaceId, auditId, {
    kind: outcome === "credited" ? "payment.credited" : "payment.failed",
    title: outcome === "credited" ? "Payment verified" : "Payment failed",
    body:
      outcome === "credited"
        ? `Payment for ${planKey} was verified and credited.`
        : `The payment for ${planKey} was not credited. No paid access was granted.`,
    link: "/app/billing",
  });
}

/**
 * The provider's networks, cached for ten minutes per provider instance: the list is a
 * reference table, and the checkout page must not call the provider on every render.
 */
const networkCache = new WeakMap<object, { at: number; networks: PaymentNetwork[] }>();
async function networksFor(services: Services): Promise<PaymentNetwork[]> {
  const provider = services.provider;
  if (!provider.listNetworks) return [];
  const cached = networkCache.get(provider);
  const now = Date.now();
  if (cached && now - cached.at < 10 * 60_000) return cached.networks;
  const networks = await provider.listNetworks();
  networkCache.set(provider, { at: now, networks });
  return networks;
}

/**
 * Whether to offer the card. The provider may open it account by account, so it is asked,
 * and the answer kept ten minutes: the card appears by itself once the account gets it. A
 * provider that cannot answer hides nothing, since it refuses a closed card by itself.
 */
const cardCache = new WeakMap<object, { at: number; open: boolean }>();
async function cardOpenFor(services: Services): Promise<boolean> {
  const provider = services.provider;
  const capability = provider.getCapabilities();
  if (!capability.card || !capability.hostedCheckout) return false;
  if (!provider.cardOpen) return true;
  const cached = cardCache.get(provider);
  if (cached && Date.now() - cached.at < 10 * 60_000) return cached.open;
  try {
    const open = await provider.cardOpen();
    cardCache.set(provider, { at: Date.now(), open });
    return open;
  } catch {
    return cached?.open ?? true;
  }
}

/** `user`: who is asking. In production, only an operator may pay with test money. */
function paymentsOpen(services: Services, user?: UserRecord): boolean {
  const capability = services.provider.getCapabilities();
  if (capability.live) return mayTakeMoney(services.operator);
  if (sandboxBillingAllowed(services)) return true;
  return (
    capability.provider !== "sandbox" && user !== undefined && isOperator(services.config, user)
  );
}

function sandboxBillingAllowed(services: Services): boolean {
  return services.config.environment !== "production" || services.config.allowSandboxBilling;
}

function chooseCurrency(
  planKey: string,
  period: BillingPeriod,
  requested: string | undefined,
  supported: readonly string[]
): string | null {
  // No currency asked for: take the provider's own order. A hard-coded list would keep
  // proposing a currency the provider cannot charge, and would forget every currency
  // added to the catalogue later (XAF, GBP).
  const candidates = requested ? [requested.toUpperCase()] : [...supported];
  for (const currency of candidates) {
    if (!supported.includes(currency)) continue;
    if (findPrice(planKey, currency, period)) return currency;
  }
  return null;
}

function messageFor(state: string, entitled: boolean): string {
  if (entitled) return "Payment verified. Your plan is active.";
  switch (state) {
    case "PENDING":
    case "PROCESSING":
      return "The provider has not confirmed this payment yet. This page will show the verified state when it arrives.";
    case "FAILED":
      return "The provider reports this payment as failed. No paid access was granted.";
    case "CANCELLED":
      return "The payment was cancelled. No paid access was granted.";
    case "EXPIRED":
      return "The payment session expired. Start a new checkout to try again.";
    case "SUCCEEDED":
      return "The provider confirms the payment, but the subscription is not entitled yet (period ended or state changed). Contact support with this payment reference.";
    default:
      return "Payment has not been verified yet.";
  }
}

function nextActionFor(
  state: string,
  entitled: boolean
): "none" | "verify" | "retry" | "manual_renewal" | "contact_support" {
  if (entitled) return "none";
  if (state === "PENDING" || state === "PROCESSING" || state === "CREATED") return "verify";
  if (state === "FAILED" || state === "EXPIRED" || state === "CANCELLED") return "retry";
  if (state === "SUCCEEDED") return "contact_support";
  return "none";
}
