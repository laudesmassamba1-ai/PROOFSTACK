import { type Invoice, SALES_TERMS_VERSION } from "@proofcore/contracts";
import { CreditCard, ExternalLink, Loader2, Lock, Smartphone } from "lucide-react";
import type React from "react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { Receipt } from "../../components/app/Receipt.js";
import { Empty, ErrorState, Field, Loading } from "../../components/app/ui.js";
import { useI18n } from "../../i18n/index.js";
import { PageHeader } from "../../layouts/AppLayout.js";
import { ApiError, apiFetch, postJson } from "../../lib/api.js";
import { planLabel, sandboxOutcomeLabel } from "../../lib/appLabels.js";
import { errorText } from "../../lib/errorText.js";
import { formatDay, formatMinor } from "../../lib/format.js";
import { useSession } from "../../lib/session.js";
import "../../styles/checkout.css";

/**
 * Paying for a plan.
 *
 * There is no card field here, and there must never be one. The card number, its expiry
 * date and its security code are typed on SasPay's own page; PROOFCORE sends the person
 * there and then asks SasPay, from the server, whether the payment succeeded. Mobile money
 * needs a phone number and a network, which are not card data, so those are asked here.
 */

type Method = "card" | "mobile_money";
type Period = "monthly" | "yearly";
type Outcome = "success" | "declined" | "cancelled" | "expired";

interface CheckoutMethods {
  sandbox: boolean;
  paymentAvailable: boolean;
  currencies: string[];
  card: { available: boolean; currencies?: string[] };
  mobileMoney: {
    available: boolean;
    countries: string[];
    networks: { code: string; name: string; country: string; currency?: string }[];
  };
}

interface PlanOption {
  key: string;
  name: string;
  rank: number;
  publiclyAvailable?: boolean;
  prices: { period: Period; amount: { currency: string; minor: string } }[];
}

interface CurrentSubscription {
  planKey: string;
  planName: string;
  entitled: boolean;
  currentPeriodEnd: string | null;
  renewable?: boolean;
}

interface StartResponse {
  intent: { id: string };
  redirectUrl?: string;
}

interface PaymentStatus {
  intentId: string;
  receiptId?: string;
  state: string;
  entitled: boolean;
  planKey: string;
  period: Period;
  amount: { currency: string; minor: string };
  sandbox: boolean;
  redirectUrl?: string;
}

/** The server applies the same rule; here it only saves a round trip. */
function phoneProblem(raw: string): "required" | "invalid" | null {
  const phone = raw.replace(/[\s.\-()]/g, "");
  if (!phone) return "required";
  return /^\+?[0-9]{8,15}$/.test(phone) ? null : "invalid";
}

function countryName(code: string, locale: string): string {
  try {
    return new Intl.DisplayNames([locale], { type: "region" }).of(code) ?? code;
  } catch {
    return code;
  }
}

function money(amount: { currency: string; minor: string }, fr: boolean): string {
  return formatMinor(amount.minor, amount.currency, fr ? "fr-FR" : "en-US");
}

function returnPath(intentId: string): string {
  return `/app/billing/checkout/return?intent=${encodeURIComponent(intentId)}`;
}

function checkoutPath(planKey: string, period: Period): string {
  return `/app/billing/checkout?plan=${encodeURIComponent(planKey)}&period=${period}`;
}

/** Only a web page over TLS is worth leaving the app for. */
function secureUrl(url: string | undefined): string | null {
  if (!url) return null;
  try {
    return new URL(url).protocol === "https:" ? url : null;
  } catch {
    return null;
  }
}

function TestNotice({ fr }: { fr: boolean }) {
  return (
    <p className="scr-note pay-test" role="note">
      <strong>{fr ? "Paiement de test." : "Test payment."}</strong>{" "}
      {fr
        ? "Aucun argent ne sera débité et la page SasPay ne s'ouvrira pas : vous choisirez vous-même le résultat."
        : "No money will be taken and the SasPay page will not open: you will choose the outcome yourself."}
    </p>
  );
}

