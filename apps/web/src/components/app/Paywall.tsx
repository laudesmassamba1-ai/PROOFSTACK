import { ArrowRight, Loader2, Lock } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { useI18n } from "../../i18n/index.js";
import { type ApiError, apiFetch } from "../../lib/api.js";
import { formatMinor } from "../../lib/format.js";
import { trackFunnelEvent } from "../../lib/funnel.js";
import { haptic } from "../../lib/haptics.js";
import { type PaywallOffer, paywallCopy, paywallOffer } from "../../lib/paywall.js";
import { useSession } from "../../lib/session.js";

/**
 * The wall, where the person actually hits it.
 *
 * Every gate in the product already refuses with the numbers and the cheapest plan that
 * would lift them. Until now that refusal reached the screen as the API's own English
 * sentence and a "Retry" button that could only fail again — the one moment the product
 * knows exactly what the customer needs, spent on a dead end.
 *
 * This renders that refusal as an offer instead: what ran out, by how much, what it
 * costs to lift, and a way to pay. It reads the catalogue so the price and the plan name
 * are the server's, never this component's.
 *
 * It renders nothing at all when the error is not a plan refusal. A paywall on a network
 * error would be a lie, and the caller keeps its own error handling for those.
 */

interface PlanOption {
  key: string;
  name: string;
  rank: number;
  trialDays?: number;
  prices: { period: "monthly" | "yearly"; amount: { currency: string; minor: string } }[];
}

interface PlansPayload {
  items: PlanOption[];
  currencies: string[];
  paymentAvailable: boolean;
}

function priceOf(plan: PlanOption, currencies: readonly string[]): string | null {
  const price = plan.prices.find(
    (entry) => entry.period === "monthly" && currencies.includes(entry.amount.currency)
  );
  if (!price) return null;
  return formatMinor(price.amount.minor, price.amount.currency, "fr-FR");
}

