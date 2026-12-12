import { ArrowRight } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router";
import { Card, Empty, ErrorState, Loading, Metric } from "../../components/app/ui.js";
import { useI18n } from "../../i18n/index.js";
import { PageHeader } from "../../layouts/AppLayout.js";
import { type ApiError, apiFetch } from "../../lib/api.js";
import { useSession } from "../../lib/session.js";

/**
 * The funnel, read.
 *
 * The figures existed since the onboarding was instrumented and nobody could see them:
 * they were reachable only by calling the API by hand, which means in practice never.
 * A funnel nobody reads is a funnel that does not exist.
 *
 * Three rules this screen keeps, because a conversion report is easy to make dishonest:
 *
 *   1. **Every rate shows its denominator.** "3 trials" is not a result; "3 of 12 who saw
 *      the wall" is. A percentage without the count behind it is a number to argue with.
 *   2. **A null rate is not a zero.** When nobody was shown the wall, the screen says so
 *      in words rather than printing 0 %, which would read as "nobody converts".
 *   3. **The two surfaces stay apart.** Onboarding screens and the wall are reported
 *      separately, because they answer different questions and mixing them makes both
 *      wrong.
 *
 * Nothing here is estimated: every figure is the server's own aggregation over a fixed
 * 30-day window, returned by `GET /api/v1/onboarding/metrics`.
 */

interface Funnel {
  sessions: number;
  screens: { step: string; viewed: number; completed: number; dropOff: number }[];
  plans: {
    recommended: number;
    selected: number;
    acceptedRecommended: number;
    acceptanceRate: number | null;
    dismissed: number;
    checkoutStarted: number;
    paid: number;
  };
  paywall: {
    shown: number;
    upgradeClicked: number;
    trialStarted: number;
    converted: number;
    conversionRate: number | null;
  };
  windowDays: number;
}

const STEP_LABELS: Record<string, { fr: string; en: string }> = {
  workspace: { fr: "Espace", en: "Workspace" },
  profile: { fr: "Rôle et risque", en: "Role and risk" },
  address: { fr: "Adresse", en: "Address" },
  analysis: { fr: "Analyse", en: "Analysis" },
  impact: { fr: "Ce que ça change", en: "What changes" },
  simulation: { fr: "90 jours", en: "90 days" },
  plan: { fr: "Forfait", en: "Plan" },
};

/** A share of a total, drawn as a bar. Zero stays visible: a step nobody reached is a fact. */
function ShareBar({
  value,
  total,
  tone = "ink",
}: {
  value: number;
  total: number;
  tone?: "ink" | "muted";
}) {
  const percent = total === 0 ? 0 : Math.round((value / total) * 100);
  return (
    <span className="funnel-bar" aria-hidden>
      <span
        className={`funnel-bar-fill${tone === "muted" ? " funnel-bar-fill-muted" : ""}`}
        style={{ width: `${percent}%` }}
      />
    </span>
  );
}