export function Checkout() {
  const { workspaceId, workspaces } = useSession();
  const { locale } = useI18n();
  const fr = locale === "fr";
  const navigate = useNavigate();
  const [search, setSearch] = useSearchParams();
  const planKey = search.get("plan") ?? "";
  const period: Period = search.get("period") === "yearly" ? "yearly" : "monthly";

  const [methods, setMethods] = useState<CheckoutMethods | null>(null);
  const [plans, setPlans] = useState<PlanOption[]>([]);
  const [current, setCurrent] = useState<CurrentSubscription | null>(null);
  const [loadError, setLoadError] = useState<ApiError | Error | null>(null);

  const [method, setMethod] = useState<Method>("card");
  const [accepted, setAccepted] = useState(false);
  const [country, setCountry] = useState("");
  const [network, setNetwork] = useState("");
  const [phone, setPhone] = useState("");
  const [fields, setFields] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<{ text: string; intentId?: string } | null>(null);
  const phoneRef = useRef<HTMLInputElement | null>(null);
  const networkRef = useRef<HTMLSelectElement | null>(null);

  const load = useCallback(async () => {
    if (!workspaceId) return;
    setLoadError(null);
    try {
      const [available, catalogue, billing] = await Promise.all([
        apiFetch<CheckoutMethods>(`/api/v1/checkout/methods?workspaceId=${workspaceId}`, {
          timeoutMs: 35_000,
        }),
        apiFetch<{ items: PlanOption[] }>("/api/v1/plans"),
        apiFetch<{ subscription: CurrentSubscription }>(
          `/api/v1/billing?workspaceId=${workspaceId}`
        ),
      ]);
      setMethods(available);
      setPlans(catalogue.items);
      setCurrent(billing.subscription);
      setCountry(available.mobileMoney.countries[0] ?? "");
      if (!available.card.available && available.mobileMoney.available) setMethod("mobile_money");
    } catch (caught) {
      setLoadError(caught as ApiError);
    }
  }, [workspaceId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!workspaceId) {
    return (
      <Empty
        title={fr ? "Aucun espace sélectionné" : "No workspace selected"}
        body={
          fr
            ? "Choisissez un espace dans l'en-tête avant de payer une offre."
            : "Pick a workspace in the header before paying for a plan."
        }
        tester="empty"
      />
    );
  }
  if (loadError) return <ErrorState error={loadError} onRetry={() => void load()} />;
  if (!methods || !current)
    return <Loading label={fr ? "Préparation du paiement…" : "Preparing the payment…"} />;

  const plan = plans.find((entry) => entry.key === planKey && entry.publiclyAvailable !== false);
  const networks = methods.mobileMoney.networks.filter((entry) => entry.country === country);
  const chosenNetwork = networks.find((entry) => entry.code === network) ?? networks[0];

  // Mobile money is charged in the currency of the wallet's country. A card takes the
  // currency the link asked for when a card can be charged in it, else the first it can.
  const currencies =
    method === "card" ? (methods.card.currencies ?? methods.currencies) : methods.currencies;
  const priceIn = (currency: string | undefined, wanted: Period) =>
    plan?.prices.find(
      (price) =>
        price.period === wanted &&
        price.amount.currency === currency &&
        currencies.includes(currency)
    );
  const currency =
    method === "mobile_money" && chosenNetwork?.currency
      ? chosenNetwork.currency
      : [search.get("currency")?.toUpperCase(), ...currencies].find(
          (code) => code && priceIn(code, period)
        );
  const price = priceIn(currency, period);

  if (!plan || BigInt(plan.prices[0]?.amount.minor ?? "0") <= 0n) {
    return (
      <div className="scr pay ws-enter">
        <PageHeader
          title={fr ? "Choisissez d'abord une offre" : "Choose a plan first"}
          description={
            fr
              ? "Cette adresse ne désigne aucune offre que vous pouvez payer en ligne."
              : "This address does not name a plan you can pay for online."
          }
        />
        <Link className="app-btn app-btn-primary" to="/app/billing">
          {fr ? "Voir les offres" : "See the plans"}
        </Link>
      </div>
    );
  }

  const role = workspaces.find((workspace) => workspace.id === workspaceId)?.role;
  const currentRank = plans.find((entry) => entry.key === current.planKey)?.rank ?? 0;
  const renewing = current.entitled && current.planKey === plan.key && current.renewable;
  const blocked = !methods.paymentAvailable
    ? fr
      ? "Cette offre ouvre prochainement. Rien n'est débité."
      : "This plan opens soon. Nothing is charged."
    : role !== "owner" && role !== "admin"
      ? fr
        ? "Seul un propriétaire ou un administrateur de l'espace peut payer une offre."
        : "Only an owner or an admin of the workspace can pay for a plan."
      : current.entitled && current.planKey === plan.key && !current.renewable
        ? fr
          ? `Cet espace a déjà l'offre ${plan.name}. Vous n'avez rien à payer.`
          : `This workspace is already on ${plan.name}. You have nothing to pay.`
        : current.entitled && plan.rank < currentRank
          ? fr
            ? "Votre offre actuelle est supérieure. Pour en changer, passez par la page Facturation : elle attend la fin de la période déjà payée."
            : "Your current plan is higher. To switch down, use the Billing page: it waits for the period you already paid."
          : !price
            ? fr
              ? "Cette offre n'a pas de tarif dans une devise acceptée pour ce moyen de paiement."
              : "This plan has no price in a currency accepted for this payment method."
            : null;

  const fieldText = (key: string): string | undefined => {
    const code = fields[key];
    if (!code) return undefined;
    if (key === "phone")
      return code === "required"
        ? fr
          ? "Saisissez le numéro du compte Mobile Money."
          : "Enter the mobile money account number."
        : fr
          ? "Ce numéro n'est pas valide. Utilisez 8 à 15 chiffres, avec l'indicatif du pays."
          : "This number is not valid. Use 8 to 15 digits, with the country code.";
    return fr ? "Choisissez une option de la liste." : "Choose an option from the list.";
  };

  const showFieldErrors = (next: Record<string, string>) => {
    setFields(next);
    if (next.phone) phoneRef.current?.focus();
    else if (next.network) networkRef.current?.focus();
  };

  const pay = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy || blocked || !price) return;
    setProblem(null);
    setFields({});
    if (method === "mobile_money") {
      const wrong = phoneProblem(phone);
      if (wrong) return showFieldErrors({ phone: wrong });
    }
    setBusy(true);
    try {
      const start = await postJson<StartResponse>(
        "/api/v1/checkout/start",
        {
          workspaceId,
          planKey: plan.key,
          period,
          currency: price.amount.currency,
          method,
          returnTo: "checkout",
          acceptedTerms: SALES_TERMS_VERSION,
          ...(method === "mobile_money"
            ? { phone: phone.trim(), country, network: chosenNetwork?.code }
            : {}),
        },
        // The provider gets 15 s to answer: giving up earlier would hide a payment it opened.
        25_000
      );
      const hosted = secureUrl(start.redirectUrl);
      if (hosted) {
        window.location.assign(hosted);
        return;
      }
      navigate(returnPath(start.intent.id));
    } catch (caught) {
      setBusy(false);
      if (caught instanceof ApiError && caught.code === "card_not_available") {
        setMethods({ ...methods, card: { ...methods.card, available: false } });
        if (methods.mobileMoney.available) setMethod("mobile_money");
      }
      const details = caught instanceof ApiError ? caught.details : undefined;
      const named = (details as { fields?: Record<string, string> } | undefined)?.fields;
      if (named) return showFieldErrors(named);
      const intentId = (details as { intentId?: string } | undefined)?.intentId;
      setProblem(
        intentId
          ? {
              intentId,
              text: fr
                ? "Un autre paiement est déjà en cours pour cette offre. Terminez-le avant d'en ouvrir un autre."
                : "Another payment is already open for this plan. Finish it before starting another.",
            }
          : { text: errorText(caught, fr) }
      );
    }
  };

  const perPeriod =
    period === "monthly"
      ? fr
        ? "pour un mois"
        : "for one month"
      : fr
        ? "pour un an"
        : "for one year";

  return (
    <div className="scr pay ws-enter">
      <PageHeader
        title={fr ? `Payer l'offre ${plan.name}` : `Pay for ${plan.name}`}
        description={
          fr
            ? "Vérifiez le montant, choisissez votre moyen de paiement. L'offre s'active quand SasPay confirme le paiement à notre serveur."
            : "Check the amount and choose how to pay. The plan starts when SasPay confirms the payment to our server."
        }
      />
      {methods.sandbox && methods.paymentAvailable ? <TestNotice fr={fr} /> : null}

      <form className="pay-grid" onSubmit={(event) => void pay(event)} noValidate>
        <section className="ws-panel pay-order" aria-labelledby="pay-order-title">
          <h2 id="pay-order-title">{fr ? "Votre commande" : "Your order"}</h2>
          <p className="pay-amount">
            <strong data-testid="pay-amount">{price ? money(price.amount, fr) : "—"}</strong>
            <span>{perPeriod}</span>
          </p>
          <fieldset className="ws-segmented pay-period">
            <legend className="sr-only">{fr ? "Durée payée" : "Paid period"}</legend>
            {(["monthly", "yearly"] as const).map((option) => (
              <button
                key={option}
                type="button"
                aria-pressed={period === option}
                disabled={busy}
                onClick={() => {
                  const next = new URLSearchParams(search);
                  next.set("period", option);
                  setSearch(next, { replace: true });
                }}
              >
                {option === "monthly" ? (fr ? "Un mois" : "One month") : fr ? "Un an" : "One year"}
              </button>
            ))}
          </fieldset>
          <dl className="scr-facts">
            <div>
              <dt>{fr ? "Offre" : "Plan"}</dt>
              <dd>{plan.name}</dd>
            </div>
            <div>
              <dt>{fr ? "Renouvellement" : "Renewal"}</dt>
              <dd>{fr ? "Jamais automatique" : "Never automatic"}</dd>
            </div>
            {renewing ? (
              <div>
                <dt>{fr ? "Jours restants" : "Days left"}</dt>
                <dd>{fr ? "Conservés, la durée s'ajoute" : "Kept, the new period is added"}</dd>
              </div>
            ) : null}
          </dl>
          <p className="ws-hint">
            {fr
              ? "Des frais de transaction SasPay peuvent s'ajouter à ce montant."
              : "SasPay transaction fees may be added to this amount."}
          </p>
        </section>

        <section className="ws-panel pay-method" aria-labelledby="pay-method-title">
          <h2 id="pay-method-title">{fr ? "Moyen de paiement" : "Payment method"}</h2>
          <div className="pay-options" role="radiogroup" aria-labelledby="pay-method-title">
            <MethodCard
              value="card"
              checked={method === "card"}
              disabled={busy || !methods.card.available}
              onSelect={setMethod}
              icon={<CreditCard size={20} aria-hidden />}
              title={fr ? "Carte bancaire" : "Bank card"}
              body={
                methods.card.available
                  ? fr
                    ? "Vous saisissez votre carte sur la page sécurisée de SasPay."
                    : "You type your card on SasPay's secure page."
                  : fr
                    ? "Bientôt disponible. Payez par Mobile Money en attendant."
                    : "Coming soon. Pay with mobile money for now."
              }
            />
            <MethodCard
              value="mobile_money"
              checked={method === "mobile_money"}
              disabled={busy || !methods.mobileMoney.available}
              onSelect={setMethod}
              icon={<Smartphone size={20} aria-hidden />}
              title="Mobile Money"
              body={
                methods.mobileMoney.available
                  ? fr
                    ? "Vous confirmez le paiement sur votre téléphone."
                    : "You confirm the payment on your phone."
                  : fr
                    ? "Indisponible ici pour le moment."
                    : "Not available here right now."
              }
            />
          </div>

          {method === "card" ? (
            <p key="card" className="pay-panel pay-safe">
              <Lock size={18} aria-hidden />
              <span>
                {fr
                  ? "Le numéro, la date et le code de votre carte se saisissent uniquement sur la page sécurisée de SasPay. PROOFCORE ne les voit jamais et ne les enregistre pas. Le débit se fait en dollars : votre banque applique son taux de change."
                  : "Your card number, date and security code are typed only on SasPay's secure page. PROOFCORE never sees or stores them. The charge is in US dollars: your bank applies its exchange rate."}
              </span>
            </p>
          ) : (
            <div key="mobile" className="pay-panel pay-fields">
              <Field
                label={fr ? "Pays" : "Country"}
                htmlFor="pay-country"
                error={fieldText("country")}
              >
                <select
                  id="pay-country"
                  className="app-select"
                  value={country}
                  disabled={busy}
                  onChange={(event) => {
                    setCountry(event.target.value);
                    setNetwork("");
                  }}
                >
                  {methods.mobileMoney.countries.map((code) => (
                    <option key={code} value={code}>
                      {countryName(code, locale)}
                    </option>
                  ))}
                </select>
              </Field>
              <Field
                label={fr ? "Réseau" : "Network"}
                htmlFor="pay-network"
                error={fieldText("network")}
              >
                <select
                  id="pay-network"
                  ref={networkRef}
                  className="app-select"
                  value={chosenNetwork?.code ?? ""}
                  disabled={busy}
                  onChange={(event) => setNetwork(event.target.value)}
                >
                  {networks.map((entry) => (
                    <option key={entry.code} value={entry.code}>
                      {entry.name}
                    </option>
                  ))}
                </select>
              </Field>
              <div className="pay-phone">
                <label className="app-label" htmlFor="pay-phone">
                  {fr ? "Numéro de téléphone" : "Phone number"}
                </label>
                <input
                  id="pay-phone"
                  ref={phoneRef}
                  className="app-input"
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  maxLength={24}
                  placeholder={country === "CG" ? "+242 06 000 00 00" : "+229 01 00 00 00 00"}
                  value={phone}
                  disabled={busy}
                  aria-invalid={fields.phone ? true : undefined}
                  aria-describedby="pay-phone-help"
                  onChange={(event) => {
                    setPhone(event.target.value);
                    if (fields.phone) setFields({});
                  }}
                />
                <p
                  id="pay-phone-help"
                  className={fields.phone ? "ws-field-error" : "ws-hint"}
                  role={fields.phone ? "alert" : undefined}
                >
                  {fieldText("phone") ??
                    (fr
                      ? "Avec l'indicatif du pays. Une demande de confirmation y sera envoyée."
                      : "With the country code. A confirmation request will be sent to it.")}
                </p>
              </div>
            </div>
          )}

          {blocked ? (
            <p className="scr-note" role="note">
              {blocked}
            </p>
          ) : null}
          {problem ? (
            <p className="scr-note" data-tone="bad" role="alert">
              {problem.text}{" "}
              {problem.intentId ? (
                <Link className="ws-link" to={returnPath(problem.intentId)}>
                  {fr ? "Suivre ce paiement" : "Follow this payment"}
                </Link>
              ) : null}
            </p>
          ) : null}

          <label className="pay-terms">
            <input
              type="checkbox"
              checked={accepted}
              disabled={busy}
              onChange={(event) => setAccepted(event.target.checked)}
            />
            <span>
              {fr ? "J'accepte les " : "I accept the "}
              <Link className="ws-link" to="/legal/sales" target="_blank">
                {fr ? "conditions de vente" : "terms of sale"}
              </Link>
              {fr
                ? " et je demande l'ouverture immédiate de l'offre."
                : " and I ask for the plan to start at once."}
            </span>
          </label>

          <div className="scr-actions">
            <button
              type="submit"
              className="app-btn app-btn-primary pay-submit"
              data-haptic="selection"
              disabled={busy || blocked !== null || !accepted}
              aria-busy={busy}
            >
              {busy ? <Loader2 size={16} className="animate-spin" aria-hidden /> : null}
              {method === "card"
                ? fr
                  ? "Payer par carte sur la page sécurisée"
                  : "Pay by card on the secure page"
                : fr
                  ? "Envoyer la demande sur mon téléphone"
                  : "Send the request to my phone"}
            </button>
            <Link className="scr-quiet" to="/app/billing">
              {fr ? "Revenir aux offres" : "Back to plans"}
            </Link>
          </div>
        </section>
      </form>
    </div>
  );
}