export function Paywall({
  error,
  onDismiss,
}: {
  error: ApiError | Error | null;
  /** Present when the wall is dismissible; absent when the action is simply blocked. */
  onDismiss?: () => void;
}) {
  const session = useSession();
  const { locale } = useI18n();
  const fr = locale === "fr";
  const [plans, setPlans] = useState<PlansPayload | null>(null);
  const [failed, setFailed] = useState(false);
  const [trialBusy, setTrialBusy] = useState(false);
  const [trialNotice, setTrialNotice] = useState<string | null>(null);

  const offer: PaywallOffer | null = paywallOffer(error);

  const loadCatalogue = useCallback(async () => {
    try {
      const body = await apiFetch<PlansPayload>("/api/v1/plans");
      setPlans(body);
      setFailed(false);
    } catch {
      // The wall still stands without a price: the limit is real either way. It says
      // only what it knows rather than inventing a number.
      setFailed(true);
    }
  }, []);

  useEffect(() => {
    if (!offer) return;
    void loadCatalogue();
  }, [offer, loadCatalogue]);

  useEffect(() => {
    if (offer) haptic("warning");
  }, [offer]);

  /**
   * The denominator.
   *
   * Emitted once per offer, not per render: a wall that re-renders on every keystroke
   * would otherwise report a hundred views and make the conversion rate meaningless.
   * `recommendedKey` carries what the server suggested, so the report can tell whether
   * the recommendation was followed.
   *
   * The dependencies are the primitives, not `offer`: `paywallOffer` builds a new object
   * on every render, so depending on it would fire the event every time the component
   * re-rendered — the exact bug this effect exists to avoid.
   *
   * `shownRef` is the second half of that guard. React may re-mount the wall (a parent
   * key change, a route re-render), and an effect alone would then fire a second time for
   * the same wall. The ref survives the re-mount and keeps one wall to one event, which is
   * what makes `shown` a denominator rather than a render counter.
   */
  const offerCode = offer?.code ?? null;
  const offerPlan = offer?.requiredPlanKey ?? null;
  const shownRef = useRef<string | null>(null);
  useEffect(() => {
    if (!offerCode) return;
    const key = `${offerCode}:${offerPlan ?? ""}`;
    if (shownRef.current === key) return;
    shownRef.current = key;
    trackFunnelEvent(session.workspaceId, {
      name: "paywall_shown",
      surface: "paywall",
      ...(offerPlan ? { recommendedKey: offerPlan } : {}),
    });
  }, [offerCode, offerPlan, session.workspaceId]);

  if (!offer) return null;

  const copy = paywallCopy(offer, fr);
  const suggested =
    plans?.items.find((plan) => plan.key === offer.requiredPlanKey) ??
    [...(plans?.items ?? [])].sort((a, b) => a.rank - b.rank)[0] ??
    null;
  const price = suggested && plans ? priceOf(suggested, plans.currencies) : null;
  const canPay = Boolean(plans?.paymentAvailable);
  const trialDays = suggested?.trialDays ?? 0;

  /**
   * The trial, from the wall itself.
   *
   * This is the highest-intent moment in the product: the person just hit a limit on
   * something they were trying to do. Offering fourteen days here converts far better
   * than a pricing page they have to go find — and it costs nothing to be honest about
   * it, because the server decides eligibility.
   */
  const startTrial = async () => {
    if (!session.workspaceId || !suggested) return;
    setTrialBusy(true);
    setTrialNotice(null);
    try {
      const body = await apiFetch<{ trialDays: number }>("/api/v1/billing/trial", {
        method: "POST",
        body: { workspaceId: session.workspaceId, planKey: suggested.key },
      });
      // Only after the 201: a refused trial is not a trial started.
      trackFunnelEvent(session.workspaceId, {
        name: "trial_started",
        surface: "paywall",
        planKey: suggested.key,
        ...(offer?.requiredPlanKey ? { recommendedKey: offer.requiredPlanKey } : {}),
      });
      haptic("success");
      setTrialNotice(
        fr
          ? `Essai de ${body.trialDays} jours ouvert. Rechargez la page pour continuer.`
          : `${body.trialDays}-day trial started. Reload to continue.`
      );
    } catch (caught) {
      const code = (caught as ApiError)?.code;
      setTrialNotice(
        code === "trial_already_used"
          ? fr
            ? "Cet espace a déjà utilisé son essai."
            : "This workspace has already used its trial."
          : caught instanceof Error
            ? caught.message
            : String(caught)
      );
    } finally {
      setTrialBusy(false);
    }
  };

  return (
    <section className="paywall" aria-label={copy.title}>
      <div className="paywall-head">
        <span className="paywall-mark" aria-hidden>
          <Lock size={15} />
        </span>
        <div className="paywall-head-text">
          <p className="paywall-eyebrow">
            {fr ? "LIMITE DU FORFAIT" : "PLAN LIMIT"}
            {copy.figures ? <span className="paywall-figures">{copy.figures}</span> : null}
          </p>
          <h2 className="paywall-title">{copy.title}</h2>
        </div>
      </div>

      <p className="paywall-body">{copy.body}</p>

      {trialNotice ? (
        <p className="paywall-trial-notice" role="status">
          {trialNotice}
        </p>
      ) : null}

      {suggested ? (
        <div className="paywall-offer">
          <div className="paywall-offer-main">
            <p className="paywall-offer-name">
              {suggested.name}
              {offer.requiredPlanKey === suggested.key ? (
                <span className="paywall-offer-tag">
                  {fr ? "lève cette limite" : "lifts this limit"}
                </span>
              ) : null}
            </p>
            <p className="paywall-offer-price">
              {price ? (
                <>
                  {price}
                  <span className="paywall-offer-period">{fr ? " / mois" : " / month"}</span>
                </>
              ) : (
                <span className="paywall-offer-price-unknown">
                  {failed
                    ? fr
                      ? "Tarif indisponible : le catalogue n'a pas répondu."
                      : "Price unavailable: the catalogue did not answer."
                    : fr
                      ? "Lecture du tarif…"
                      : "Reading the price…"}
                </span>
              )}
            </p>
          </div>

          {canPay ? (
            <div className="paywall-actions">
              <Link
                className="app-btn app-btn-primary paywall-cta"
                to={`/app/billing?plan=${encodeURIComponent(suggested.key)}`}
                data-haptic="medium"
                onClick={() =>
                  trackFunnelEvent(session.workspaceId, {
                    name: "upgrade_clicked",
                    surface: "paywall",
                    planKey: suggested.key,
                    ...(offer.requiredPlanKey ? { recommendedKey: offer.requiredPlanKey } : {}),
                  })
                }
              >
                {fr ? `Passer à ${suggested.name}` : `Move to ${suggested.name}`}
                <ArrowRight size={14} aria-hidden />
              </Link>
              {trialDays > 0 ? (
                <button
                  type="button"
                  className="app-btn paywall-trial"
                  data-haptic="light"
                  disabled={trialBusy}
                  onClick={() => void startTrial()}
                >
                  {trialBusy ? <Loader2 size={14} className="animate-spin" aria-hidden /> : null}
                  {fr ? `Ou essayer ${trialDays} jours` : `Or try ${trialDays} days`}
                </button>
              ) : null}
            </div>
          ) : (
            <p className="paywall-unavailable">
              {fr
                ? "Le paiement n'est pas activé sur ce déploiement : la caisse est fermée, pas simulée."
                : "Payments are not enabled on this deployment: checkout is closed, not simulated."}
            </p>
          )}
        </div>
      ) : failed ? (
        <p className="paywall-unavailable">
          {fr
            ? "Le catalogue de forfaits n'a pas répondu. La limite reste réelle ; réessayez dans un instant."
            : "The plan catalogue did not answer. The limit still stands; try again shortly."}
        </p>
      ) : (
        <p className="paywall-loading">
          <Loader2 size={14} className="animate-spin" aria-hidden />
          {fr ? "Lecture du catalogue…" : "Reading the catalogue…"}
        </p>
      )}

      <div className="paywall-foot">
        <Link className="paywall-link" to="/app/billing">
          {fr ? "Comparer les forfaits" : "Compare plans"}
        </Link>
        {onDismiss ? (
          <button type="button" className="paywall-link" data-haptic="light" onClick={onDismiss}>
            {fr ? "Fermer" : "Dismiss"}
          </button>
        ) : null}
        <span className="paywall-note">
          {fr
            ? "Aucun débit sans paiement vérifié par le serveur."
            : "No charge without a server-verified payment."}
        </span>
      </div>
    </section>
  );
}
