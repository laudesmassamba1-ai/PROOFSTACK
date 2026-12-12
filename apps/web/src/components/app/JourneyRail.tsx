import { ArrowRight, Check, Compass, X } from "lucide-react";
import type React from "react";
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router";
import { useI18n } from "../../i18n/index.js";
import { apiFetch } from "../../lib/api.js";
import {
  deriveJourney,
  type Journey,
  type JourneyFacts,
  nextStepReason,
} from "../../lib/journey.js";
import { useSession } from "../../lib/session.js";
import { Mark } from "../brand/Logo.js";

/**
 * The guided rail — the service that walks a new account through the product.
 *
 * ## What it replaces
 *
 * A person who had just created an account landed on a screen holding four KPI cards at
 * zero, six module cards marked "not tested", four competing entry points and a dock of
 * sixteen tiles. All honest, none usable: nineteen things, no answer to "what do I do
 * now?". This rail answers that one question and stays quiet about everything else.
 *
 * ## The four decisions, and their sources
 *
 * **Endowed progress.** The bar opens at 1 of 4, not 0 of 4, because creating the account
 * is a real step. Nunes and Drèze (2006) measured 34 % completion on a 10-stamp card with
 * two stamps pre-filled against 19 % on an 8-stamp card — the same eight washes left. The
 * person who has started behaves differently from the person who has not.
 *
 * **Progressive disclosure.** Nielsen: show the few things that matter now, defer the
 * rest. Only the current step is expanded. The three others are one line each, so the rail
 * reads as a plan rather than a form.
 *
 * **B=MAP.** Fogg: behaviour needs motivation, ability and a prompt at the same moment.
 * Motivation is the person's own. Ability is raised by linking straight at the screen that
 * does the work — no configuration in between. The prompt is this rail, and it fires only
 * while something is genuinely incomplete.
 *
 * **Earned completion.** Zeigarnik's open loop pulls people toward unfinished tasks, which
 * is precisely why it must not be faked. Every tick here comes from a count the server
 * reported. No streak, no timer, no invented scarcity, and the rail removes itself the
 * moment the journey is done — a guide that keeps talking after you arrive is a nag.
 *
 * ## Why it can be dismissed, and why that is not a leak
 *
 * A guide that cannot be closed is a modal, and modals are what people learn to hate. The
 * dismissal is remembered per workspace in local storage, so it stays dismissed; the
 * journey is still visible on the overview, and the rail returns only if the person clears
 * it. Respecting the exit is part of the product being premium: the assistance is offered,
 * never imposed.
 */

const DISMISS_KEY = "proofcore.journey.dismissed.v1";
/**
 * Whether the welcome line has already been shown.
 *
 * A greeting that repeats every visit stops being a greeting and becomes noise. It is
 * shown once per workspace, on the first screen after the account exists, and never
 * again — the rail keeps its job (where am I, what next) without repeating the ceremony.
 */
const WELCOMED_KEY = "proofcore.journey.welcomed.v1";

/** The facts, read from the endpoints that already exist. Nothing new is invented. */
async function readFacts(workspaceId: string): Promise<JourneyFacts> {
  const [overview, scans] = await Promise.all([
    apiFetch<{
      projects: unknown[];
      recentRuns: unknown[];
      subscription: { entitled: boolean };
    }>(`/api/v1/overview?workspaceId=${encodeURIComponent(workspaceId)}`),
    // The scan history is paginated; the total is what matters here, not the rows.
    apiFetch<{ total: number }>(
      `/api/v1/audits?workspaceId=${encodeURIComponent(workspaceId)}&limit=1`
    ).catch(() => ({ total: 0 })),
  ]);
  return {
    projectCount: overview.projects.length,
    runCount: overview.recentRuns.length,
    scanCount: scans.total,
    entitled: overview.subscription.entitled,
  };
}

