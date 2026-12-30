import type { CountryCode, Paddle } from "@paddle/paddle-js";
import { Check } from "lucide-react";
import { type CSSProperties, useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { useI18n } from "../../i18n/index.js";
import { apiFetch } from "../../lib/api.js";
import { loadPaddle, onPaddleEvent, paddleConfig } from "../../lib/paddle.js";
import { type BillingPeriod, TIERS, type Tier, type TierName } from "../../lib/paddle-tiers.js";
import { useSession } from "../../lib/session.js";

interface CheckoutContext {
  country: string | null;
  environment: string | null;
}

const COUNTRY_PATTERN = /^[A-Z]{2}$/;

function previewAddress(country: string | null): { address: { countryCode: CountryCode } } | null {
  if (!country || !COUNTRY_PATTERN.test(country)) return null;
  return { address: { countryCode: country as CountryCode } };
}

/**
 * Localized Paddle pricing page.
 *
 * Country detection happens on the API from the edge headers and is handed to this
 * component. When the header is absent, `country` is null and Paddle.PricePreview
 * auto-detects from the visitor's IP instead of receiving an invented country code.
 * Only Paddle's own `formattedTotals.total` strings are rendered: no price arithmetic
 * and no local re-formatting happen here.
 */
export function PaddlePricingTable() {
  const { locale } = useI18n();
  const fr = locale === "fr";
  const navigate = useNavigate();
  const { user, workspaceId } = useSession();
  const [period, setPeriod] = useState<BillingPeriod>("month");
  const [paddle, setPaddle] = useState<Paddle | null>(null);
  const [country, setCountry] = useState<string | null>(null);
  const [totals, setTotals] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyTier, setBusyTier] = useState<TierName | null>(null);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);

  useEffect(() => {
    onPaddleEvent((event) => {
      if (event.name === "checkout.completed") navigate("/welcome");
    });
    return () => onPaddleEvent(null);
  }, [navigate]);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const config = paddleConfig(import.meta.env);
        const access = user
          ? await apiFetch<{ customerId: string | null }>("/api/v1/paddle/access").catch(() => null)
          : null;
        if (cancelled) return;
        const started = await Promise.all([
          apiFetch<CheckoutContext>("/api/v1/paddle/checkout-context"),
          loadPaddle(access?.customerId ?? null),
        ]);
        if (cancelled) return;
        const [context, instance] = started;
        if (context.environment && context.environment !== config.environment) {
          throw new Error(
            fr
              ? `Environnement Paddle incohérent : le client est ${config.environment}, le serveur est ${context.environment}.`
              : `Paddle environment mismatch: client is ${config.environment}, server is ${context.environment}.`
          );
        }
        setCountry(context.country);
        setPaddle(instance);
        const address = previewAddress(context.country);
        const preview = (billingPeriod: BillingPeriod) =>
          instance.PricePreview({
            items: TIERS.map((tier) => ({
              priceId: tier.priceId[billingPeriod],
              quantity: 1,
            })),
            ...(address ?? {}),
          });
        const [monthly, yearly] = await Promise.all([preview("month"), preview("year")]);
        if (cancelled) return;
        const next: Record<string, string> = {};
        for (const lineItem of [
          ...monthly.data.details.lineItems,
          ...yearly.data.details.lineItems,
        ]) {
          next[lineItem.price.id] = lineItem.formattedTotals.total;
        }
        setTotals(next);
        setLoading(false);
      } catch (caught) {
        if (cancelled) return;
        console.error("[paddle] pricing preview failed", caught);
        setError(caught instanceof Error ? caught.message : String(caught));
        setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [fr, user?.id]);

  const subscribe = useCallback(
    async (tier: Tier) => {
      if (!paddle) return;
      setCheckoutError(null);
      setBusyTier(tier.name);
      try {
        const priceId = tier.priceId[period];
        if (!totals[priceId]) {
          throw new Error(
            fr
              ? "Le prix de cette offre n'est pas encore chargé. Réessayez dans un instant."
              : "This plan's price is not loaded yet. Try again in a moment."
          );
        }
        const customData: Record<string, unknown> = {
          tier: tier.name,
          planKey: tier.planKey,
          period,
        };
        if (user) {
          customData.userId = user.id;
          if (workspaceId) customData.workspaceId = workspaceId;
        }
        paddle.Checkout.open({
          items: [{ priceId, quantity: 1 }],
          ...(user ? { customer: { email: user.email } } : {}),
          customData,
          settings: {
            displayMode: "overlay",
            variant: "one-page",
            theme: "light",
            locale: fr ? "fr" : "en",
            successUrl: `${window.location.origin}/welcome`,
          },
        });
      } catch (caught) {
        console.error("[paddle] checkout open failed", caught);
        setCheckoutError(caught instanceof Error ? caught.message : String(caught));
      } finally {
        setBusyTier(null);
      }
    },
    [fr, paddle, period, totals, user, workspaceId]
  );

  return (
    <header className="st-hero st-prices-hero" data-compact>
      <div className="st-wrap">
        <div className="st-enter">
          <h1 className="v2-title">
            {fr ? "Quatre offres, un seul moteur" : "Four plans, one engine"}
          </h1>
          <div className="st-prices-bar">
            <p className="st-lede">
              {fr
                ? "Les prix sont localisés automatiquement par Paddle selon votre pays. Chaque offre commence par 14 jours d'essai gratuit."
                : "Prices are localized automatically by Paddle for your country. Every plan starts with a 14-day free trial."}
            </p>
            <div className="st-prices-controls">
              <div className="st-segment">
                {(["month", "year"] as BillingPeriod[]).map((option) => (
                  <button
                    key={option}
                    type="button"
                    onClick={() => setPeriod(option)}
                    aria-pressed={period === option}
                  >
                    {option === "month" ? (fr ? "Mensuel" : "Monthly") : fr ? "Annuel" : "Yearly"}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>

        {error ? (
          <p className="scr-note" data-tone="bad" role="alert">
            {fr
              ? `Paiement Paddle indisponible : ${error}`
              : `Paddle checkout unavailable: ${error}`}
          </p>
        ) : null}
        {checkoutError ? (
          <p className="scr-note" data-tone="bad" role="alert">
            {checkoutError}
          </p>
        ) : null}

        <ul className="st-plans st-plans-4">
          {TIERS.map((tier, index) => {
            const priceId = tier.priceId[period];
            const total = totals[priceId];
            const featured = tier.planKey === "team";
            return (
              <li
                key={tier.planKey}
                data-featured={featured || undefined}
                data-theme={featured ? "light" : undefined}
                style={{ "--order": index } as CSSProperties}
              >
                <article>
                  <header>
                    <h2 className="v2-heading">{tier.name}</h2>
                    {featured ? <span>{fr ? "Recommandée" : "Recommended"}</span> : null}
                  </header>
                  <p className="st-plan-for">{tier.description[fr ? "fr" : "en"]}</p>
                  <p className="st-price" aria-live="polite">
                    {total ? (
                      <strong key={total}>{total}</strong>
                    ) : (
                      <strong>{loading ? "…" : "—"}</strong>
                    )}{" "}
                    <span>
                      {period === "month" ? (fr ? "/ mois" : "/ month") : fr ? "/ an" : "/ year"}
                    </span>
                  </p>
                  <button
                    type="button"
                    className={`v2-btn ${featured ? "v2-btn-primary" : "v2-btn-quiet"}`}
                    disabled={!paddle || loading || !total || busyTier !== null}
                    onClick={() => void subscribe(tier)}
                  >
                    {busyTier === tier.name
                      ? fr
                        ? "Ouverture…"
                        : "Opening…"
                      : fr
                        ? `Choisir ${tier.name}`
                        : `Choose ${tier.name}`}
                  </button>
                  <ul>
                    {tier.features[fr ? "fr" : "en"].map((feature) => (
                      <li key={feature}>
                        <Check size={16} aria-hidden="true" /> {feature}
                      </li>
                    ))}
                  </ul>
                </article>
              </li>
            );
          })}
        </ul>
        <p className="st-foot-note">
          {country
            ? fr
              ? `Prix affichés pour votre pays (${country}) par Paddle. Les taxes sont calculées au paiement.`
              : `Prices shown for your country (${country}) by Paddle. Tax is calculated at checkout.`
            : fr
              ? "Prix localisés par Paddle. Les taxes sont calculées au paiement."
              : "Prices localized by Paddle. Tax is calculated at checkout."}
          {user
            ? fr
              ? " Votre e-mail de compte sera prérempli."
              : " Your account email will be prefilled."
            : ""}
        </p>
      </div>
    </header>
  );
}
