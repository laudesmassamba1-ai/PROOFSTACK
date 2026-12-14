import { ChevronDown, Download, Loader2, RefreshCw, X } from "lucide-react";
import type React from "react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router";
import { Empty, ErrorState, Loading, StatusBadge } from "../../components/app/ui.js";
import { useI18n } from "../../i18n/index.js";
import { PageHeader } from "../../layouts/AppLayout.js";
import { type ApiError, apiFetch, postJson } from "../../lib/api.js";
import {
  periodLabel,
  planLabel,
  providerNote,
  sandboxOutcomeLabel,
  statusLabel,
} from "../../lib/appLabels.js";
import { formatDate, formatDay, formatMinor } from "../../lib/format.js";
import { useSession } from "../../lib/session.js";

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
 * The monthly price the configured provider can actually charge.
 *
 * SasPay declares XOF/XAF only; the catalogue also carries USD and EUR for display.
 * Sending the first catalogue price (USD) made every test/live SasPay checkout fail with
 * `no_chargeable_currency` before the provider was even called.
 */
function monthlyPriceFor(
  plan: PlanOption,
  currencies: readonly string[]
): PlanOption["prices"][number] | undefined {
  return plan.prices.find(
    (price) => price.period === "monthly" && currencies.includes(price.amount.currency)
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
  const { workspaceId } = useSession();
  const { locale, t } = useI18n();
  const fr = locale === "fr";
  const [data, setData] = useState<BillingData | null>(null);
  const [plans, setPlans] = useState<PlanOption[]>([]);
  const [error, setError] = useState<ApiError | Error | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: "ok" | "bad"; text: string } | null>(null);
  const [celebrate, setCelebrate] = useState<{ planKey: string } | null>(null);
  const [trialBusy, setTrialBusy] = useState<string | null>(null);
  const [checkout, setCheckout] = useState<{
    intentId: string;
    planKey: string;
    redirectUrl?: string;
    sandbox: boolean;
  } | null>(null);

  const load = useCallback(async () => {
    if (!workspaceId) return;
    setError(null);
    try {
      const [billing, planList] = await Promise.all([
        apiFetch<BillingData>(`/api/v1/billing?workspaceId=${workspaceId}`),
        apiFetch<{ items: PlanOption[] }>("/api/v1/plans"),
      ]);
      setData(billing);
      setPlans(planList.items);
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
   * An upgrade is a new charge, so it starts a checkout. A downgrade is queued at the
   * API and takes effect at the period boundary. Sending both to change-plan would
   * produce an upgrade that is "scheduled" but never paid for.
   */
  const choosePlan = async (plan: PlanOption) => {
    if (!workspaceId) return;
    const price = monthlyPriceFor(plan, data?.provider.currencies ?? []);
    if (!price) {
      setNotice({
        tone: "bad",
        text: fr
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
    setBusy(plan.key);
    setNotice(null);
    try {
      const currency = price.amount.currency;
      const start = await postJson<{ intent: { id: string }; redirectUrl?: string }>(
        "/api/v1/checkout/start",
        {
          workspaceId,
          planKey: plan.key,
          period: "monthly",
          currency,
          returnUrl: `${window.location.origin}/app/billing`,
        }
      );
      setCheckout({
        intentId: start.intent.id,
        planKey: plan.key,
        ...(start.redirectUrl ? { redirectUrl: start.redirectUrl } : {}),
        sandbox: data?.provider.slug === "sandbox",
      });
      setNotice({
        tone: "ok",
        text: fr
          ? "Paiement ouvert. L'offre ne change que lorsque le fournisseur confirme le paiement au serveur."
          : "Checkout opened. The plan changes only when the provider confirms the payment to the server.",
      });
    } catch (caught) {
      setNotice({ tone: "bad", text: caught instanceof Error ? caught.message : String(caught) });
    } finally {
      setBusy(null);
    }
  };

  const checkStatus = async () => {
    if (!workspaceId || !checkout) return;
    setBusy("status");
    try {
      const status = await apiFetch<{ state: string; entitled: boolean; message: string }>(
        `/api/v1/checkout/${checkout.intentId}?workspaceId=${workspaceId}`
      );
      setNotice({ tone: status.entitled ? "ok" : "bad", text: status.message });
      if (status.entitled) {
        setCheckout(null);
        setCelebrate({ planKey: checkout.planKey ?? "paid" });
      }
      await load();
    } catch (caught) {
      setNotice({ tone: "bad", text: caught instanceof Error ? caught.message : String(caught) });
    } finally {
      setBusy(null);
    }
  };

  /**
   * Sandbox only. It exists so the whole payment lifecycle is exercisable without
   * credentials; the resulting state still comes from provider verification.
   */
  const settleSandbox = async (outcome: "success" | "declined" | "cancelled" | "expired") => {
    if (!workspaceId || !checkout) return;
    setBusy("settle");
    try {
      const result = await postJson<{ outcome: string; state: string }>(
        `/api/v1/checkout/${checkout.intentId}/sandbox/settle?workspaceId=${workspaceId}`,
        { outcome }
      );
      setNotice({
        tone: result.outcome === "credited" ? "ok" : "bad",
        text: fr
          ? `Le fournisseur sandbox a renvoyé ${result.state}. L'abonnement a été recalculé depuis cet état vérifié.`
          : `Sandbox provider reported ${result.state}. The subscription was recalculated from that verified state.`,
      });
      if (result.outcome === "credited") {
        setCheckout(null);
        setCelebrate({ planKey: checkout.planKey ?? "paid" });
      }
      await load();
    } catch (caught) {
      setNotice({ tone: "bad", text: caught instanceof Error ? caught.message : String(caught) });
    } finally {
      setBusy(null);
    }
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
  const currentRank = plans.find((plan) => plan.key === sub.planKey)?.rank ?? 0;

  const offers = plans.filter(
    (plan) => plan.rank > 0 && (plan.publiclyAvailable || plan.key === sub.planKey)
  );
  const upgrades = offers
    .filter(
      (plan) =>
        plan.rank > currentRank &&
        monthlyPriceFor(plan, data.provider.currencies ?? []) !== undefined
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

      {celebrate ? (
        <div className="scr-celebrate pk-celebrate" role="status">
          {/* confetti burst: purely decorative */}
          <span aria-hidden className="pointer-events-none absolute inset-0">
            {Array.from({ length: 16 }, (_, i) => {
              const angle = (i / 16) * Math.PI * 2;
              const distance = 60 + (i % 4) * 28;
              // Charte §2 : un seul rouge. La fête se fait en encre et en rouge.
              const colors = ["#B3120F", "#0B0B0B", "#6E6558"];
              return (
                <span
                  key={`${Math.round(Math.cos(angle) * 100)}-${distance}-${Math.round((angle * 180) / Math.PI)}`} // position-encoded, stable
                  className="pk-confetti-piece"
                  style={
                    {
                      "--cx": `${Math.cos(angle) * distance}px`,
                      "--cy": `${Math.sin(angle) * distance + 20}px`,
                      "--cr": `${(i % 2 ? 1 : -1) * 240}deg`,
                      "--pd": `${(i % 5) * 70}ms`,
                      backgroundColor: colors[i % colors.length],
                    } as React.CSSProperties
                  }
                />
              );
            })}
          </span>
          <svg width="44" height="44" viewBox="0 0 48 48" aria-hidden>
            <circle
              cx="24"
              cy="24"
              r="21"
              fill="none"
              stroke="currentColor"
              strokeWidth="3"
              opacity="0.4"
            />
            <path
              d="M15 24.5 L21.5 31 L33 18.5"
              fill="none"
              stroke="currentColor"
              strokeWidth="4"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="pk-celebrate-path"
            />
          </svg>
          <div>
            <p className="scr-celebrate-title">
              {fr
                ? `Abonnement ${planLabel(celebrate.planKey, celebrate.planKey, true)} activé`
                : `${celebrate.planKey} plan activated`}
            </p>
            <p>
              {fr
                ? "Paiement vérifié auprès du fournisseur. Vos nouvelles limites s'appliquent maintenant."
                : "Payment verified with the provider. Your new limits apply now."}
            </p>
          </div>
          <button
            type="button"
            className="ws-icon"
            data-haptic="light"
            onClick={() => setCelebrate(null)}
            aria-label={fr ? "Fermer" : "Dismiss"}
          >
            <X size={18} aria-hidden />
          </button>
        </div>
      ) : null}

      {notice ? (
        <p className="scr-note" data-tone={notice.tone} role="status">
          {notice.text}
        </p>
      ) : null}

      {checkout ? (
        <section className="ws-panel scr-checkout" aria-labelledby="checkout-title">
          <h2 id="checkout-title">{fr ? "Paiement en cours" : "Checkout in progress"}</h2>
          <p className="ws-muted">
            {fr ? "Offre" : "Plan"}{" "}
            <strong>{planLabel(checkout.planKey, checkout.planKey, fr)}</strong>.{" "}
            {fr
              ? "Elle s'active quand notre serveur a vérifié le paiement auprès du fournisseur, jamais avant."
              : "It starts once our server has verified the payment with the provider, never before."}
          </p>
          <p className="scr-ref">
            {fr ? "Référence" : "Reference"} <code>{checkout.intentId}</code>
          </p>
          <div className="scr-actions">
            {checkout.sandbox ? (
              <>
                <span className="ws-hint">{fr ? "Résultat sandbox :" : "Sandbox outcome:"}</span>
                {(["success", "declined", "cancelled", "expired"] as const).map((outcome) => (
                  <button
                    key={outcome}
                    type="button"
                    className={`app-btn ${outcome === "success" ? "app-btn-primary" : ""}`}
                    data-haptic="selection"
                    disabled={busy !== null}
                    onClick={() => void settleSandbox(outcome)}
                  >
                    {sandboxOutcomeLabel(outcome, fr)}
                  </button>
                ))}
              </>
            ) : checkout.redirectUrl ? (
              <a
                className="app-btn app-btn-primary"
                data-haptic="selection"
                href={checkout.redirectUrl}
                target="_blank"
                rel="noreferrer"
              >
                {fr ? "Continuer vers le paiement" : "Continue to payment"}
              </a>
            ) : null}
            <button
              type="button"
              className="app-btn"
              data-haptic="light"
              disabled={busy !== null}
              onClick={() => void checkStatus()}
            >
              {fr ? "J'ai payé, vérifier l'état" : "I have paid, check status"}
            </button>
          </div>
        </section>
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
        <header className="scr-head">
          <h2 id="plans-title">{fr ? "Changer d'offre" : "Change plan"}</h2>
          <p>
            {sub.recurringSupported
              ? fr
                ? "Une offre supérieure s'applique dès le paiement vérifié. Une offre inférieure attend la fin de la période."
                : "An upgrade applies once the payment is verified. A downgrade waits for the period to end."
              : fr
                ? "Vous payez une période à l'avance. Rien ne se renouvelle seul : aucun débit sans votre accord."
                : "You pay for one period up front. Nothing renews by itself: no charge without your say."}
          </p>
        </header>

        <div className="ws-panel scr-plans" data-count={offers.length}>
          {offers.map((plan) => {
            const monthly = monthlyPriceFor(plan, data.provider.currencies ?? []);
            const isCurrent = plan.key === sub.planKey;
            const isUpgrade = plan.rank > currentRank;
            const isWanted = plan.key === wantedPlan && !isCurrent;
            const isAdvised = plan.key === advised?.key && !isCurrent;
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
                  {monthly ? formatMinor(monthly.amount.minor, monthly.amount.currency) : "—"}
                  <small>{fr ? "par mois" : "per month"}</small>
                </p>
                <p className="scr-plan-body">
                  {fr ? (PLAN_COPY_FR[plan.key] ?? plan.description) : plan.description}
                </p>
                <div className="scr-plan-actions">
                  <button
                    type="button"
                    className={`app-btn ${isAdvised ? "app-btn-primary" : ""}`}
                    data-haptic="selection"
                    disabled={isCurrent || busy !== null || !monthly}
                    onClick={() => void choosePlan(plan)}
                  >
                    {busy === plan.key ? (
                      <Loader2 size={16} className="animate-spin" aria-hidden />
                    ) : null}
                    {isCurrent
                      ? fr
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
                  {/* The trial is offered only where it can actually be granted: the
                      workspace has no access yet, and the catalogue says this plan
                      carries trial days. Showing it on an entitled workspace would
                      be a button the server refuses. */}
                  {!sub.entitled && (plan.trialDays ?? 0) > 0 ? (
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
                        <button
                          type="button"
                          className="app-btn app-btn-sm"
                          data-haptic="light"
                          aria-label={
                            fr
                              ? `Télécharger le reçu ${invoice.number}`
                              : `Download receipt ${invoice.number}`
                          }
                          onClick={() => downloadReceipt(invoice, currentName, fr)}
                        >
                          <Download size={16} aria-hidden /> {fr ? "Reçu" : "Receipt"}
                        </button>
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

        {sub.entitled || sub.state !== "NONE" ? (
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

/**
 * Build a receipt as a downloadable text file.
 *
 * Deliberately not a PDF: a PDF generator is a dependency and a layout engine for a
 * document whose legal status is "receipt, not tax invoice". A plain, printable file
 * that states exactly what happened is more honest and more useful.
 */
function downloadReceipt(
  invoice: BillingData["invoices"][number],
  planName: string,
  fr: boolean
): void {
  const lines = fr
    ? [
        "PROOFCORE — REÇU DE PAIEMENT",
        "",
        `Numéro de reçu : ${invoice.number}`,
        `Émis le         : ${formatDate(invoice.issuedAt)}`,
        `Offre           : ${planName}`,
        `Période        : du ${formatDay(invoice.periodStart)} au ${formatDay(invoice.periodEnd)}`,
        `Montant         : ${formatMinor(invoice.total.minor, invoice.total.currency)}`,
        `État            : ${statusLabel(invoice.status, true)}`,
        "",
        "Ce document est un reçu de paiement. Ce n'est pas une facture fiscale.",
        invoice.taxNote ??
          "Le traitement TVA/GST dépend de la juridiction du vendeur et de l'acheteur ; il n'a pas été évalué pour ce document.",
        "",
      ]
    : [
        "PROOFCORE — PAYMENT RECEIPT",
        "",
        `Receipt number : ${invoice.number}`,
        `Issued         : ${formatDate(invoice.issuedAt)}`,
        `Plan           : ${planName}`,
        `Service period : ${formatDay(invoice.periodStart)} to ${formatDay(invoice.periodEnd)}`,
        `Amount         : ${formatMinor(invoice.total.minor, invoice.total.currency)}`,
        `Status         : ${invoice.status}`,
        "",
        "This document is a payment receipt. It is not a tax invoice.",
        invoice.taxNote ??
          "VAT/GST treatment depends on the jurisdiction of the seller and the buyer and has not been assessed for this document.",
        "",
      ];
  const blob = new Blob([lines.join("\n")], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `${invoice.number}.txt`;
  anchor.click();
  URL.revokeObjectURL(url);
}