function MethodCard({
  value,
  checked,
  disabled,
  onSelect,
  icon,
  title,
  body,
}: {
  value: Method;
  checked: boolean;
  disabled: boolean;
  onSelect: (method: Method) => void;
  icon: React.ReactNode;
  title: string;
  body: string;
}) {
  return (
    <label className="pay-option" data-disabled={disabled || undefined}>
      <input
        type="radio"
        name="payment-method"
        value={value}
        checked={checked}
        disabled={disabled}
        onChange={() => onSelect(value)}
      />
      <span className="pay-option-icon">{icon}</span>
      <span className="pay-option-text">
        <strong>{title}</strong>
        <span>{body}</span>
      </span>
      <span className="pay-option-dot" aria-hidden />
    </label>
  );
}

/** Every three seconds at first, then every ten, then the person asks. */
const FAST_POLLS = 10;
const MAX_POLLS = 25;
const WAITING = new Set(["CREATED", "PENDING", "PROCESSING"]);

/**
 * Where SasPay sends the payer back. Arriving here proves nothing: the page asks the
 * server, the server asks SasPay, and only that answer is shown as paid.
 */
export function CheckoutReturn() {
  const { workspaceId } = useSession();
  const { locale } = useI18n();
  const fr = locale === "fr";
  const [search] = useSearchParams();
  const intentId = search.get("intent") ?? "";
  const [status, setStatus] = useState<PaymentStatus | null>(null);
  const [receipt, setReceipt] = useState<Invoice | null>(null);
  const receiptId = status?.receiptId;
  useEffect(() => {
    if (!receiptId || !workspaceId) return;
    // Without it the page still says the payment is confirmed; the receipt stays in Billing.
    apiFetch<{ invoice: Invoice }>(
      `/api/v1/billing/invoices/${receiptId}?workspaceId=${workspaceId}`
    ).then(
      (data) => setReceipt(data.invoice),
      () => undefined
    );
  }, [receiptId, workspaceId]);
  const [accessUntil, setAccessUntil] = useState<string | null>(null);
  const [error, setError] = useState<ApiError | Error | null>(null);
  const [polls, setPolls] = useState(0);
  const [busy, setBusy] = useState<"check" | "settle" | null>(null);

  const check = useCallback(async () => {
    if (!workspaceId || !intentId) return;
    try {
      const next = await apiFetch<PaymentStatus>(
        `/api/v1/checkout/${encodeURIComponent(intentId)}?workspaceId=${workspaceId}`,
        // The server may read two SasPay routes before it can answer.
        { timeoutMs: 35_000 }
      );
      setStatus(next);
      setError(null);
      if (next.entitled) {
        const billing = await apiFetch<{ subscription: CurrentSubscription }>(
          `/api/v1/billing?workspaceId=${workspaceId}`
        ).catch(() => null);
        setAccessUntil(billing?.subscription.currentPeriodEnd ?? null);
      }
    } catch (caught) {
      setError(caught as ApiError);
    } finally {
      setPolls((count) => count + 1);
    }
  }, [workspaceId, intentId]);

  useEffect(() => {
    void check();
  }, [check]);

  // A 404 is final; a lost network or a 429 is not, and waits for the slower rhythm.
  const refused = error instanceof ApiError && error.status >= 400 && error.status < 429;
  const waiting = !refused && (status ? WAITING.has(status.state) : error !== null);
  useEffect(() => {
    // A test payment changes only when someone picks its outcome below.
    if (!waiting || status?.sandbox || polls === 0 || polls >= MAX_POLLS) return;
    const delay = error || polls > FAST_POLLS ? 10_000 : 3_000;
    const timer = window.setTimeout(() => void check(), delay);
    return () => window.clearTimeout(timer);
  }, [waiting, status?.sandbox, polls, error, check]);

  const checkNow = async () => {
    setBusy("check");
    await check();
    setBusy(null);
  };

  const settle = async (outcome: Outcome) => {
    setBusy("settle");
    try {
      await postJson(
        `/api/v1/checkout/${encodeURIComponent(intentId)}/sandbox/settle?workspaceId=${workspaceId}`,
        { outcome }
      );
      await check();
    } catch (caught) {
      setError(caught as ApiError);
    } finally {
      setBusy(null);
    }
  };

  if (!workspaceId || !intentId || (refused && !status)) {
    return (
      <div className="scr pay ws-enter">
        <PageHeader
          title={fr ? "Paiement introuvable" : "Payment not found"}
          description={
            fr
              ? "Cette adresse ne correspond à aucun paiement de cet espace. Tous vos paiements sont dans la page Facturation."
              : "This address matches no payment in this workspace. All your payments are on the Billing page."
          }
        />
        <Link className="app-btn app-btn-primary" to="/app/billing">
          {fr ? "Ouvrir la facturation" : "Open billing"}
        </Link>
      </div>
    );
  }
  if (!status && error) return <ErrorState error={error} onRetry={() => void checkNow()} />;
  if (!status)
    return <Loading label={fr ? "Vérification auprès de SasPay…" : "Checking with SasPay…"} />;

  const name = planLabel(status.planKey, capitalise(status.planKey), fr);
  const view = status.entitled
    ? "paid"
    : WAITING.has(status.state)
      ? "pending"
      : status.state === "SUCCEEDED"
        ? "review"
        : status.state === "FAILED"
          ? "failed"
          : "closed";
  const hosted = secureUrl(status.redirectUrl);

  const copy: Record<typeof view, { title: string; body: string }> = {
    paid: {
      title: fr ? "Paiement confirmé" : "Payment confirmed",
      body: status.sandbox
        ? fr
          ? "C'était un paiement de test : aucun argent n'a été débité."
          : "This was a test payment: no money was taken."
        : fr
          ? "SasPay a confirmé le paiement à notre serveur."
          : "SasPay confirmed the payment to our server.",
    },
    pending: {
      title: fr ? "Paiement en attente" : "Payment pending",
      body: status.sandbox
        ? fr
          ? "Choisissez le résultat à simuler. Il suit ensuite la même vérification qu'un vrai paiement."
          : "Choose the outcome to simulate. It then goes through the same verification as a real payment."
        : fr
          ? "SasPay ne l'a pas encore confirmé. Cette page se met à jour seule. Si vous avez reçu une demande sur votre téléphone, validez-la."
          : "SasPay has not confirmed it yet. This page updates by itself. If you received a request on your phone, approve it.",
    },
    failed: {
      title: fr ? "Paiement refusé" : "Payment declined",
      body: fr
        ? "SasPay indique que ce paiement a échoué. Votre offre n'a pas changé. Vous pouvez réessayer, ou choisir un autre moyen de paiement."
        : "SasPay reports that this payment failed. Your plan has not changed. You can try again, or choose another way to pay.",
    },
    closed: {
      title:
        status.state === "EXPIRED"
          ? fr
            ? "Paiement expiré"
            : "Payment expired"
          : fr
            ? "Paiement annulé"
            : "Payment cancelled",
      body: fr
        ? "Votre offre n'a pas changé. Vous pouvez recommencer quand vous voulez."
        : "Your plan has not changed. You can start again whenever you like.",
    },
    review: {
      title: fr ? "Paiement reçu, accès à vérifier" : "Payment received, access to review",
      body: fr
        ? "SasPay confirme le paiement, mais l'offre n'est pas active. Ne payez pas une seconde fois : écrivez-nous avec la référence ci-dessous."
        : "SasPay confirms the payment, but the plan is not active. Do not pay again: write to us with the reference below.",
    },
  };

  return (
    <div className="scr pay ws-enter">
      <PageHeader title={copy[view].title} description={copy[view].body} />
      {status.sandbox && view === "pending" ? <TestNotice fr={fr} /> : null}

      <section className="ws-panel pay-result" data-view={view} aria-live="polite">
        {view === "paid" ? (
          <p className="pay-active">
            {fr ? `L'offre ${name} est active.` : `${name} plan activated.`}
          </p>
        ) : null}
        <dl className="scr-facts">
          <div>
            <dt>{fr ? "Offre" : "Plan"}</dt>
            <dd>
              {name},{" "}
              {status.period === "yearly"
                ? fr
                  ? "un an"
                  : "one year"
                : fr
                  ? "un mois"
                  : "one month"}
            </dd>
          </div>
          <div>
            <dt>{fr ? "Montant" : "Amount"}</dt>
            <dd>{money(status.amount, fr)}</dd>
          </div>
          {view === "paid" && accessUntil ? (
            <div>
              <dt>{fr ? "Accès jusqu'au" : "Access until"}</dt>
              <dd>{formatDay(accessUntil)}</dd>
            </div>
          ) : null}
        </dl>
        <p className="scr-ref">
          {fr ? "Référence" : "Reference"} <code>{status.intentId}</code>
        </p>

        {error ? (
          <p className="scr-note" data-tone="bad" role="alert">
            {fr
              ? "La dernière vérification n'a pas abouti. L'état affiché est le dernier connu."
              : "The last check did not go through. The state shown is the last known one."}
          </p>
        ) : null}

        {view === "pending" && status.sandbox ? (
          <fieldset className="pay-sandbox" disabled={busy !== null}>
            <legend>{fr ? "Résultat à simuler" : "Outcome to simulate"}</legend>
            <div className="scr-actions">
              {(["success", "declined", "cancelled", "expired"] as const).map((outcome) => (
                <button
                  key={outcome}
                  type="button"
                  className={`app-btn ${outcome === "success" ? "app-btn-primary" : ""}`}
                  onClick={() => void settle(outcome)}
                >
                  {sandboxOutcomeLabel(outcome, fr)}
                </button>
              ))}
            </div>
          </fieldset>
        ) : null}

        <div className="scr-actions">
          {view === "pending" && !status.sandbox ? (
            <>
              {hosted ? (
                <a className="app-btn app-btn-primary" href={hosted}>
                  <ExternalLink size={16} aria-hidden />
                  {fr ? "Reprendre sur la page sécurisée" : "Resume on the secure page"}
                </a>
              ) : null}
              <button
                type="button"
                className="app-btn"
                disabled={busy !== null}
                onClick={() => void checkNow()}
              >
                {busy === "check" ? (
                  <Loader2 size={16} className="animate-spin" aria-hidden />
                ) : null}
                {fr ? "Vérifier maintenant" : "Check now"}
              </button>
            </>
          ) : null}
          {view === "paid" ? (
            <Link className="app-btn app-btn-primary" to="/app">
              {fr ? "Ouvrir mon espace" : "Open my workspace"}
            </Link>
          ) : null}
          {view === "closed" || view === "failed" ? (
            <Link
              className="app-btn app-btn-primary"
              to={checkoutPath(status.planKey, status.period)}
            >
              {fr ? "Recommencer le paiement" : "Start the payment again"}
            </Link>
          ) : null}
          {view === "review" ? (
            <Link className="app-btn app-btn-primary" to="/support">
              {fr ? "Contacter l'assistance" : "Contact support"}
            </Link>
          ) : null}
          <Link className="scr-quiet" to="/app/billing">
            {fr ? "Voir la facturation" : "View billing"}
          </Link>
        </div>
      </section>
      {view === "paid" && receipt ? <Receipt invoice={receipt} printing /> : null}
    </div>
  );
}

function capitalise(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}