export function Funnel() {
  const session = useSession();
  const { locale } = useI18n();
  const fr = locale === "fr";
  const [data, setData] = useState<Funnel | null>(null);
  const [error, setError] = useState<ApiError | Error | null>(null);

  const load = useCallback(async () => {
    if (!session.workspaceId) return;
    setError(null);
    try {
      const body = await apiFetch<Funnel>(
        `/api/v1/onboarding/metrics?workspaceId=${encodeURIComponent(session.workspaceId)}`
      );
      setData(body);
    } catch (caught) {
      setError(caught as ApiError);
    }
  }, [session.workspaceId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!session.workspaceId) return null;
  if (error && !data) return <ErrorState error={error} onRetry={() => void load()} />;
  if (!data) return <Loading label={fr ? "Lecture du tunnel…" : "Reading the funnel…"} />;

  const { paywall, plans, screens } = data;
  const top = Math.max(1, ...screens.map((row) => row.viewed));

  // The wall is the only place money is asked for, so it gets its own reading rather
  // than a line in the onboarding table.
  const wallHasData = paywall.shown > 0;

  return (
    <div className="app-page">
      <PageHeader
        eyebrow={fr ? "MESURE / LE TUNNEL" : "MEASUREMENT / THE FUNNEL"}
        title={fr ? "OÙ LES GENS S'ARRÊTENT" : "WHERE PEOPLE STOP"}
        description={
          fr
            ? `Les ${data.windowDays} derniers jours, comptés par visite et non par ligne : une personne qui recharge deux fois reste une personne. Chaque taux affiche son dénominateur.`
            : `The last ${data.windowDays} days, counted per visit rather than per row: a person who reloads twice is still one person. Every rate shows its denominator.`
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1 text-[0.7rem] uppercase tracking-wide text-muted">
        <span>
          {fr ? "Fenêtre" : "Window"} {data.windowDays} {fr ? "jours" : "days"}
        </span>
        <span aria-hidden>·</span>
        <span>
          {fr ? "visites d'onboarding" : "onboarding visits"} {data.sessions}
        </span>
        <span aria-hidden>·</span>
        <span>
          {fr ? "murs affichés" : "walls shown"} {paywall.shown}
        </span>
        <button
          type="button"
          className="ml-auto text-[0.7rem] underline underline-offset-2"
          data-haptic="light"
          onClick={() => void load()}
        >
          {fr ? "Rafraîchir" : "Refresh"}
        </button>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Metric
          label={fr ? "Visites d'onboarding" : "Onboarding visits"}
          value={data.sessions}
          hint={fr ? "sessions distinctes" : "distinct sessions"}
        />
        <Metric
          label={fr ? "Murs affichés" : "Walls shown"}
          value={paywall.shown}
          hint={fr ? "le dénominateur du mur" : "the wall's denominator"}
        />
        <Metric
          label={fr ? "Essais démarrés" : "Trials started"}
          value={paywall.trialStarted}
          hint={fr ? "confirmés par le serveur" : "confirmed by the server"}
        />
        <Metric
          label={fr ? "Taux de conversion du mur" : "Wall conversion"}
          value={
            paywall.conversionRate === null ? (
              <span className="text-base font-normal text-muted">
                {fr ? "aucun mur montré" : "no wall shown"}
              </span>
            ) : (
              `${paywall.conversionRate} %`
            )
          }
          hint={
            paywall.conversionRate === null
              ? fr
                ? "pas 0 % : personne n'a été sollicité"
                : "not 0%: nobody was asked"
              : `${paywall.converted} / ${paywall.shown}`
          }
        />
      </div>

      {/* ------------------------------------------------------------- the wall */}
      <Card
        className="mt-4"
        title={fr ? "Le mur" : "The wall"}
        description={
          fr
            ? "Ce qui se passe quand une limite est atteinte. Le dénominateur est le nombre de murs affichés, jamais le nombre de clics."
            : "What happens when a limit is reached. The denominator is how many walls were shown, never how many clicks."
        }
      >
        <div className="px-5 py-4">
          {!wallHasData ? (
            <Empty
              title={null}
              body={
                fr
                  ? "Aucun mur n'a été affiché sur cette fenêtre. Ce n'est pas un taux de conversion de 0 % : personne n'a atteint de limite."
                  : "No wall was shown in this window. This is not a 0% conversion rate: nobody hit a limit."
              }
              action={
                <Link className="app-btn app-btn-sm" to="/app/start">
                  {fr ? "Aller au scan" : "Go to the scan"} <ArrowRight size={13} aria-hidden />
                </Link>
              }
            />
          ) : (
            <ul className="funnel-rows">
              {[
                {
                  key: "shown",
                  label: fr ? "Murs affichés" : "Walls shown",
                  value: paywall.shown,
                  total: paywall.shown,
                  tone: "muted" as const,
                },
                {
                  key: "upgrade",
                  label: fr ? "Ont choisi de payer" : "Chose to pay",
                  value: paywall.upgradeClicked,
                  total: paywall.shown,
                  tone: "ink" as const,
                },
                {
                  key: "trial",
                  label: fr ? "Ont démarré l'essai" : "Started the trial",
                  value: paywall.trialStarted,
                  total: paywall.shown,
                  tone: "ink" as const,
                },
                {
                  key: "converted",
                  label: fr ? "Ont pris une sortie" : "Took a way out",
                  value: paywall.converted,
                  total: paywall.shown,
                  tone: "ink" as const,
                },
              ].map((row) => (
                <li key={row.key} className="funnel-row">
                  <span className="funnel-row-label">{row.label}</span>
                  <ShareBar value={row.value} total={row.total} tone={row.tone} />
                  <span className="funnel-row-value">
                    {row.value}
                    <span className="funnel-row-total"> / {row.total}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-3 border-t border-line pt-3 text-[0.72rem] leading-relaxed text-muted">
            {fr
              ? "Une visite qui a pris les deux sorties compte une fois : un taux au-dessus de 100 % serait un non-sens. Un essai refusé par le serveur n'est jamais compté comme démarré."
              : "A visit that took both ways out counts once: a rate above 100% would be nonsense. A trial the server refused is never counted as started."}
          </p>
        </div>
      </Card>

      {/* -------------------------------------------------------- the onboarding */}
      <Card
        className="mt-4"
        title={fr ? "Les écrans d'onboarding" : "The onboarding screens"}
        description={
          fr
            ? "Par écran : combien l'ont vu, combien l'ont complété, combien ont décroché. Le décrochage est littéral, pas une estimation."
            : "Per screen: how many saw it, how many completed it, how many dropped off. Drop-off is literal, not an estimate."
        }
      >
        <div className="px-5 py-4">
          {data.sessions === 0 ? (
            <Empty
              title={null}
              body={
                fr
                  ? "Aucune visite d'onboarding sur cette fenêtre. Les chiffres apparaîtront dès la première visite instrumentée."
                  : "No onboarding visit in this window. Figures appear from the first instrumented visit."
              }
            />
          ) : (
            <ul className="funnel-rows">
              {screens.map((row) => (
                <li key={row.step} className="funnel-row">
                  <span className="funnel-row-label">
                    {STEP_LABELS[row.step]?.[fr ? "fr" : "en"] ?? row.step}
                  </span>
                  <ShareBar value={row.viewed} total={top} />
                  <span className="funnel-row-value">
                    {row.viewed}
                    <span className="funnel-row-total">
                      {" "}
                      {fr ? "vus" : "seen"} · {row.completed} {fr ? "finis" : "done"} ·{" "}
                      {row.dropOff} {fr ? "perdus" : "lost"}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </Card>

      {/* -------------------------------------------------------------- the plan */}
      <Card
        className="mt-4"
        title={fr ? "Le forfait" : "The plan"}
        description={
          fr
            ? "La suggestion calculée, ce qui a été choisi, et ce qui a été payé. L'acceptation ne compte que si la clé choisie est celle recommandée."
            : "The computed suggestion, what was chosen, and what was paid. Acceptance counts only when the chosen key is the recommended one."
        }
      >
        <div className="px-5 py-4">
          <ul className="funnel-rows">
            {[
              {
                key: "recommended",
                label: fr ? "Suggestion affichée" : "Suggestion shown",
                value: plans.recommended,
                total: Math.max(1, plans.recommended),
              },
              {
                key: "selected",
                label: fr ? "Forfait choisi" : "Plan chosen",
                value: plans.selected,
                total: Math.max(1, plans.recommended),
              },
              {
                key: "accepted",
                label: fr ? "Suggestion acceptée" : "Suggestion accepted",
                value: plans.acceptedRecommended,
                total: Math.max(1, plans.recommended),
              },
              {
                key: "checkout",
                label: fr ? "Caisse ouverte" : "Checkout opened",
                value: plans.checkoutStarted,
                total: Math.max(1, plans.recommended),
              },
              {
                key: "paid",
                label: fr ? "Paiement vérifié" : "Payment verified",
                value: plans.paid,
                total: Math.max(1, plans.recommended),
              },
            ].map((row) => (
              <li key={row.key} className="funnel-row">
                <span className="funnel-row-label">{row.label}</span>
                <ShareBar value={row.value} total={row.total} />
                <span className="funnel-row-value">
                  {row.value}
                  <span className="funnel-row-total"> / {row.total}</span>
                </span>
              </li>
            ))}
          </ul>
          <p className="mt-3 border-t border-line pt-3 text-[0.72rem] leading-relaxed text-muted">
            {plans.acceptanceRate === null
              ? fr
                ? "Aucune suggestion n'a été affichée : le taux d'acceptation n'existe pas encore."
                : "No suggestion was shown: the acceptance rate does not exist yet."
              : fr
                ? `Taux d'acceptation de la suggestion : ${plans.acceptanceRate} % (${plans.acceptedRecommended} / ${plans.recommended}).`
                : `Suggestion acceptance: ${plans.acceptanceRate}% (${plans.acceptedRecommended} / ${plans.recommended}).`}
          </p>
        </div>
      </Card>

      <p className="mt-4 text-[0.7rem] leading-relaxed text-muted">
        {fr
          ? "Ces chiffres sont déclarés par le client et agrégés par le serveur. La vérité d'un abonnement reste la table des abonnements, jamais un événement de paiement."
          : "These figures are client-declared and server-aggregated. The truth of a subscription remains the subscription table, never a payment event."}
      </p>
    </div>
  );
}
