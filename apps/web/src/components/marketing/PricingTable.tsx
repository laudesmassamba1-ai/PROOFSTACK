import { PLANS, SUPPORTED_CURRENCIES, yearlySavingPercent } from "@proofcore/billing";
import { type EntitlementKey, type Plan, planSchema } from "@proofcore/contracts";
import { Money } from "@proofcore/core";
import { Check, ChevronDown, Minus } from "lucide-react";
import { type CSSProperties, useMemo, useState } from "react";
import { Link } from "react-router";
import { type MessageKey, useI18n } from "../../i18n/index.js";
import { useSession } from "../../lib/session.js";
import { Band } from "./Site.js";

type Period = "monthly" | "yearly";

/**
 * Entitlements that are sold but not shipped yet.
 *
 * Showing a checkmark for something the product cannot do is the one kind of
 * dishonesty this pricing page must never commit: a paying customer would buy a
 * promise and find nothing. They are rendered as "coming" until they exist.
 *
 * Checked on 14 December 2026: no route of the API reads any of these four keys. The
 * GitHub integration is the sync of a repository, which is not the CLI running in GitHub
 * Actions: that one works today, on every plan.
 */
const NOT_YET_SHIPPED = new Set<EntitlementKey>([
  "github_integration",
  "client_sharing",
  "advanced_reports",
  "priority_support",
]);

const FEATURED = "team";

/** Who each plan is for. The figures under it say the rest, and they come from the catalogue. */
const FOR_WHOM: Record<string, { fr: string; en: string }> = {
  starter: { fr: "Pour suivre vos premiers sites", en: "To follow your first sites" },
  developer: {
    fr: "Pour contrôler chaque livraison, avec l'API",
    en: "To check every release, with the API",
  },
  team: {
    fr: "Pour une équipe qui corrige ensemble",
    en: "For a team that fixes things together",
  },
  agency: {
    fr: "Pour les sites de plusieurs clients",
    en: "For the sites of several clients",
  },
};

/** The five lines that separate one plan from the next, in the order a buyer asks. */
const KEY_LINES: { key: EntitlementKey; fr: [string, string]; en: [string, string] }[] = [
  { key: "project_limit", fr: ["projet", "projets"], en: ["project", "projects"] },
  {
    key: "monthly_ai_audits",
    fr: ["analyse ou audit IA par mois", "analyses et audits IA par mois"],
    en: ["analysis or AI audit a month", "analyses and AI audits a month"],
  },
  {
    key: "monthly_test_runs",
    fr: ["test en CLI par mois", "tests en CLI par mois"],
    en: ["CLI test run a month", "CLI test runs a month"],
  },
  {
    key: "team_members",
    fr: ["personne invitée", "personnes invitées"],
    en: ["invited person", "invited people"],
  },
  {
    key: "report_retention_days",
    fr: ["jour d'historique", "jours d'historique"],
    en: ["day of history", "days of history"],
  },
];

const ALL_LINES: { key: EntitlementKey; label: MessageKey }[] = [
  { key: "world_profiles", label: "mkt.pricing.worldProfiles" },
  { key: "flow_scenarios", label: "mkt.pricing.flowScenarios" },
  { key: "exit_datasets", label: "mkt.pricing.exitDatasets" },
  { key: "cli_access", label: "mkt.pricing.cli" },
  { key: "api_access", label: "mkt.pricing.api" },
  { key: "github_integration", label: "mkt.pricing.github" },
  { key: "advanced_reports", label: "mkt.pricing.advanced" },
  { key: "client_sharing", label: "mkt.pricing.client" },
];

/** `5,00 $US` says nothing more than `5 $US`: cents are written only when there are some. */
function formatPrice(currency: string, minor: bigint, fr: boolean): string {
  const amount = Money.of(currency, minor);
  return amount.format(
    fr ? "fr-FR" : "en-US",
    Number.isInteger(amount.toNumber())
      ? { minimumFractionDigits: 0, maximumFractionDigits: 0 }
      : {}
  );
}

/**
 * The plans. Prices are read from the plan definitions and formatted through the same Money
 * type the checkout uses. Nothing here computes a price, converts a currency, or repeats a
 * number that the billing layer also owns.
 */
