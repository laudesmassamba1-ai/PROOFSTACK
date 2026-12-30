import { ChevronDown, Loader2, ReceiptText, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { Empty, ErrorState, Loading, StatusBadge } from "../../components/app/ui.js";
import { useI18n } from "../../i18n/index.js";
import { PageHeader } from "../../layouts/AppLayout.js";
import { type ApiError, apiFetch, postJson } from "../../lib/api.js";
import { periodLabel, planLabel, providerNote } from "../../lib/appLabels.js";
import { errorText } from "../../lib/errorText.js";
import { formatDate, formatDay, formatMinor } from "../../lib/format.js";
import { hasPaddleConfig, loadPaddle, onPaddleEvent } from "../../lib/paddle.js";
import { useSession } from "../../lib/session.js";

type BillingPeriod = "monthly" | "yearly";

/**
 * Billing.
 *
 * The page's job is to tell the truth about money, which mostly means being explicit
 * about what is *not* true yet:
 *
 *   - a plan is active only when a verified payment says so, and the page reads the
 *     server's verdict rather than inferring one from a redirect;
 *   - when the configured provider cannot auto-charge (SasPay cannot), the page says
 *     "prepaid, renew manually" instead of showing a renewal that will never happen;
 *   - a receipt is labelled a receipt, not a tax invoice;
 *   - every action is a real request, and a failure is shown as a failure.
 */

interface BillingData {
  subscription: {
    planKey: string;
    planName: string;
    entitled: boolean;
    state: string;
    reason: string | null;
    period: "monthly" | "yearly" | null;
    currency: string | null;
    amountMinor: string | null;
    currentPeriodStart: string | null;
    currentPeriodEnd: string | null;
    accessEndsAt: string | null;
    cancelAtPeriodEnd: boolean;
    pendingPlanKey: string | null;
    recurringSupported: boolean;
    renewalDueAt: string | null;
    renewable?: boolean;
    provider: string;
  };
  entitlements: Record<string, number | boolean>;
  usage: { key: string; label: string; used: number; limit: number; counted: string }[];
  provider: {
    name: string;
    slug: string;
    automatedRecurring: boolean;
    refunds: boolean;
    currencies: string[];
    webhookSignatureScheme: string;
    notes: string[];
  };
  payments: {
    id: string;
    state: string;
    planKey: string;
    period: string;
    amount: { currency: string; minor: string };
    providerReference: string | null;
    credited: boolean;
    createdAt: string;
    updatedAt: string;
    failureReason?: string;
  }[];
  invoices: {
    id: string;
    number: string;
    status: string;
    currency: string;
    total: { currency: string; minor: string };
    issuedAt: string;
    periodStart: string;
    periodEnd: string;
    documentKind: string;
    taxNote?: string;
  }[];
}

/**
 * Paddle, when this deployment sells through Paddle. Read from the local
 * mirror via /api/v1/paddle/access; the portal URL is minted per click, never
 * stored. When Paddle is not configured, `configured` is false and the section
 * stays out of the page entirely.
 */
interface PaddleWorkspaceAccess {
  entitled: boolean;
  status: string;
  customerId: string | null;
  subscriptionId: string | null;
  planKey: string | null;
  period: BillingPeriod | null;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
}

interface PaddleAccess {
  configured: boolean;
  entitled: boolean;
  status: string;
  customerId: string | null;
  subscriptionId: string | null;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  prices: Record<string, Record<BillingPeriod, string>>;
  environment: "sandbox" | "production" | null;
  userId: string | null;
  workspace?: PaddleWorkspaceAccess;
}

interface PlanOption {
  key: string;
  name: string;
  rank: number;
  description: string;
  prepaidOnly: boolean;
  trialDays?: number;
  publiclyAvailable?: boolean;
  /** The limits the server enforces, so the comparison below cannot drift from them. */
  entitlements?: Record<string, number | boolean>;
  prices: {
    id: string;
    period: "monthly" | "yearly";
    amount: { currency: string; minor: string };
  }[];
}

/**
 * Billing usage rows, in the reader's language.
 *
 * The API labels its counters in English because the CLI, the webhook payloads and the
 * operator console all read them; the billing page is the only bilingual surface that
 * prints them. Mapping by key keeps a new counter from silently leaking English into a
 * French table — which is exactly what happened to `monthly_ai_audits`.
 */
const USAGE_COPY: Record<
  string,
  { fr: { label: string; counted: string }; en: { label: string; counted: string } }
> = {
  monthly_test_runs: {
    fr: {
      label: "Tests exécutés",
      counted: "Un test réessayé ne compte qu'une fois.",
    },
    en: {
      label: "Test runs",
      counted: "A retried run counts once.",
    },
  },
  monthly_ai_audits: {
    fr: {
      label: "Audits IA",
      counted: "Un audit réessayé ne compte qu'une fois.",
    },
    en: {
      label: "AI audits",
      counted: "A retried audit counts once.",
    },
  },
  project_limit: {
    fr: { label: "Projets", counted: "Projets ouverts en ce moment." },
    en: { label: "Projects", counted: "Projects open right now." },
  },
};

function usageCopy(
  key: string,
  fallbackCounted: string,
  fr: boolean
): { label: string; counted: string } {
  const entry = USAGE_COPY[key];
  if (entry) return fr ? entry.fr : entry.en;
  // Unknown counter (added server-side, not yet translated): keep the API's own words
  // rather than inventing a French sentence that might say the wrong thing.
  return { label: key, counted: fallbackCounted };
}

/**
 * The price for a period in a currency the configured provider can actually charge.
 *
 * SasPay declares XOF/XAF only; the catalogue also carries USD and EUR for display.
 * Sending the first catalogue price (USD) made every test/live SasPay checkout fail with
 * `no_chargeable_currency` before the provider was even called. Card and PayPal through
 * Paddle always sell the USD price of the same plan and period.
 */
function priceFor(
  plan: PlanOption,
  currencies: readonly string[],
  period: BillingPeriod
): PlanOption["prices"][number] | undefined {
  return plan.prices.find(
    (price) => price.period === period && currencies.includes(price.amount.currency)
  );
}

/** What separates one plan from the next, in the order a buyer asks. */
const PLAN_FACTS: { key: string; fr: string; en: string; unit?: { fr: string; en: string } }[] = [
  { key: "project_limit", fr: "Projets", en: "Projects" },
  { key: "monthly_test_runs", fr: "Tests par mois", en: "Test runs a month" },
  { key: "monthly_ai_audits", fr: "Audits IA par mois", en: "AI audits a month" },
  { key: "team_members", fr: "Personnes à inviter", en: "People to invite" },
  {
    key: "report_retention_days",
    fr: "Historique",
    en: "History",
    unit: { fr: " jours", en: " days" },
  },
  { key: "api_access", fr: "Accès à l'API", en: "API access" },
];

function factValue(value: number | boolean, unit: string, fr: boolean): string {
  if (typeof value === "boolean") return value ? (fr ? "Oui" : "Yes") : fr ? "Non" : "No";
  if (value === -1) return fr ? "Illimité" : "Unlimited";
  return `${value.toLocaleString(fr ? "fr-FR" : "en-US")}${unit}`;
}

/** True when every counter already used fits under this plan's own limit. */
function coversUsage(plan: PlanOption, usage: BillingData["usage"]): boolean {
  return usage.every((counter) => {
    const limit = plan.entitlements?.[counter.key];
    return typeof limit !== "number" || limit === -1 || limit >= counter.used;
  });
}

const PLAN_COPY_FR: Record<string, string> = {
  starter: "Tous les modules et le CLI, pour commencer.",
  developer: "Toute la profondeur des modules, l'API et GitHub.",
  team: "Espaces partagés et rapports à remettre à vos clients.",
  agency: "Dix espaces clients et une assistance prioritaire.",
  enterprise: "Espaces et membres illimités, avec un contact dédié.",
};

export function Billing() {
  const { workspaceId, user } = useSession();
  const navigate = useNavigate();
  const { locale, t } = useI18n();
  const fr = locale === "fr";
  const [paddleAccess, setPaddleAccess] = useState<PaddleAccess | null>(null);
  const [portalBusy, setPortalBusy] = useState(false);
  const [billingPeriod, setBillingPeriod] = useState<BillingPeriod>("monthly");
  const [checkoutBusy, setCheckoutBusy] = useState<string | null>(null);
  const [cardCompleted, setCardCompleted] = useState(false);
  const [checkoutNote, setCheckoutNote] = useState<{
    tone: "ok" | "bad" | "info";
    text: string;
  } | null>(null);
  const cardConfigured = hasPaddleConfig(import.meta.env);
  const [data, setData] = useState<BillingData | null>(null);
  const [plans, setPlans] = useState<PlanOption[]>([]);
  const [error, setError] = useState<ApiError | Error | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: "ok" | "bad"; text: string } | null>(null);
  const [trialBusy, setTrialBusy] = useState<string | null>(null);
  const load = useCallback(async () => {
    if (!workspaceId) return;
    setError(null);
    try {
      const [billing, planList, paddle] = await Promise.all([
        apiFetch<BillingData>(`/api/v1/billing?workspaceId=${workspaceId}`),
        apiFetch<{ items: PlanOption[] }>("/api/v1/plans"),
        // Best-effort: an unconfigured Paddle answers 200 with configured:false,
        // and a failed mirror read must not take the whole billing page down.
        apiFetch<PaddleAccess>(
          `/api/v1/paddle/access?workspaceId=${encodeURIComponent(workspaceId)}`
        ).catch(() => null),
      ]);
      setData(billing);
      setPlans(planList.items);
      setPaddleAccess(paddle);
    } catch (caught) {
      setError(caught as ApiError);
    }
  }, [workspaceId]);

  useEffect(() => {
    void load();
  }, [load]);

  /**
   * A paywall links here with the plan it recommended, so the person lands on the
   * offer they were just shown rather than on a catalogue they have to re-read. The
   * card is highlighted and scrolled to; nothing is bought without a click.
   */
  const [search] = useSearchParams();
  const wantedPlan = search.get("plan");
  const wantedRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    // The cards exist only once the catalogue is loaded: without this check the effect ran
    // once, on an empty page, and the paywall link never scrolled anywhere.
    if (!wantedPlan || plans.length === 0 || !wantedRef.current) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    wantedRef.current.scrollIntoView({ block: "center", behavior: still ? "auto" : "smooth" });
  }, [wantedPlan, plans]);

  const act = useCallback(
    async (label: string, run: () => Promise<unknown>, success: string) => {
      setBusy(label);
      setNotice(null);
      try {
        await run();
        setNotice({ tone: "ok", text: success });
        await load();
      } catch (caught) {
        const message = caught instanceof Error ? caught.message : String(caught);
        setNotice({ tone: "bad", text: message });
      } finally {
        setBusy(null);
      }
    },
    [load]
  );

  /**
   * Open the Paddle-hosted customer portal. The server resolves the Paddle
   * customer from the session, mints a fresh session URL, and returns only
   * that URL; this page never passes a customer ID of its own.
   */
  const openPortal = async () => {
    setPortalBusy(true);
    setNotice(null);
    try {
      const { url } = await postJson<{ url: string }>("/api/v1/paddle/portal", {});
      window.location.href = url;
    } catch (caught) {
      const code = (caught as ApiError)?.code;
      setNotice({
        tone: "bad",
        text:
          code === "paddle_customer_missing"
            ? fr
              ? "Aucun client Paddle n'est lié à ce compte pour le moment. Abonnez-vous d'abord via la page de paiement."
              : "No Paddle customer is linked to this account yet. Start a subscription through checkout first."
            : code === "paddle_not_configured"
              ? fr
                ? "Paddle n'est pas configuré sur cette installation."
                : "Paddle is not configured on this deployment."
              : errorText(caught, fr),
      });
    } finally {
      setPortalBusy(false);
    }
  };

  /**
   * Paddle.js card checkout. Nothing is fetched from Paddle until the person clicks.
   * The overlay carries the signed-in user id in custom data so the webhook can link
   * the subscription to this account even if the billing email differs. On
   * `checkout.completed` the page polls /api/v1/paddle/access because the webhook
   * that grants access may arrive a moment after Paddle reports success.
   */
  useEffect(() => {
    onPaddleEvent((event) => {
      if (event.name === "checkout.completed") {
        setCardCompleted(true);
        setCheckoutNote({
          tone: "info",
          text: fr
            ? "Paiement accepté. Activation de l'abonnement en cours…"
            : "Payment accepted. Activating the subscription…",
        });
      }
    });
    return () => onPaddleEvent(null);
  }, [fr]);

  useEffect(() => {
    if (!cardCompleted || !workspaceId) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let attempts = 0;
    const poll = async () => {
      attempts += 1;
      const next = await apiFetch<PaddleAccess>(
        `/api/v1/paddle/access?workspaceId=${encodeURIComponent(workspaceId)}`
      ).catch(() => null);
      if (cancelled) return;
      if (next) setPaddleAccess(next);
      if (next?.workspace?.entitled ?? next?.entitled) {
        setCardCompleted(false);
        setCheckoutNote({
          tone: "ok",
          text: fr
            ? "Paiement confirmé : l'abonnement Paddle est actif."
            : "Payment confirmed: the Paddle subscription is active.",
        });
        await load();
        return;
      }
      if (attempts >= 20) {
        setCardCompleted(false);
        setCheckoutNote({
          tone: "info",
          text: fr
            ? "Paiement accepté ; l'activation prend plus de temps que prévu. Rechargez la page dans un instant."
            : "Payment accepted; activation is taking longer than expected. Reload the page shortly.",
        });
        return;
      }
      timer = setTimeout(() => void poll(), 1500);
    };
    void poll();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [cardCompleted, fr, load, workspaceId]);

  const startCardCheckout = async (plan: PlanOption) => {
    if (!user || !workspaceId) return;
    const priceId = paddleAccess?.prices?.[plan.key]?.[billingPeriod];
    if (!priceId) {
      setCheckoutNote({
        tone: "bad",
        text: fr
          ? "Aucun tarif Paddle n'est configuré pour cette offre et cette période."
          : "No Paddle price is configured for this plan and period.",
      });
      return;
    }
    setCheckoutBusy(plan.key);
    setCheckoutNote(null);
    try {
      const paddle = await loadPaddle(paddleCustomerId);
      paddle.Checkout.open({
        items: [{ priceId, quantity: 1 }],
        customData: {
          userId: user.id,
          workspaceId,
          planKey: plan.key,
          period: billingPeriod,
        },
        customer: { email: user.email },
        settings: {
          displayMode: "overlay",
          theme: "light",
          locale: locale === "fr" ? "fr" : "en",
        },
      });
    } catch (caught) {
      setCheckoutNote({ tone: "bad", text: errorText(caught, fr) });
    } finally {
      setCheckoutBusy(null);
    }
  };

  /**
   * The trial, started for real.
   *
   * The catalogue advertises `trialDays`; this is the click that turns it into a
   * TRIALING subscription row. No card, no fake countdown: the server decides whether
   * this workspace is still eligible, and a refusal is shown as a refusal.
   */
  const startTrial = async (plan: PlanOption) => {
    if (!workspaceId) return;
    setTrialBusy(plan.key);
    setNotice(null);
    try {
      const body = await postJson<{ trialDays: number; subscription: { trialEndsAt: string } }>(
        "/api/v1/billing/trial",
        { workspaceId, planKey: plan.key }
      );
      setNotice({
        tone: "ok",
        text: fr
          ? `Essai de ${body.trialDays} jours ouvert. Aucun débit, aucune carte enregistrée.`
          : `${body.trialDays}-day trial started. No charge, no card stored.`,
      });
      await load();
    } catch (caught) {
      const code = (caught as ApiError)?.code;
      setNotice({
        tone: "bad",
        text:
          code === "trial_already_used"
            ? fr
              ? "Cet espace a déjà utilisé son essai. Un essai ne se rejoue pas."
              : "This workspace has already used its trial. A trial does not replay."
            : code === "already_subscribed"
              ? fr
                ? "Cet espace a déjà un accès actif."
                : "This workspace already has active access."
              : caught instanceof Error
                ? caught.message
                : String(caught),
      });
    } finally {
      setTrialBusy(null);
    }
  };

  /**
   * An upgrade is a new charge, so it opens the checkout page. A downgrade is queued at the
   * API and takes effect at the period boundary. Sending both to change-plan would
   * produce an upgrade that is "scheduled" but never paid for.
   */
  const choosePlan = async (plan: PlanOption) => {
    if (!workspaceId) return;
    if (data?.subscription.provider === "paddle") {
      setNotice({
        tone: "bad",
        text: fr
          ? "Cet abonnement est géré par Paddle (carte / PayPal). Utilisez « Gérer mon abonnement Paddle » pour le modifier."
          : "This subscription is managed by Paddle (card / PayPal). Use “Manage my Paddle subscription” to change it.",
      });
      return;
    }
    const price = priceFor(plan, data?.provider.currencies ?? [], billingPeriod);
    if (!price) {
      setNotice({
        tone: "bad",
        text:
          billingPeriod === "yearly"
            ? fr
              ? "Aucun tarif annuel n'est configuré dans une devise acceptée par le fournisseur de paiement."
              : "No yearly price is configured in a currency the payment provider accepts."
            : fr
              ? "Aucun tarif mensuel n'est configuré dans une devise acceptée par le fournisseur de paiement."
              : "No monthly price is configured in a currency the payment provider accepts.",
      });
      return;
    }
    const isUpgrade = plan.rank > currentRank;
    if (!isUpgrade) {
      await act(
        plan.key,
        () => postJson("/api/v1/billing/change-plan", { workspaceId, planKey: plan.key }),
        fr
          ? `${plan.name} sera appliqué à la fin de cette période.`
          : `${plan.name} queued for the end of this period.`
      );
      return;
    }
    navigate(`/app/billing/checkout?plan=${plan.key}&period=${billingPeriod}`);
  };

  // No workspace means no request was made. A spinner would be a lie the user cannot
  // act on, so the page names the real state.
  if (!workspaceId) {
    return (
      <Empty
        title={fr ? "Aucun espace sélectionné" : "No workspace selected"}
        body={
          fr
            ? "Choisissez un espace dans l'en-tête, ou créez-en un. Rien n'est chargé avant ce choix."
            : "Pick a workspace in the header, or create one. Nothing is loaded until a workspace is chosen."
        }
        tester="empty"
      />
    );
  }
  if (error) return <ErrorState error={error} onRetry={() => void load()} />;
  if (!data) return <Loading label={fr ? "Chargement de la facturation…" : "Loading billing…"} />;

  const sub = data.subscription;
  const paddleManaged = sub.provider === "paddle";
  const wsPaddle = paddleAccess?.workspace ?? null;
  const paddleStatus = wsPaddle ? wsPaddle.status : (paddleAccess?.status ?? "none");
  const paddlePeriodEnd = wsPaddle
    ? wsPaddle.currentPeriodEnd
    : (paddleAccess?.currentPeriodEnd ?? null);
  const paddleCancelScheduled = wsPaddle
    ? wsPaddle.cancelAtPeriodEnd
    : (paddleAccess?.cancelAtPeriodEnd ?? false);
  const paddleCustomerId = wsPaddle?.customerId ?? paddleAccess?.customerId ?? null;
  const paddlePlanKey = wsPaddle?.planKey ?? null;
  const paddlePlanName = paddlePlanKey
    ? (plans.find((plan) => plan.key === paddlePlanKey)?.name ?? paddlePlanKey)
    : null;
  const paddleStatusText =
    paddleStatus === "active"
      ? fr
        ? "Abonnement Paddle actif"
        : "Active Paddle subscription"
      : paddleStatus === "trialing"
        ? fr
          ? "Essai Paddle en cours"
          : "Paddle trial in progress"
        : paddleStatus === "past_due"
          ? fr
            ? "Paiement Paddle en retard"
            : "Paddle payment past due"
          : paddleStatus === "paused"
            ? fr
              ? "Abonnement Paddle suspendu"
              : "Paddle subscription suspended"
            : paddleStatus === "canceled"
              ? fr
                ? "Abonnement Paddle annulé"
                : "Paddle subscription cancelled"
              : fr
                ? "Aucun abonnement Paddle actif"
                : "No active Paddle subscription";
  const cardPurchasable =
    paddleAccess?.configured === true && cardConfigured && !sub.entitled && !paddleManaged;
  const cardUnavailableReason =
    paddleAccess?.configured === true && !cardConfigured ? (
      <p className="ws-muted" role="status">
        {fr
          ? "Paiement par carte / PayPal indisponible : jeton client Paddle absent ou incohérent avec l'environnement."
          : "Card / PayPal payment is unavailable: Paddle client token is missing or does not match the environment."}
      </p>
    ) : null;
  const currentRank = plans.find((plan) => plan.key === sub.planKey)?.rank ?? 0;

  const offers = plans.filter(
    (plan) => plan.rank > 0 && (plan.publiclyAvailable || plan.key === sub.planKey)
  );
  const upgrades = offers
    .filter(
      (plan) =>
        plan.rank > currentRank &&
        priceFor(plan, data.provider.currencies ?? [], billingPeriod) !== undefined
    )
    .sort((a, b) => a.rank - b.rank);
  // One red button on the page. It goes to the offer a paywall just recommended, or else to
  // the first one above the current plan whose limits hold what was already used.
  const advised =
    upgrades.find((plan) => plan.key === wantedPlan) ??
    upgrades.find((plan) => coversUsage(plan, data.usage)) ??
    upgrades[0];
  const currentName = planLabel(sub.planKey, sub.planName, fr);

  return (
    <div className="scr scr-billing ws-enter">
      <PageHeader
        title={t("ws.billing.title")}
        description={t("ws.billing.description")}
        actions={
          <button
            type="button"
            className="app-btn"
            data-haptic="light"
            onClick={() => void load()}
            disabled={busy !== null}
          >
            <RefreshCw size={16} className={busy === "reload" ? "animate-spin" : ""} />{" "}
            {fr ? "Actualiser" : "Refresh"}
          </button>
        }
      />

      {notice ? (
        <p className="scr-note" data-tone={notice.tone} role="status">
          {notice.text}
        </p>
      ) : null}

      <section
        className="ws-panel scr-account"
        aria-label={fr ? "Offre et usage" : "Plan and usage"}
      >
        <div className="scr-current">
          <p className="ws-muted">{fr ? "Votre offre" : "Your plan"}</p>
          <p className="scr-current-name">
            {currentName}
            {sub.entitled || sub.state !== "NONE" ? <StatusBadge status={sub.state} /> : null}
          </p>
          <p className="ws-muted">
            {sub.entitled
              ? fr
                ? "L'accès payant est actif"
                : "Paid access is active"
              : sub.reason === "period_ended_awaiting_renewal"
                ? fr
                  ? `La période payée s'est terminée le ${formatDay(sub.currentPeriodEnd)}. Aucun nouveau paiement n'a été vérifié. Vos données sont conservées.`
                  : `The paid period ended on ${formatDay(sub.currentPeriodEnd)}. No new payment has been verified. Your data is kept.`
                : sub.reason === "subscription_cancelled"
                  ? fr
                    ? "L'abonnement a été annulé. Vos données sont conservées."
                    : "The subscription was cancelled. Your data is kept."
                  : sub.reason === "subscription_suspended"
                    ? fr
                      ? "L'abonnement est suspendu. Vos données sont conservées."
                      : "The subscription is suspended. Your data is kept."
                    : fr
                      ? "Aucun abonnement payant n'est actif. Vous ne devez rien."
                      : "No paid subscription is active. You owe nothing."}
          </p>
          {sub.entitled || sub.currentPeriodEnd || sub.amountMinor ? (
            <dl className="scr-facts">
              <div>
                <dt>
                  {sub.recurringSupported
                    ? fr
                      ? "Renouvellement le"
                      : "Renews on"
                    : fr
                      ? "À renouveler avant le"
                      : "Renew manually by"}
                </dt>
                <dd>{formatDay(sub.renewalDueAt ?? sub.currentPeriodEnd)}</dd>
              </div>
              {sub.amountMinor && sub.currency ? (
                <div>
                  <dt>{fr ? "Montant" : "Amount"}</dt>
                  <dd>
                    {formatMinor(sub.amountMinor, sub.currency)}
                    {sub.period
                      ? fr
                        ? ` par ${sub.period === "monthly" ? "mois" : "an"}`
                        : ` per ${sub.period === "monthly" ? "month" : "year"}`
                      : ""}
                  </dd>
                </div>
              ) : null}
              {sub.entitled || sub.state !== "NONE" ? (
                <div>
                  <dt>{fr ? "Paiement" : "Payment"}</dt>
                  <dd>
                    {paddleManaged
                      ? fr
                        ? "Paddle (carte / PayPal)"
                        : "Paddle (card / PayPal)"
                      : data.provider.name}
                  </dd>
                </div>
              ) : null}
              {sub.cancelAtPeriodEnd || sub.pendingPlanKey ? (
                <div>
                  <dt>{fr ? "Ensuite" : "Next"}</dt>
                  <dd>
                    {sub.cancelAtPeriodEnd
                      ? fr
                        ? "Se termine à la fin de la période"
                        : "Cancels at period end"
                      : planLabel(sub.pendingPlanKey ?? "", sub.pendingPlanKey ?? "", fr)}
                  </dd>
                </div>
              ) : null}
            </dl>
          ) : null}
        </div>

        <div className="scr-usage">
          <h2>{fr ? "Usage de cette période" : "Usage this period"}</h2>
          <table className="app-table scr-usage-table">
            <thead className="sr-only">
              <tr>
                <th>{fr ? "Compteur" : "Counter"}</th>
                <th>{fr ? "Utilisé sur la limite" : "Used of the limit"}</th>
              </tr>
            </thead>
            <tbody>
              {data.usage.map((counter) => {
                // Localisation **par clé**, jamais par comparaison de libellé : l'API
                // répond en anglais, et chercher `label === "Projects"` laissait passer
                // la ligne « AI audits this period » telle quelle dans une page française.
                const text = usageCopy(counter.key, counter.counted, fr);
                const full = counter.limit > 0 && counter.used >= counter.limit;
                return (
                  <tr key={counter.key} data-full={full ? "true" : undefined}>
                    <td>
                      {text.label}
                      <small>{text.counted}</small>
                    </td>
                    <td>
                      <span className="scr-usage-count">
                        <strong className="app-usage-number">{counter.used}</strong>
                        {counter.limit === -1
                          ? fr
                            ? " · illimité"
                            : " · unlimited"
                          : fr
                            ? ` sur ${counter.limit}`
                            : ` of ${counter.limit}`}
                      </span>
                      {/* Un forfait illimité n'a pas de barre, pas une barre pleine. */}
                      {counter.limit > 0 ? (
                        <span className="ws-meter scr-meter" aria-hidden>
                          <span
                            style={{
                              transform: `scaleX(${Math.min(1, counter.used / counter.limit)})`,
                            }}
                          />
                        </span>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section className="scr-section" aria-labelledby="plans-title">
        <header className="scr-head scr-head-row">
          <div>
            <h2 id="plans-title">{fr ? "Offres et tarifs" : "Plans and pricing"}</h2>
            <p>
              {sub.recurringSupported
                ? fr
                  ? "Une offre supérieure s'applique dès le paiement vérifié. Une offre inférieure attend la fin de la période."
                  : "An upgrade applies once the payment is verified. A downgrade waits for the period to end."
                : fr
                  ? "Vous payez une période à l'avance. Rien ne se renouvelle seul : aucun débit sans votre accord."
                  : "You pay for one period up front. Nothing renews by itself: no charge without your say."}{" "}
              {fr
                ? "Chaque offre se règle par Mobile Money via SasPay, ou par carte bancaire / PayPal via Paddle (mêmes offres, montants en dollars américains)."
                : "Each plan can be paid by Mobile Money through SasPay, or by card / PayPal through Paddle (same plans, US-dollar amounts)."}
            </p>
          </div>
          <fieldset
            className="ws-segment"
            aria-label={fr ? "Période de facturation" : "Billing period"}
          >
            {(["monthly", "yearly"] as BillingPeriod[]).map((option) => (
              <button
                key={option}
                type="button"
                aria-pressed={billingPeriod === option}
                data-haptic="selection"
                onClick={() => setBillingPeriod(option)}
              >
                {option === "monthly" ? (fr ? "Mensuel" : "Monthly") : fr ? "Annuel" : "Yearly"}
              </button>
            ))}
          </fieldset>
        </header>

        {paddleManaged ? (
          <p className="scr-note" role="status">
            {fr
              ? "Votre abonnement est facturé par Paddle (carte / PayPal). Les offres ci-dessous restent consultables, mais les changements et l'annulation se font depuis le portail Paddle."
              : "Your subscription is billed by Paddle (card / PayPal). The plans below remain visible, but changes and cancellation happen in the Paddle portal."}
          </p>
        ) : sub.entitled && paddleAccess?.configured ? (
          <p className="ws-muted">
            {fr
              ? "Votre abonnement actif est réglé par Mobile Money via SasPay. Le paiement par carte / PayPal sera proposé lorsque la période en cours sera terminée."
              : "Your active subscription is paid by Mobile Money through SasPay. Card / PayPal payment will be offered once the current period ends."}
          </p>
        ) : null}
        {checkoutNote ? (
          <p
            className="scr-note"
            data-tone={checkoutNote.tone}
            role={checkoutNote.tone === "bad" ? "alert" : "status"}
          >
            {checkoutNote.text}
          </p>
        ) : null}

        <div className="ws-panel scr-plans" data-count={offers.length}>
          {offers.map((plan) => {
            const moneyPrice = priceFor(plan, data.provider.currencies ?? [], billingPeriod);
            const cardPrice = priceFor(plan, ["USD"], billingPeriod);
            const cardPriceId = paddleAccess?.prices?.[plan.key]?.[billingPeriod];
            const isCurrent = plan.key === sub.planKey;
            const isUpgrade = plan.rank > currentRank;
            const isWanted = plan.key === wantedPlan && !isCurrent;
            const isAdvised = plan.key === advised?.key && !isCurrent;
            const canCard = cardPurchasable && !!cardPriceId && !!cardPrice;
            return (
              <div
                key={plan.key}
                ref={isWanted ? wantedRef : undefined}
                className="scr-plan"
                data-current={isCurrent ? "true" : undefined}
                data-advised={isAdvised ? "true" : undefined}
              >
                <p className="scr-plan-name">
                  {plan.name}
                  {isCurrent ? (
                    <span className="ws-tag">{fr ? "En cours" : "Current"}</span>
                  ) : isWanted ? (
                    <span className="ws-tag">{fr ? "Lève votre limite" : "Lifts your limit"}</span>
                  ) : isAdvised ? (
                    <span
                      className="ws-tag"
                      title={
                        fr
                          ? "La première offre au-dessus de la vôtre qui couvre votre usage actuel."
                          : "The first plan above yours that covers what you already use."
                      }
                    >
                      {fr ? "Conseillée" : "Suggested"}
                    </span>
                  ) : null}
                </p>
                <p className="scr-plan-price">
                  {moneyPrice
                    ? formatMinor(moneyPrice.amount.minor, moneyPrice.amount.currency)
                    : "—"}
                  <small>
                    {billingPeriod === "monthly"
                      ? fr
                        ? "par mois"
                        : "per month"
                      : fr
                        ? "par an"
                        : "per year"}
                  </small>
                </p>
                <p className="scr-plan-body">
                  {fr ? (PLAN_COPY_FR[plan.key] ?? plan.description) : plan.description}
                </p>
                <div className="scr-plan-actions">
                  <button
                    type="button"
                    className={`app-btn ${isAdvised ? "app-btn-primary" : ""}`}
                    data-haptic="selection"
                    title={
                      paddleManaged
                        ? fr
                          ? "Abonnement facturé par Paddle"
                          : "Subscription billed by Paddle"
                        : fr
                          ? "Paiement Mobile Money via SasPay"
                          : "Mobile Money payment through SasPay"
                    }
                    disabled={
                      paddleManaged || (isCurrent && !sub.renewable) || busy !== null || !moneyPrice
                    }
                    onClick={() =>
                      isCurrent
                        ? navigate(
                            `/app/billing/checkout?plan=${plan.key}&period=${sub.period ?? "monthly"}`
                          )
                        : void choosePlan(plan)
                    }
                  >
                    {busy === plan.key ? (
                      <Loader2 size={16} className="animate-spin" aria-hidden />
                    ) : null}
                    {paddleManaged
                      ? fr
                        ? "Géré via Paddle"
                        : "Managed via Paddle"
                      : isCurrent
                        ? sub.renewable
                          ? sub.state === "TRIALING"
                            ? fr
                              ? `Payer ${plan.name}`
                              : `Pay for ${plan.name}`
                            : fr
                              ? `Renouveler ${plan.name}`
                              : `Renew ${plan.name}`
                          : fr
                            ? "Offre actuelle"
                            : "Current plan"
                        : isUpgrade
                          ? fr
                            ? `Passer à ${plan.name}`
                            : `Upgrade to ${plan.name}`
                          : fr
                            ? `Choisir ${plan.name}`
                            : `Switch to ${plan.name}`}
                  </button>
                  {canCard ? (
                    <button
                      type="button"
                      className="app-btn"
                      data-haptic="selection"
                      disabled={checkoutBusy !== null || cardCompleted}
                      onClick={() => void startCardCheckout(plan)}
                    >
                      {checkoutBusy === plan.key ? (
                        <Loader2 size={16} className="animate-spin" aria-hidden />
                      ) : null}
                      {fr ? "Carte/PayPal" : "Card/PayPal"} ·{" "}
                      {formatMinor(cardPrice.amount.minor, cardPrice.amount.currency)}
                      {billingPeriod === "monthly" ? (fr ? "/mois" : "/mo") : fr ? "/an" : "/yr"}
                    </button>
                  ) : null}
                  {/* The trial is offered only where it can actually be granted: the
                      workspace has no access yet, is not billed by Paddle, and the
                      catalogue says this plan carries trial days. Showing it on an
                      entitled workspace would be a button the server refuses. */}
                  {!sub.entitled && !paddleManaged && (plan.trialDays ?? 0) > 0 ? (
                    <button
                      type="button"
                      className="scr-quiet"
                      data-haptic="light"
                      disabled={trialBusy !== null || busy !== null}
                      onClick={() => void startTrial(plan)}
                    >
                      {trialBusy === plan.key ? (
                        <Loader2 size={16} className="animate-spin" aria-hidden />
                      ) : null}
                      {fr
                        ? `Essayer ${plan.trialDays} jours sans payer`
                        : `Try ${plan.trialDays} days free`}
                    </button>
                  ) : null}
                </div>
                {plan.entitlements ? (
                  <dl className="scr-plan-facts">
                    {PLAN_FACTS.map((fact) => {
                      const value = plan.entitlements?.[fact.key];
                      if (value === undefined) return null;
                      return (
                        <div key={fact.key} data-off={value === false ? "true" : undefined}>
                          <dt>{fr ? fact.fr : fact.en}</dt>
                          <dd>
                            {factValue(
                              value,
                              fact.unit ? (fr ? fact.unit.fr : fact.unit.en) : "",
                              fr
                            )}
                          </dd>
                        </div>
                      );
                    })}
                  </dl>
                ) : null}
              </div>
            );
          })}
        </div>
      </section>

      {paddleAccess?.configured ? (
        <section id="paddle-card" className="scr-section" aria-labelledby="paddle-title">
          <header className="scr-head">
            <h2 id="paddle-title">
              {fr ? "Paiement par carte ou PayPal (Paddle)" : "Card or PayPal payment (Paddle)"}
            </h2>
            <p>
              {fr
                ? "Le paiement par carte bancaire ou PayPal passe par Paddle, aux mêmes offres et aux mêmes montants en dollars américains que le tableau ci-dessus (SasPay ne prend pas les cartes). Mobile Money reste traité par SasPay."
                : "Card and PayPal payments go through Paddle, for the same plans and the same US-dollar amounts as the table above (SasPay does not take cards). Mobile Money remains handled by SasPay."}
            </p>
          </header>
          <div className="app-card">
            <div className="scr-line">
              <div>
                <p>
                  {paddleStatusText}
                  {paddlePlanKey && paddlePlanName ? (
                    <span className="ws-muted">
                      {" "}
                      · {planLabel(paddlePlanKey, paddlePlanName, fr)}
                    </span>
                  ) : null}
                </p>
                <small>
                  {paddleCancelScheduled && paddlePeriodEnd
                    ? fr
                      ? `Annulation programmée : l'accès continue jusqu'au ${formatDay(paddlePeriodEnd)}.`
                      : `Cancellation scheduled: access continues until ${formatDay(paddlePeriodEnd)}.`
                    : paddlePeriodEnd
                      ? fr
                        ? `Période actuelle jusqu'au ${formatDay(paddlePeriodEnd)}.`
                        : `Current period ends on ${formatDay(paddlePeriodEnd)}.`
                      : fr
                        ? "Aucune période Paddle n'est enregistrée pour ce compte."
                        : "No Paddle period is recorded for this account."}
                </small>
              </div>
              {paddleCustomerId ? (
                <button
                  type="button"
                  className="app-btn"
                  data-haptic="light"
                  disabled={portalBusy}
                  onClick={() => void openPortal()}
                >
                  {portalBusy ? <Loader2 size={16} className="animate-spin" aria-hidden /> : null}
                  {fr ? "Gérer mon abonnement Paddle" : "Manage my Paddle subscription"}
                </button>
              ) : null}
            </div>
            {paddleManaged ? (
              <p className="ws-muted">
                {fr
                  ? "Le portail Paddle vous permet de changer d'offre, de mettre à jour le moyen de paiement, d'annuler et de consulter vos factures."
                  : "The Paddle portal lets you change plans, update your payment method, cancel, and view your invoices."}
              </p>
            ) : null}
            {paddleAccess.environment === "sandbox" && cardConfigured ? (
              <p className="scr-note" data-tone="info" role="note">
                {fr
                  ? "Mode bac à sable Paddle : aucun débit réel. Utilisez une carte de test (Visa 4242 4242 4242 4242 ou Mastercard 5555 5555 5555 4444, date future et CVC au choix) ; une carte réelle est refusée en bac à sable."
                  : "Paddle sandbox mode: no real charge. Use a test card (Visa 4242 4242 4242 4242 or Mastercard 5555 5555 5555 4444, any future date and CVC); real cards are declined in sandbox."}
              </p>
            ) : null}
            {paddleManaged ? null : cardConfigured ? (
              <p className="ws-muted">
                {fr
                  ? "Les boutons « Carte / PayPal » du tableau ci-dessus ouvrent le paiement Paddle : montants en dollars américains, essai de 14 jours avec carte requise, taxes calculées au paiement selon votre pays."
                  : "The “Card / PayPal” buttons in the table above open Paddle checkout: US-dollar amounts, 14-day trial with card required, tax calculated at checkout based on your country."}
              </p>
            ) : (
              cardUnavailableReason
            )}
          </div>
        </section>
      ) : null}

      <section className="scr-section" aria-labelledby="payments-title">
        <header className="scr-head">
          <h2 id="payments-title">{fr ? "Historique des paiements" : "Payment history"}</h2>
          <p>
            {data.payments.length === 0
              ? fr
                ? "Aucune tentative de paiement. Elles apparaîtront toutes ici, même refusées."
                : "No payment attempt yet. Every one will show here, even a declined one."
              : fr
                ? "Chaque tentative, y compris celles qui ont échoué."
                : "Every attempt, including the ones that failed."}
          </p>
        </header>
        {data.payments.length > 0 ? (
          <div className="app-card">
            <div className="overflow-x-auto app-table-stack-wrap">
              <table className="app-table app-table-stack">
                <thead>
                  <tr>
                    <th>{fr ? "Date" : "Date"}</th>
                    <th>{fr ? "Offre" : "Plan"}</th>
                    <th className="text-right">{fr ? "Montant" : "Amount"}</th>
                    <th>{fr ? "État" : "State"}</th>
                    <th>{fr ? "Crédité" : "Credited"}</th>
                    <th>{fr ? "Référence" : "Reference"}</th>
                  </tr>
                </thead>
                <tbody>
                  {data.payments.map((payment) => (
                    <tr key={payment.id}>
                      <td data-label="Date" className="whitespace-nowrap">
                        {formatDate(payment.createdAt)}
                      </td>
                      <td data-label={fr ? "Offre" : "Plan"}>
                        {planLabel(payment.planKey, payment.planKey, fr)}
                        <span className="ws-muted"> · {periodLabel(payment.period, fr)}</span>
                      </td>
                      <td
                        data-label={fr ? "Montant" : "Amount"}
                        className="text-right tabular-nums"
                      >
                        {formatMinor(payment.amount.minor, payment.amount.currency)}
                      </td>
                      <td data-label={fr ? "État" : "State"}>
                        <StatusBadge status={payment.state} />
                        {payment.failureReason ? (
                          <span className="ws-hint"> {payment.failureReason}</span>
                        ) : null}
                        {payment.state === "PENDING" || payment.state === "PROCESSING" ? (
                          <>
                            {" "}
                            <Link
                              className="ws-link"
                              to={`/app/billing/checkout/return?intent=${payment.id}`}
                            >
                              {fr ? "Suivre" : "Follow"}
                            </Link>
                          </>
                        ) : null}
                      </td>
                      <td data-label={fr ? "Crédité" : "Credited"}>
                        {payment.credited ? (fr ? "oui" : "yes") : fr ? "non" : "no"}
                      </td>
                      <td data-label={fr ? "Référence" : "Reference"} className="scr-mono">
                        {payment.providerReference ?? "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : null}
      </section>

      <section className="scr-section" aria-labelledby="receipts-title">
        <header className="scr-head">
          <h2 id="receipts-title">{fr ? "Reçus" : "Receipts"}</h2>
          <p>
            {data.invoices.length === 0
              ? fr
                ? "Aucun reçu. Chaque paiement vérifié en produit un."
                : "No receipt yet. Each verified payment produces one."
              : fr
                ? "Un reçu prouve un paiement. Ce n'est pas une facture fiscale : la TVA n'y est pas évaluée."
                : "A receipt proves a payment. It is not a tax invoice: VAT or GST is not assessed."}
          </p>
        </header>
        {data.invoices.length > 0 ? (
          <div className="app-card">
            <div className="overflow-x-auto app-table-stack-wrap">
              <table className="app-table app-table-stack">
                <thead>
                  <tr>
                    <th>{fr ? "Numéro" : "Number"}</th>
                    <th>{fr ? "Émis" : "Issued"}</th>
                    <th>{fr ? "Période" : "Service period"}</th>
                    <th className="text-right">Total</th>
                    <th>{fr ? "État" : "Status"}</th>
                    <th>
                      <span className="sr-only">{fr ? "Télécharger" : "Download"}</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {data.invoices.map((invoice) => (
                    <tr key={invoice.id}>
                      <td data-label={fr ? "Numéro" : "Number"} className="scr-mono">
                        {invoice.number}
                      </td>
                      <td data-label={fr ? "Émis" : "Issued"} className="whitespace-nowrap">
                        {formatDay(invoice.issuedAt)}
                      </td>
                      <td
                        data-label={fr ? "Période" : "Service period"}
                        className="whitespace-nowrap"
                      >
                        {formatDay(invoice.periodStart)} → {formatDay(invoice.periodEnd)}
                      </td>
                      <td data-label="Total" className="text-right tabular-nums">
                        {formatMinor(invoice.total.minor, invoice.total.currency)}
                      </td>
                      <td data-label={fr ? "État" : "Status"}>
                        <StatusBadge status={invoice.status} />
                      </td>
                      <td data-label={fr ? "Reçu" : "Receipt"} className="text-right">
                        <Link
                          className="app-btn app-btn-sm"
                          to={`/app/billing/receipt/${invoice.id}`}
                          aria-label={
                            fr ? `Voir le reçu ${invoice.number}` : `See receipt ${invoice.number}`
                          }
                        >
                          <ReceiptText size={16} aria-hidden /> {fr ? "Reçu" : "Receipt"}
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : null}
      </section>

      <section
        className="scr-section scr-foot"
        aria-label={fr ? "Détails de l'abonnement" : "Subscription details"}
      >
        <details className="scr-more">
          <summary>
            {fr ? "Comment le paiement est traité" : "How payment is processed"}
            <ChevronDown size={18} aria-hidden />
          </summary>
          <dl className="scr-facts">
            <div>
              <dt>{fr ? "Fournisseur" : "Provider"}</dt>
              <dd>{data.provider.name}</dd>
            </div>
            <div>
              <dt>{fr ? "Débit automatique" : "Automatic charges"}</dt>
              <dd>
                {data.provider.automatedRecurring
                  ? fr
                    ? "Pris en charge"
                    : "Supported"
                  : fr
                    ? "Non pris en charge"
                    : "Not supported"}
              </dd>
            </div>
            <div>
              <dt>{fr ? "Remboursement par l'API" : "Refunds via API"}</dt>
              <dd>
                {data.provider.refunds
                  ? fr
                    ? "Pris en charge"
                    : "Supported"
                  : fr
                    ? "Traité à la main"
                    : "Handled by hand"}
              </dd>
            </div>
            <div>
              <dt>{fr ? "Signature des webhooks" : "Webhook signature"}</dt>
              <dd className="scr-mono">{data.provider.webhookSignatureScheme}</dd>
            </div>
          </dl>
          <ul className="scr-notes">
            {data.provider.notes.map((note) => (
              <li key={note}>{providerNote(note, fr)}</li>
            ))}
          </ul>
        </details>

        {paddleManaged ? (
          <div className="scr-line">
            <div>
              <p>{fr ? "Annuler l'abonnement" : "Cancel the subscription"}</p>
              <small>
                {fr
                  ? "Cet abonnement est géré par Paddle (carte / PayPal). L'annulation et les changements d'offre se font depuis le portail Paddle, dans la section Paiement par carte ou PayPal."
                  : "This subscription is managed by Paddle (card / PayPal). Cancellation and plan changes happen in the Paddle portal, in the Card or PayPal payment section."}
              </small>
            </div>
            {paddleCustomerId ? (
              <button
                type="button"
                className="app-btn"
                data-haptic="light"
                disabled={portalBusy}
                onClick={() => void openPortal()}
              >
                {portalBusy ? <Loader2 size={16} className="animate-spin" aria-hidden /> : null}
                {fr ? "Gérer mon abonnement Paddle" : "Manage my Paddle subscription"}
              </button>
            ) : null}
          </div>
        ) : sub.entitled || sub.state !== "NONE" ? (
          <div className="scr-line">
            <div>
              <p>{fr ? "Annuler l'abonnement" : "Cancel the subscription"}</p>
              <small>
                {fr
                  ? `Vous gardez l'accès payé jusqu'au ${formatDay(sub.currentPeriodEnd)}, puis l'espace passe à ${planLabel("free", "Free", true)}. Vos données sont conservées.`
                  : `You keep the access you paid for until ${formatDay(sub.currentPeriodEnd)}, then the workspace moves to Free. Your data is kept.`}
              </small>
            </div>
            <button
              type="button"
              className="app-btn app-btn-danger"
              data-haptic="warning"
              disabled={busy !== null || sub.cancelAtPeriodEnd}
              onClick={() =>
                void act(
                  "cancel",
                  () => postJson("/api/v1/billing/cancel", { workspaceId }),
                  fr
                    ? `Annulé. L'accès continue jusqu'au ${formatDay(sub.currentPeriodEnd)}.`
                    : `Cancelled. Access continues until ${formatDay(sub.currentPeriodEnd)}.`
                )
              }
            >
              {sub.cancelAtPeriodEnd
                ? fr
                  ? "Annulation déjà programmée"
                  : "Cancellation already scheduled"
                : fr
                  ? "Annuler l'abonnement"
                  : "Cancel subscription"}
            </button>
          </div>
        ) : null}
      </section>
    </div>
  );
}