export function JourneyRail(): React.ReactElement | null {
  const { locale } = useI18n();
  const fr = locale === "fr";
  const session = useSession();
  const [journey, setJourney] = useState<Journey | null>(null);
  const [dismissed, setDismissed] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(DISMISS_KEY) === "1";
    } catch {
      // A blocked storage must not hide the guide forever: the default is to show it.
      return false;
    }
  });
  /** True only for the first render of the first visit: the welcome, once. */
  const [welcoming, setWelcoming] = useState(false);

  const load = useCallback(async () => {
    if (!session.workspaceId) return;
    try {
      setJourney(deriveJourney(await readFacts(session.workspaceId)));
    } catch {
      // The rail is assistance, not a dependency: a failed read renders nothing rather
      // than an error banner over the workspace the person came here to use.
      setJourney(null);
    }
  }, [session.workspaceId]);

  useEffect(() => {
    void load();
  }, [load]);

  // The welcome is decided after the facts are known, so it never greets someone who has
  // already done the work — a returning user with three scans is not a new arrival.
  useEffect(() => {
    if (journey?.done !== 1) return;
    try {
      if (window.localStorage.getItem(WELCOMED_KEY) === "1") return;
      window.localStorage.setItem(WELCOMED_KEY, "1");
    } catch {
      // Blocked storage: the greeting shows once per visit rather than never.
    }
    setWelcoming(true);
  }, [journey]);

  const dismiss = () => {
    setDismissed(true);
    try {
      window.localStorage.setItem(DISMISS_KEY, "1");
    } catch {
      // The choice still applies for this visit.
    }
  };

  // Nothing to say: no workspace, a failed read, a finished journey, or a dismissal.
  if (!session.workspaceId || !journey || journey.complete || dismissed) return null;

  const next = journey.next;
  if (!next) return null;
  const reason = nextStepReason(next, fr);

  return (
    <aside className="journey-rail" aria-label={fr ? "Parcours de démarrage" : "Getting started"}>
      <div className="journey-head">
        <Compass size={15} aria-hidden className="journey-icon" />
        <p className="journey-kicker">
          {fr ? "Votre parcours" : "Your journey"}
          <span className="journey-count">
            {journey.done}/{journey.total}
          </span>
        </p>
        <button
          type="button"
          className="journey-dismiss"
          onClick={dismiss}
          aria-label={fr ? "Masquer le parcours" : "Hide the journey"}
          data-haptic="light"
        >
          <X size={14} aria-hidden />
        </button>
      </div>

      {/* L'accueil : une fois, pour la personne qui vient de créer son compte. Il
          nomme la personne et le lieu, puis laisse la place au parcours.
          Le mark s'y dessine : c'est le seul endroit du produit où quelqu'un voit
          l'identité pour la première fois, et où l'entrée explique l'objet — quatre
          bras tracés un à un autour d'un même centre. Ailleurs, la marque est
          immobile : une marque qui bouge en permanence est une marque qu'on cesse
          de voir. */}
      {welcoming ? (
        <div className="journey-welcome">
          <Mark size={30} animate title="PROOFCORE" />
          <p>
            {fr ? (
              <>
                Bienvenue{session.user?.name ? `, ${session.user.name.split(" ")[0]}` : ""}. Votre
                espace est prêt — voici les trois étapes qui vous donneront un premier résultat.
              </>
            ) : (
              <>
                Welcome{session.user?.name ? `, ${session.user.name.split(" ")[0]}` : ""}. Your
                workspace is ready — here are the three steps that will give you a first result.
              </>
            )}
          </p>
        </div>
      ) : null}

      {/* The endowed bar: 25 % before anything is done, because the account is a step. */}
      <div
        className="journey-bar"
        role="progressbar"
        aria-valuenow={journey.percent}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={fr ? "Progression du parcours" : "Journey progress"}
      >
        <span className="journey-bar-fill" style={{ width: `${journey.percent}%` }} />
      </div>

      <ol className="journey-steps">
        {journey.steps.map((step) => {
          const isNext = step.id === next.id;
          return (
            <li
              key={step.id}
              className={`journey-step${step.done ? " is-done" : ""}${isNext ? " is-next" : ""}`}
            >
              <span className="journey-marker" aria-hidden>
                {step.done ? <Check size={12} /> : String(step.index).padStart(2, "0")}
              </span>
              <div className="journey-step-body">
                <p className="journey-step-title">
                  {stepTitle(step.id, fr)}
                  {step.done ? (
                    <span className="sr-only">{fr ? " — terminé" : " — done"}</span>
                  ) : null}
                </p>
                {/* Only the current step is expanded. The rest are one line: a plan, not a form. */}
                {isNext && reason ? <p className="journey-step-reason">{reason}</p> : null}
                {!step.done && !isNext ? (
                  <p className="journey-step-proof">{step.proof[fr ? "fr" : "en"]}</p>
                ) : null}
              </div>
              {isNext ? (
                <Link to={step.to} className="journey-cta" data-haptic="selection">
                  {fr ? "Faire" : "Do it"}
                  <ArrowRight size={13} aria-hidden />
                </Link>
              ) : null}
            </li>
          );
        })}
      </ol>
    </aside>
  );
}

/** The step names, kept here so the rail's copy lives next to its layout. */
function stepTitle(id: string, fr: boolean): string {
  switch (id) {
    case "account":
      return fr ? "Votre espace est créé" : "Your workspace is created";
    case "scan":
      return fr ? "Analyser une adresse" : "Analyse one address";
    case "project":
      return fr ? "Suivre ce site comme projet" : "Track that site as a project";
    case "run":
      return fr ? "Lancer les six contrôles" : "Run all six checks";
    default:
      return id;
  }
}