export function PricingTable() {
  const { t, locale } = useI18n();
  const fr = locale === "fr";
  const [period, setPeriod] = useState<Period>("monthly");
  const [currency, setCurrency] = useState<string>("USD");

  const plans = useMemo(
    () => PLANS.map((plan) => planSchema.parse(plan)).filter((plan) => plan.publiclyAvailable),
    []
  );
  const saving = Math.max(0, ...plans.map((plan) => yearlySavingPercent(plan, currency) ?? 0));
  const number = (value: number) => value.toLocaleString(fr ? "fr-FR" : "en-US");

  return (
    <>
      <header className="st-hero st-prices-hero" data-compact>
        <div className="st-wrap">
          <div className="st-enter">
            <h1 className="v2-title">
              {fr
                ? "Le même moteur, à la taille de votre équipe"
                : "The same engine, sized to your team"}
            </h1>
            <div className="st-prices-bar">
              <p className="st-lede">
                {fr
                  ? "Les cinq modules sont dans chaque offre, avec le rapport complet. Vous payez le volume."
                  : "The five modules come with every plan, with the full report. You pay for volume."}
              </p>
              <div className="st-prices-controls">
                <div className="st-segment">
                  {(["monthly", "yearly"] as Period[]).map((option) => (
                    <button
                      key={option}
                      type="button"
                      onClick={() => setPeriod(option)}
                      aria-pressed={period === option}
                    >
                      {t(option === "monthly" ? "pricing.monthly" : "pricing.yearly")}
                      {option === "yearly" && saving > 0 ? (
                        <span>{fr ? `−${saving} %` : `−${saving}%`}</span>
                      ) : null}
                    </button>
                  ))}
                </div>
                <label className="st-select">
                  <span>{t("currency")}</span>
                  <select value={currency} onChange={(event) => setCurrency(event.target.value)}>
                    {SUPPORTED_CURRENCIES.map((code) => (
                      <option key={code} value={code}>
                        {code}
                      </option>
                    ))}
                  </select>
                  <ChevronDown size={16} aria-hidden="true" />
                </label>
              </div>
            </div>
          </div>

          <ul className="st-plans">
            {plans.map((plan, index) => (
              <li
                key={plan.id}
                data-featured={plan.key === FEATURED || undefined}
                data-theme={plan.key === FEATURED ? "light" : undefined}
                style={{ "--order": index } as CSSProperties}
              >
                <PlanColumn
                  plan={plan}
                  period={period}
                  currency={currency}
                  price={priceOf(plan, period, currency, fr)}
                  number={number}
                />
              </li>
            ))}
          </ul>
          <p className="st-foot-note">
            {t("pricing.founding")} {t("pricing.guarantee")}
          </p>
        </div>
      </header>

      <Band tone="paper">
        <div className="st-split">
          <h2 className="v2-title" data-rise="0">
            {fr ? "Essayez avant de payer" : "Try before you pay"}
          </h2>
          <dl className="st-try">
            <div>
              <dt>{fr ? "Sans compte" : "Without an account"}</dt>
              <dd>
                {fr
                  ? "Un scan d'une page publique depuis l'accueil, avec une partie des résultats."
                  : "A scan of one public page from the home page, with part of the results."}
              </dd>
            </div>
            <div>
              <dt>{fr ? "Avec un compte gratuit" : "With a free account"}</dt>
              <dd>
                {fr
                  ? `${t("pricing.free")}, d'une page chacune. Le rapport montre 60 % des contrôles et nomme les autres.`
                  : `${t("pricing.free")}, one page each. The report shows 60% of the checks and names the others.`}
              </dd>
            </div>
            <div>
              <dt>{fr ? "Avec une offre" : "With a plan"}</dt>
              <dd>
                {fr
                  ? "Le rapport complet, l'exploration du site page par page et les pages derrière une connexion."
                  : "The full report, the whole site page by page, and the pages behind a sign-in."}
              </dd>
            </div>
          </dl>
        </div>

        <UsageCalculator plans={plans} period={period} currency={currency} number={number} />

        <details className="st-details">
          <summary>
            {fr ? "Comparer toutes les capacités" : "Compare every capability"}
            <ChevronDown size={20} aria-hidden="true" />
          </summary>
          <section
            className="st-scroll"
            // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling region must be reachable with the keyboard
            tabIndex={0}
            aria-label={fr ? "Comparaison des offres" : "Plan comparison"}
          >
            <table className="st-compare">
              <thead>
                <tr>
                  <th scope="col">{t("pricing.compare.feature")}</th>
                  {plans.map((plan) => (
                    <th key={plan.key} scope="col">
                      {plan.name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {ALL_LINES.map((line) => (
                  <tr key={line.key}>
                    <th scope="row">{t(line.label)}</th>
                    {plans.map((plan) => (
                      <td key={plan.key}>
                        <Capability entitlement={line.key} value={plan.entitlements[line.key]} />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
          <p className="st-foot-note">
            {fr
              ? "« Bientôt » : la fonction n'existe pas encore. Lancer la CLI dans GitHub Actions fonctionne déjà, sur toutes les offres."
              : "“Coming”: the feature does not exist yet. Running the CLI in GitHub Actions already works, on every plan."}
          </p>
        </details>

        <details className="st-details">
          <summary>
            {fr ? "Comment se passe le renouvellement" : "How renewal works"}
            <ChevronDown size={20} aria-hidden="true" />
          </summary>
          <p>{t("pricing.renewal.body")}</p>
          <p>
            {plans
              .map((plan) =>
                fr
                  ? `${plan.name} : ${plan.graceDays} jours de grâce`
                  : `${plan.name}: ${plan.graceDays} days of grace`
              )
              .join(". ")}
            .
          </p>
        </details>
      </Band>
    </>
  );
}

function priceOf(plan: Plan, period: Period, currency: string, fr: boolean): string | null {
  const price = plan.prices.find(
    (entry) => entry.period === period && entry.amount.currency === currency
  );
  return price ? formatPrice(currency, BigInt(price.amount.minor), fr) : null;
}

function PlanColumn({
  plan,
  period,
  currency,
  price,
  number,
}: {
  plan: Plan;
  period: Period;
  currency: string;
  price: string | null;
  number: (value: number) => string;
}) {
  const { t, locale } = useI18n();
  // Someone already signed in has an account: send them to pay, not to sign up again.
  const signedIn = useSession().user !== null;
  const order = `plan=${plan.key}&period=${period}&currency=${currency}`;
  const featured = plan.key === FEATURED;
  return (
    <article>
      <header>
        <h2 className="v2-heading">{plan.name}</h2>
        {featured ? <span>{locale === "fr" ? "Conseillée" : "Recommended"}</span> : null}
      </header>
      <p className="st-plan-for">{FOR_WHOM[plan.key]?.[locale] ?? plan.description}</p>
      {price ? (
        <p className="st-price">
          <strong key={price}>{price}</strong>{" "}
          <span>{t(period === "monthly" ? "pricing.perMonth" : "pricing.perYear")}</span>
        </p>
      ) : (
        <p className="st-price">
          <span>{t("mkt.pricing.notOffered").replace("{currency}", currency)}</span>
        </p>
      )}
      <Link
        to={signedIn ? `/app/billing/checkout?${order}` : `/signup?${order}`}
        className={`v2-btn ${featured ? "v2-btn-primary" : "v2-btn-quiet"}`}
      >
        {t("pricing.cta").replace("{plan}", plan.name)}
      </Link>
      <ul>
        {KEY_LINES.map((line) => {
          const value = Number(plan.entitlements[line.key] ?? 0);
          const [one, many] = line[locale];
          const word = value === 1 || (value === 0 && locale === "fr") ? one : many;
          const unlimited = value === -1;
          return (
            <li key={line.key} data-none={value === 0 || undefined}>
              {unlimited && locale === "fr" ? (
                <strong className="st-cap">{many} sans limite</strong>
              ) : (
                <>
                  <strong>{unlimited ? "Unlimited" : number(value)}</strong> {word}
                </>
              )}
            </li>
          );
        })}
      </ul>
    </article>
  );
}

function Capability({
  entitlement,
  value,
}: {
  entitlement: EntitlementKey;
  value: number | boolean | undefined;
}) {
  const { t, locale } = useI18n();
  if (value === true && NOT_YET_SHIPPED.has(entitlement)) return <>{t("mkt.pricing.pending")}</>;
  if (typeof value === "number") {
    return (
      <>
        {value === -1
          ? t("mkt.pricing.unlimited")
          : value.toLocaleString(locale === "fr" ? "fr-FR" : "en-US")}
      </>
    );
  }
  const Icon = value ? Check : Minus;
  return (
    <>
      <Icon size={18} aria-hidden="true" />
      <span className="sr-only">
        {t(value ? "mkt.pricing.included" : "mkt.pricing.notIncluded")}
      </span>
    </>
  );
}

/**
 * A log slider (5 to 5,000 runs a month). The plan named is the smallest whose own quota
 * covers the volume, and its price is the one that is billed: the slider invents nothing.
 */
function UsageCalculator({
  plans,
  period,
  currency,
  number,
}: {
  plans: Plan[];
  period: Period;
  currency: string;
  number: (value: number) => string;
}) {
  const { t, locale } = useI18n();
  const fr = locale === "fr";
  const [slider, setSlider] = useState(50);
  const runs = Math.round(5 * 1000 ** (slider / 100));
  const recommended = [...plans]
    .filter((plan) => Number(plan.entitlements.monthly_test_runs) >= runs)
    .sort((a, b) => a.rank - b.rank)[0];
  const price = recommended ? priceOf(recommended, period, currency, fr) : null;
  const words = fr ? "tests en CLI par mois" : "CLI test runs a month";

  return (
    <div className="st-calc">
      <div>
        <label htmlFor="pricing-volume">
          {fr ? "Combien de tests lancez-vous en CLI ?" : "How many tests do you run from the CLI?"}
        </label>
        <input
          id="pricing-volume"
          type="range"
          min={0}
          max={100}
          value={slider}
          aria-valuetext={`${number(runs)} ${words}`}
          style={{ "--at": `${slider}%` } as CSSProperties}
          onChange={(event) => setSlider(Number(event.target.value))}
        />
        <p>
          <strong>{number(runs)}</strong> {words}
        </p>
      </div>
      <div aria-live="polite">
        {recommended ? (
          <>
            <p>{fr ? "L'offre qui suffit" : "The plan that is enough"}</p>
            <p className="v2-heading">{recommended.name}</p>
            <p>
              {price} {t(period === "monthly" ? "pricing.perMonth" : "pricing.perYear")}
            </p>
          </>
        ) : (
          <>
            <p>{t("pricing.calc.contact")}</p>
            <Link to="/support" className="v2-link">
              {t("pricing.calc.talk")}
            </Link>
          </>
        )}
      </div>
    </div>
  );
}
