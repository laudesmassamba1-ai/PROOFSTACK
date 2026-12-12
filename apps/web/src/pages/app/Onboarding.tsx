import type { OnboardingEventInput } from "@proofcore/contracts";
import {
  type AnalysisTargetType,
  EXPERIENCE_LEVEL_LABELS,
  EXPERIENCE_LEVELS,
  type ExperienceLevel,
  ONBOARDING_GOAL_LABELS,
  ONBOARDING_GOALS,
  type OnboardingGoal,
  PROJECT_TYPE_LABELS,
  PROJECT_TYPES,
  type ProjectType,
  planAnalysis,
} from "@proofcore/core";
import { ArrowRight, Check, Compass, Loader2, Lock, ShieldCheck } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router";
import { OnboardingArt } from "../../components/app/OnboardingArt.js";
import { Card, ErrorState, Loading, Metric } from "../../components/app/ui.js";
import { useI18n } from "../../i18n/index.js";
import { PageHeader } from "../../layouts/AppLayout.js";
import { type ApiError, apiFetch, postJson } from "../../lib/api.js";
import { formatMinor } from "../../lib/format.js";
import { haptic } from "../../lib/haptics.js";
import { useSession } from "../../lib/session.js";
import {
  coverageTotals,
  moduleCoverage,
  type PlanShape,
  priceFor,
  projectCountFromUsage,
  recommendPlanKey,
} from "./onboardingMetrics.js";

/**
 * Getting started, as a dossier that fills itself.
 *
 * Four answers decide what can be measured; the fifth screen shows the exact plan the
 * engine would run (modules, capabilities, what cannot apply here) computed by the shared
 * planner, not by the UI; the sixth shows the catalogue and starts a real checkout. The
 * right rail repeats the same registry numbers while the answers are given, so the person
 * sees their choices change something concrete rather than fill a form.
 *
 * Nothing here invents a figure: every count comes from the capability registry, every
 * price from the billing catalogue, and a plan is only active once the server says the
 * payment was verified.
 */

interface Recommendation {
  profile: {
    id: string;
    targetType: string;
    fr: { name: string; description: string };
    en: { name: string; description: string };
    modules: string[];
    capabilities: string[];
  } | null;
  modules: string[];
  reason: { fr: string; en: string };
}

interface Payload {
  onboarding: {
    experience: "simple" | "studio";
    projectType: ProjectType | null;
    goal: OnboardingGoal | null;
    level: ExperienceLevel | null;
    target: string | null;
    completed: boolean;
  };
  steps: string[];
  progress: { filled: number; total: number; next: string | null; complete: boolean };
  recommendation: Recommendation | null;
}

interface PlanOption extends PlanShape {
  name: string;
  description: string;
  prepaidOnly: boolean;
  /** False for Enterprise: quoted by the operator, not offered in the picker. */
  publiclyAvailable?: boolean;
}

interface PlansPayload {
  items: PlanOption[];
  currencies: string[];
  paymentAvailable: boolean;
  provider: string;
  displayCurrency: string;
  billingModelNote: string;
}

interface BillingPayload {
  subscription: { planKey: string; entitled: boolean; state: string };
  usage: { key: string; label: string; used: number; limit: number }[];
}

const ANSWERS = ["projectType", "goal", "level", "target"] as const;
type AnswerStep = (typeof ANSWERS)[number];
type View = AnswerStep | "diagnostic" | "plan";
const VIEWS: readonly View[] = [...ANSWERS, "diagnostic", "plan"];

const PLAN_COPY_FR: Record<string, string> = {
  starter: "Les six modules sur un projet, le CLI et un mois d'historique.",
  developer: "Toute la profondeur des modules, l'API, GitHub et 90 jours d'historique.",
  team: "Espaces partagés, rapports clients et dix sièges.",
  agency: "Dix espaces clients, projets illimités et cinquante sièges.",
  enterprise: "Espaces et sièges illimités, 25 000 exécutions et un contact dédié.",
};

function sceneFor(view: View): "dossier" | "cible" | "balayage" | "preuve" {
  if (view === "projectType") return "dossier";
  if (view === "goal") return "cible";
  if (view === "level") return "balayage";
  return "preuve";
}

function hostOf(target: string): string {
  try {
    return new URL(target.includes("://") ? target : `https://${target}`).host;
  } catch {
    return target;
  }
}

/** Capabilities per module, as bars. Zero stays visible: a module that cannot run is a fact. */
function CoverageBars({
  rows,
  size = "sm",
  emptyLabel,
}: {
  rows: readonly { module: string; capabilities: number }[];
  size?: "sm" | "lg";
  emptyLabel: string;
}) {
  if (rows.length === 0) return <p className="text-xs text-muted">{emptyLabel}</p>;
  const max = Math.max(1, ...rows.map((row) => row.capabilities));
  return (
    <ul className={size === "lg" ? "space-y-2.5" : "space-y-2"}>
      {rows.map((row) => (
        <li key={row.module} className="grid grid-cols-[4.75rem_1fr_1.75rem] items-center gap-2">
          <span className="truncate text-[0.68rem] uppercase tracking-wide text-muted">
            {row.module}
          </span>
          <span className={size === "lg" ? "h-2.5 bg-line" : "h-1.5 bg-line"}>
            <span
              className="block h-full bg-ink"
              style={{ width: `${(row.capabilities / max) * 100}%` }}
            />
          </span>
          <span className="text-right text-[0.68rem] tabular-nums text-ink">
            {row.capabilities}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** The right rail: the same registry numbers, before anything runs. */
function DossierRail({
  scene,
  profile,
  coverage,
  fr,
}: {
  scene: "dossier" | "cible" | "balayage" | "preuve";
  profile: Recommendation["profile"];
  coverage: { module: string; capabilities: number }[];
  fr: boolean;
}) {
  const totals = coverageTotals(coverage);
  return (
    <Card className="p-5">
      <div className="flex items-center justify-between gap-3">
        <p className="text-[0.72rem] font-medium uppercase tracking-wide text-muted">
          {fr ? "Le dossier" : "The dossier"}
        </p>
        <span className="text-[0.68rem] uppercase tracking-wide text-muted">
          {fr ? "registre de capacités" : "capability registry"}
        </span>
      </div>
      <div className="mt-4 border border-line bg-canvas px-3 py-3">
        <OnboardingArt scene={scene} />
      </div>

      <dl className="mt-4 divide-y divide-line border-y border-line">
        <div className="flex items-baseline justify-between gap-3 py-2">
          <dt className="text-xs text-muted">{fr ? "Profil retenu" : "Selected profile"}</dt>
          <dd className="text-right text-xs font-medium">
            {profile ? profile[fr ? "fr" : "en"].name : "—"}
          </dd>
        </div>
        <div className="flex items-baseline justify-between gap-3 py-2">
          <dt className="text-xs text-muted">{fr ? "Modules mesurables" : "Measurable modules"}</dt>
          <dd className="text-xs font-medium tabular-nums">{profile ? totals.modules : "—"}</dd>
        </div>
        <div className="flex items-baseline justify-between gap-3 py-2">
          <dt className="text-xs text-muted">{fr ? "Contrôles planifiés" : "Planned checks"}</dt>
          <dd className="text-xs font-medium tabular-nums">
            {profile ? totals.capabilities : "—"}
          </dd>
        </div>
      </dl>

      <p className="mt-4 text-[0.68rem] font-medium uppercase tracking-wide text-muted">
        {fr ? "Ce qui peut tourner" : "What can run"}
      </p>
      <div className="mt-2">
        <CoverageBars
          rows={coverage}
          emptyLabel={
            fr
              ? "Choisissez un type de projet et un objectif : les modules apparaîtront ici."
              : "Pick a project type and a goal: the modules will appear here."
          }
        />
      </div>

      <p className="mt-4 border-t border-line pt-3 text-[0.72rem] leading-relaxed text-muted">
        {fr
          ? "Ces nombres sont lus dans le registre partagé, pas estimés par cette page. Un module qui ne s'applique pas à la cible compte zéro."
          : "These numbers are read from the shared registry, not estimated by this page. A module that cannot apply to the target counts zero."}
      </p>
    </Card>
  );
}

export function OnboardingPage() {
  const session = useSession();
  const { locale } = useI18n();
  const fr = locale === "fr";
  const [data, setData] = useState<Payload | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [view, setView] = useState<View>("projectType");
  const [busy, setBusy] = useState(false);
  const [experience, setExperience] = useState<"simple" | "studio">("simple");
  const [projectType, setProjectType] = useState<ProjectType | null>(null);
  const [goal, setGoal] = useState<OnboardingGoal | null>(null);
  const [level, setLevel] = useState<ExperienceLevel | null>(null);
  const [target, setTarget] = useState("");

  const [plans, setPlans] = useState<PlansPayload | null>(null);
  const [billing, setBilling] = useState<BillingPayload | null>(null);
  const [plansError, setPlansError] = useState<ApiError | null>(null);
  const [period, setPeriod] = useState<"monthly" | "yearly">("monthly");
  const [busyPlan, setBusyPlan] = useState<string | null>(null);
  const [checkout, setCheckout] = useState<{ intentId: string; planKey: string } | null>(null);
  const [notice, setNotice] = useState<{ tone: "ok" | "bad"; text: string } | null>(null);
  const [active, setActive] = useState(false);
  const [activePlan, setActivePlan] = useState<string | null>(null);

  // One id per visit, generated here and never stored in a cookie. `once` keeps a
  // re-render from counting the same screen twice, so "viewed" means sessions, not rows.
  const sessionIdRef = useRef<string | null>(null);
  if (sessionIdRef.current === null) {
    sessionIdRef.current =
      globalThis.crypto?.randomUUID?.() ??
      `s-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  }
  const onceRef = useRef(new Set<string>());

  /**
   * Send one event, and never let telemetry cost an answer.
   *
   * The call is fire-and-forget: a failed event is dropped rather than surfaced, because
   * the person came here to save a target, not to fix our instrumentation.
   */
  const track = useCallback(
    (event: Omit<OnboardingEventInput, "sessionId">) => {
      const sessionId = sessionIdRef.current;
      if (!sessionId || !session.workspaceId) return;
      void apiFetch(
        `/api/v1/onboarding/events?workspaceId=${encodeURIComponent(session.workspaceId)}`,
        { method: "POST", body: { ...event, sessionId } }
      ).catch(() => undefined);
    },
    [session.workspaceId]
  );

  const load = useCallback(async () => {
    if (!session.workspaceId) return;
    setError(null);
    try {
      const body = await apiFetch<Payload>(
        `/api/v1/onboarding?workspaceId=${encodeURIComponent(session.workspaceId)}`
      );
      setData(body);
      setExperience(body.onboarding.experience);
      setProjectType(body.onboarding.projectType);
      setGoal(body.onboarding.goal);
      setLevel(body.onboarding.level);
      setTarget(body.onboarding.target ?? "");
      // A returning visitor resumes where the work stopped, and a complete file opens on
      // what will actually run rather than replaying four answered questions.
      const pending = body.progress.next;
      if (body.onboarding.completed) {
        setView("diagnostic");
      } else if (pending && (ANSWERS as readonly string[]).includes(pending)) {
        setView(pending as AnswerStep);
      } else {
        setView("target");
      }
    } catch (caught) {
      setError(caught as ApiError);
    }
  }, [session.workspaceId]);

  useEffect(() => {
    void load();
  }, [load]);

  const save = useCallback(
    async (patch: Record<string, unknown>) => {
      if (!session.workspaceId) return null;
      setBusy(true);
      setError(null);
      try {
        const body = await apiFetch<Payload>(
          `/api/v1/onboarding?workspaceId=${encodeURIComponent(session.workspaceId)}`,
          { method: "PUT", body: patch }
        );
        setData(body);
        if (typeof patch.experience === "string") {
          try {
            window.localStorage.setItem("proofcore.ui-mode.v1", patch.experience);
          } catch {
            // A blocked storage must not stop the save: the workspace holds the choice.
          }
        }
        return body;
      } catch (caught) {
        setError(caught as ApiError);
        return null;
      } finally {
        setBusy(false);
      }
    },
    [session.workspaceId]
  );

  const recommendation = data?.recommendation ?? null;
  const profile = recommendation?.profile ?? null;
  const coverage = useMemo(() => (profile ? moduleCoverage(profile) : []), [profile]);
  const analysisPlan = useMemo(
    () =>
      profile
        ? planAnalysis({
            targetType: profile.targetType as AnalysisTargetType,
            requestedModules: profile.modules,
          })
        : null,
    [profile]
  );

  // Computed before the hooks below use them, and before the early returns: the funnel's
  // plan figures must come from the same rule the screen shows.
  const projectCount = projectCountFromUsage(billing?.usage);
  const recommendedKey = plans ? recommendPlanKey(plans.items, projectCount) : null;

  /** The catalogue and the live counters; also the retry path of the error state. */
  const loadCatalogue = useCallback(async () => {
    if (!session.workspaceId) return;
    try {
      const [catalogue, counters] = await Promise.all([
        apiFetch<PlansPayload>("/api/v1/plans"),
        apiFetch<BillingPayload>(
          `/api/v1/billing?workspaceId=${encodeURIComponent(session.workspaceId)}`
        ).catch(() => null),
      ]);
      setPlans(catalogue);
      setBilling(counters);
      setPlansError(null);
    } catch (caught) {
      setPlansError(caught as ApiError);
    }
  }, [session.workspaceId]);

  // Fetched when the plan screen opens, never on first paint: the questions must not
  // wait on billing.
  useEffect(() => {
    if (view !== "plan" || !session.workspaceId || plans) return;
    void loadCatalogue();
  }, [view, session.workspaceId, plans, loadCatalogue]);

  // Each screen counts once per visit. A reload is a new visit, which is the truth: the
  // funnel measures reached screens, not the browser history.
  useEffect(() => {
    if (!data) return;
    const key = `view:${view}`;
    if (onceRef.current.has(key)) return;
    onceRef.current.add(key);
    track({ name: "screen_viewed", step: view });
  }, [data, view, track]);

  useEffect(() => {
    if (view !== "plan" || !plans || !recommendedKey) return;
    if (onceRef.current.has("plan_recommended")) return;
    onceRef.current.add("plan_recommended");
    track({
      name: "plan_recommended",
      step: "plan",
      recommendedKey,
      ...(projectCount === null ? {} : { projectCount }),
    });
  }, [view, plans, recommendedKey, projectCount, track]);

  const index = VIEWS.indexOf(view);
  const hasPage = projectType !== "api" && projectType !== "local";

  const canContinue = useMemo(() => {
    if (view === "projectType") return Boolean(projectType);
    if (view === "goal") return Boolean(goal);
    if (view === "level") return Boolean(level);
    if (view === "target") return target.trim().length > 0;
    return true;
  }, [goal, level, projectType, view, target]);

  const next = async () => {
    if (!canContinue) return;
    if (view === "diagnostic" || view === "plan") {
      track({ name: "screen_completed", step: view });
      setView("plan");
      return;
    }
    const patch =
      view === "projectType"
        ? { projectType }
        : view === "goal"
          ? { goal }
          : view === "level"
            ? { level }
            : { target: target.trim() };
    const body = await save(patch);
    if (!body) return;
    // Completed only after the answer is stored: a failed save is not a completed screen.
    track({ name: "screen_completed", step: view });
    if (body.onboarding.completed) haptic("success");
    const at = ANSWERS.indexOf(view as AnswerStep);
    if (at < ANSWERS.length - 1) {
      setView(ANSWERS[at + 1] as AnswerStep);
    } else {
      setView("diagnostic");
    }
  };

  const startCheckout = async (plan: PlanOption) => {
    if (!session.workspaceId || !plans) return;
    const price = priceFor(plan, period, plans.currencies);
    if (!price) {
      setNotice({
        tone: "bad",
        text: fr
          ? "Aucun tarif n'est configuré dans une devise que le fournisseur peut débiter."
          : "No price is configured in a currency the provider can charge.",
      });
      return;
    }
    setBusyPlan(plan.key);
    setNotice(null);
    setActive(false);
    try {
      const started = await postJson<{ intent: { id: string }; redirectUrl?: string }>(
        "/api/v1/checkout/start",
        {
          workspaceId: session.workspaceId,
          planKey: plan.key,
          period,
          currency: price.amount.currency,
          returnUrl: `${window.location.origin}/app/onboarding`,
        }
      );
      track({
        name: "plan_selected",
        step: "plan",
        planKey: plan.key,
        ...(recommendedKey ? { recommendedKey } : {}),
        period,
        currency: price.amount.currency,
        ...(projectCount === null ? {} : { projectCount }),
      });
      track({ name: "checkout_started", step: "plan", planKey: plan.key, period });
      if (started.redirectUrl) {
        window.location.assign(started.redirectUrl);
        return;
      }
      setCheckout({ intentId: started.intent.id, planKey: plan.key });
      setNotice({
        tone: "ok",
        text: fr
          ? "Paiement ouvert. Le forfait ne change qu'après vérification du paiement par le serveur."
          : "Checkout opened. The plan changes only after the server verifies the payment.",
      });
    } catch (caught) {
      setNotice({ tone: "bad", text: caught instanceof Error ? caught.message : String(caught) });
    } finally {
      setBusyPlan(null);
    }
  };

  const checkPayment = async () => {
    if (!checkout || !session.workspaceId) return;
    const paidPlan = checkout.planKey;
    setBusyPlan("status");
    try {
      const status = await apiFetch<{ state: string; entitled: boolean; message: string }>(
        `/api/v1/checkout/${checkout.intentId}?workspaceId=${encodeURIComponent(session.workspaceId)}`
      );
      if (status.entitled) {
        // The plan is only "paid" because the server said so; the event follows the verdict.
        track({ name: "payment_verified", step: "plan", planKey: paidPlan });
        track({ name: "screen_completed", step: "plan" });
        setActivePlan(paidPlan);
        setCheckout(null);
        setActive(true);
        setNotice({ tone: "ok", text: status.message });
        haptic("success");
      } else {
        setNotice({ tone: "bad", text: status.message });
      }
    } catch (caught) {
      setNotice({ tone: "bad", text: caught instanceof Error ? caught.message : String(caught) });
    } finally {
      setBusyPlan(null);
    }
  };

  /** Sandbox only: it exercises the lifecycle without credentials, never a fake credit. */
  const settleSandbox = async () => {
    if (!checkout || !session.workspaceId) return;
    setBusyPlan("settle");
    try {
      await postJson(
        `/api/v1/checkout/${checkout.intentId}/sandbox/settle?workspaceId=${encodeURIComponent(session.workspaceId)}`,
        { outcome: "success" }
      );
      await checkPayment();
    } catch (caught) {
      setNotice({ tone: "bad", text: caught instanceof Error ? caught.message : String(caught) });
    } finally {
      setBusyPlan(null);
    }
  };

  if (!session.workspaceId) return null;

  if (error && !data) {
    return <ErrorState error={error} onRetry={() => void load()} />;
  }
  if (!data) return <Loading label={fr ? "Lecture de l'espace…" : "Reading the workspace…"} />;

  const unavailable = analysisPlan?.unavailable ?? [];
  const priceLabel = (plan: PlanOption) => {
    const price = priceFor(plan, period, plans?.currencies ?? []);
    if (!price) return "—";
    return formatMinor(price.amount.minor, price.amount.currency, fr ? "fr-FR" : "en-US");
  };
  const limitLabel = (value: number | boolean | undefined) => {
    if (typeof value !== "number") return "—";
    return value < 0 ? "∞" : String(value);
  };

  return (
    <div className="app-page">
      <PageHeader
        eyebrow={fr ? "DÉMARRAGE / LE DOSSIER" : "GETTING STARTED / THE DOSSIER"}
        title={fr ? "CE QUE PROOFCORE DOIT PROUVER ?" : "WHAT SHOULD PROOFCORE PROVE?"}
        description={
          fr
            ? "Quatre réponses, puis ce qui va réellement tourner sur votre cible, puis le forfait. Chaque nombre affiché sort du registre de capacités ou du catalogue de facturation."
            : "Four answers, then what will actually run on your target, then the plan. Every number shown comes from the capability registry or the billing catalogue."
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1 text-[0.7rem] uppercase tracking-wide text-muted">
        <span>
          {fr ? "Écran" : "Screen"} {index + 1} / {VIEWS.length}
        </span>
        <span aria-hidden>·</span>
        <span>
          {fr ? "réponses enregistrées" : "answers saved"} {data.progress.filled}/
          {data.progress.total}
        </span>
        <span className="ml-auto flex items-center gap-1.5 normal-case tracking-normal">
          <Lock size={12} aria-hidden />
          {fr ? "Enregistré à chaque étape" : "Saved at every step"}
        </span>
      </div>

      <div
        className={view === "diagnostic" ? "grid gap-4" : "grid gap-4 lg:grid-cols-[1.35fr_1fr]"}
      >
        <div className="min-w-0 space-y-4">
          <Card className="p-5">
            <div className="flex items-center gap-1.5" aria-hidden>
              {VIEWS.map((item, position) => (
                <span
                  key={item}
                  className={`h-1 flex-1 ${position <= index ? "bg-ink" : "bg-line"}`}
                />
              ))}
            </div>

            {view === "projectType" ? (
              <section className="mt-5">
                <h2 className="text-lg font-medium">
                  {fr ? "Qu'allez-vous protéger ?" : "What are you protecting?"}
                </h2>
                <p className="mt-1 text-sm text-muted">
                  {fr
                    ? "Ce choix décide de ce qui peut être mesuré : une API n'a pas de page, un projet local n'a pas d'adresse publique."
                    : "This decides what can be measured: an API has no page, a local project has no public address."}
                </p>
                <div className="mt-4 grid gap-2 sm:grid-cols-2">
                  {PROJECT_TYPES.map((value) => (
                    <button
                      key={value}
                      type="button"
                      aria-pressed={projectType === value}
                      data-haptic="selection"
                      onClick={() => setProjectType(value)}
                      className={`border p-3 text-left transition-colors ${
                        projectType === value
                          ? "border-ink bg-canvas"
                          : "border-line hover:border-ink/40"
                      }`}
                    >
                      <span className="block text-sm font-medium">
                        {PROJECT_TYPE_LABELS[value][fr ? "fr" : "en"]}
                      </span>
                      <span className="mt-0.5 block text-xs text-muted">
                        {PROJECT_TYPE_LABELS[value].hint[fr ? "fr" : "en"]}
                      </span>
                    </button>
                  ))}
                </div>
                <fieldset className="mt-5">
                  <legend className="text-sm font-medium">
                    {fr ? "Quelle interface ?" : "Which mode?"}
                  </legend>
                  <p className="mt-1 text-xs text-muted">
                    {fr
                      ? "Simple pose les questions et lance la mission. Studio ouvre la configuration, les modules et les preuves. Les données sont les mêmes."
                      : "Simple asks the questions and runs the analysis. Studio opens configuration, modules and evidence. The data is the same."}
                  </p>
                  <div className="mt-2 flex gap-2">
                    {(["simple", "studio"] as const).map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        aria-pressed={experience === mode}
                        className={`app-btn app-btn-sm ${experience === mode ? "app-btn-primary" : ""}`}
                        data-haptic="selection"
                        onClick={() => {
                          setExperience(mode);
                          void save({ experience: mode });
                        }}
                      >
                        {mode === "simple" ? "Simple" : "Studio"}
                      </button>
                    ))}
                  </div>
                </fieldset>
              </section>
            ) : null}

            {view === "goal" ? (
              <section className="mt-5">
                <h2 className="text-lg font-medium">
                  {fr
                    ? "Qu'est-ce qui doit être vrai à la fin ?"
                    : "What should be true at the end?"}
                </h2>
                <p className="mt-1 text-sm text-muted">
                  {fr
                    ? "L'objectif choisit le profil de contrôles, pas l'inverse."
                    : "The goal picks the control profile, not the other way around."}
                </p>
                <div className="mt-4 grid gap-2">
                  {ONBOARDING_GOALS.map((value) => (
                    <button
                      key={value}
                      type="button"
                      aria-pressed={goal === value}
                      data-haptic="selection"
                      onClick={() => setGoal(value)}
                      className={`border p-3 text-left transition-colors ${
                        goal === value ? "border-ink bg-canvas" : "border-line hover:border-ink/40"
                      }`}
                    >
                      <span className="block text-sm font-medium">
                        {ONBOARDING_GOAL_LABELS[value][fr ? "fr" : "en"]}
                      </span>
                      <span className="mt-0.5 block text-xs text-muted">
                        {ONBOARDING_GOAL_LABELS[value].question[fr ? "fr" : "en"]}
                      </span>
                    </button>
                  ))}
                </div>
              </section>
            ) : null}

            {view === "level" ? (
              <section className="mt-5">
                <h2 className="text-lg font-medium">
                  {fr ? "Où en êtes-vous techniquement ?" : "How technical are you?"}
                </h2>
                <p className="mt-1 text-sm text-muted">
                  {fr
                    ? "Cela décide du niveau de détail affiché, jamais de ce qui est mesuré."
                    : "This decides how much detail is shown, never what is measured."}
                </p>
                <div className="mt-4 flex flex-wrap gap-2">
                  {EXPERIENCE_LEVELS.map((value) => (
                    <button
                      key={value}
                      type="button"
                      aria-pressed={level === value}
                      data-haptic="selection"
                      onClick={() => setLevel(value)}
                      className={`app-btn app-btn-sm ${level === value ? "app-btn-primary" : ""}`}
                    >
                      {EXPERIENCE_LEVEL_LABELS[value][fr ? "fr" : "en"]}
                    </button>
                  ))}
                </div>
              </section>
            ) : null}

            {view === "target" ? (
              <section className="mt-5">
                <h2 className="text-lg font-medium">
                  {hasPage
                    ? fr
                      ? "Quelle adresse doit être analysée ?"
                      : "Which address should be analysed?"
                    : fr
                      ? "Quelle cible locale ou quelle API ?"
                      : "Which local target or API?"}
                </h2>
                <label className="mt-3 block text-sm font-medium" htmlFor="onboarding-target">
                  {hasPage ? (fr ? "Adresse du site" : "Site address") : fr ? "Cible" : "Target"}
                </label>
                <input
                  id="onboarding-target"
                  className="app-input mt-1 w-full"
                  value={target}
                  onChange={(event) => setTarget(event.target.value)}
                  placeholder={
                    hasPage ? "https://votre-site.com" : "http://localhost:8787/api/health"
                  }
                  inputMode="url"
                  autoComplete="url"
                />
                <p className="mt-2 text-xs text-muted">
                  {hasPage
                    ? fr
                      ? "Une seule page est lue par le scan guidé. L'exploration de site et les parcours navigateur se lancent depuis Studio."
                      : "The guided scan reads a single page. Site exploration and browser journeys run from Studio."
                    : fr
                      ? "Ce type de cible n'a pas de page : les contrôles disponibles sont ceux du projet, pas ceux du scan guidé."
                      : "This target type has no page: the available checks are project checks, not the guided scan."}
                </p>
              </section>
            ) : null}

            {view === "diagnostic" ? (
              <section className="mt-5">
                <p className="text-[0.7rem] font-medium uppercase tracking-wide text-muted">
                  {fr ? "Avant de lancer" : "Before running"}
                </p>
                <h2 className="mt-1 text-lg font-medium">
                  {hasPage && target.trim()
                    ? fr
                      ? `Ce qui va tourner sur ${hostOf(target.trim())}`
                      : `What will run on ${hostOf(target.trim())}`
                    : fr
                      ? "Ce qui va tourner"
                      : "What will run"}
                </h2>
                <p className="mt-1 text-sm text-muted">
                  {fr
                    ? "Le même planificateur que le moteur : ce qui s'applique à cette cible, combien de contrôles, et ce qui est refusé avec sa raison."
                    : "The same planner the engine uses: what applies to this target, how many checks, and what is refused with its reason."}
                </p>

                {profile && analysisPlan ? (
                  <>
                    <div className="mt-4 grid gap-3 sm:grid-cols-3">
                      <Metric
                        label={fr ? "Modules retenus" : "Selected modules"}
                        value={analysisPlan.applicableModules.length}
                        hint={fr ? "applicables à cette cible" : "applicable to this target"}
                      />
                      <Metric
                        label={fr ? "Contrôles planifiés" : "Planned checks"}
                        value={analysisPlan.capabilities.length}
                        hint={fr ? "lus dans le registre" : "read from the registry"}
                      />
                      <Metric
                        label={fr ? "Modules écartés" : "Excluded modules"}
                        value={unavailable.length}
                        hint={
                          fr
                            ? "avec une raison, jamais silencieux"
                            : "with a reason, never silently skipped"
                        }
                      />
                    </div>

                    <div className="mt-4 border border-line p-4">
                      <div className="flex items-baseline justify-between gap-3">
                        <p className="text-sm font-medium">
                          {fr ? "Contrôles par module" : "Checks per module"}
                        </p>
                        <span className="text-[0.68rem] uppercase tracking-wide text-muted">
                          {profile[fr ? "fr" : "en"].name}
                        </span>
                      </div>
                      <div className="mt-3 max-w-3xl">
                        <CoverageBars rows={coverage} size="lg" emptyLabel="—" />
                      </div>
                    </div>

                    {unavailable.length > 0 ? (
                      <div className="mt-4 border border-line p-4">
                        <p className="text-sm font-medium">
                          {fr
                            ? "Ce ne sera pas mesuré, et pourquoi"
                            : "What will not be measured, and why"}
                        </p>
                        <ul className="mt-2 space-y-2">
                          {unavailable.map((item) => (
                            <li key={item.module} className="text-xs leading-relaxed">
                              <span className="font-medium uppercase tracking-wide">
                                {item.module}
                              </span>
                              <span className="text-muted">
                                {" — "}
                                {fr
                                  ? item.reason
                                  : `This module does not apply to a ${analysisPlan.targetType} analysis.`}
                              </span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : null}

                    <p className="mt-4 border-t border-line pt-3 text-[0.72rem] leading-relaxed text-muted">
                      {fr
                        ? "Une analyse prouve ce qu'elle a observé, à l'adresse et à l'instant du scan. Elle ne certifie pas que le produit est sûr, et un module indisponible rend SKIPPED, jamais « aucun problème »."
                        : "An analysis proves what it observed, at that address and at that moment. It does not certify that the product is safe, and an unavailable module returns SKIPPED, never “no problem”."}
                    </p>
                  </>
                ) : (
                  <div className="mt-4 border border-line p-4">
                    <p className="text-sm font-medium">
                      {fr ? "Aucune page à planifier" : "No page to analyse"}
                    </p>
                    <p className="mt-1 text-sm text-muted">
                      {recommendation
                        ? recommendation.reason[fr ? "fr" : "en"]
                        : fr
                          ? "Choisissez le type de projet et l'objectif."
                          : "Choose the project type and the goal."}
                    </p>
                    <Link className="app-btn app-btn-sm mt-3" to="/app/analyses">
                      {fr ? "Voir les analyses de projet" : "See project analyses"}
                    </Link>
                  </div>
                )}
              </section>
            ) : null}

            {view === "plan" ? (
              <section className="mt-5">
                <p className="text-[0.7rem] font-medium uppercase tracking-wide text-muted">
                  {fr ? "Le forfait" : "The plan"}
                </p>
                <h2 className="mt-1 text-lg font-medium">
                  {fr ? "Ce que coûte la preuve" : "What the proof costs"}
                </h2>
                <p className="mt-1 text-sm text-muted">
                  {fr
                    ? "Les montants viennent du catalogue servi par l'API. La devise affichée est celle que le fournisseur peut réellement débiter."
                    : "Amounts come from the catalogue served by the API. The currency shown is the one the provider can actually charge."}
                </p>

                <div className="mt-3 flex gap-2">
                  {(["monthly", "yearly"] as const).map((value) => (
                    <button
                      key={value}
                      type="button"
                      aria-pressed={period === value}
                      className={`app-btn app-btn-sm ${period === value ? "app-btn-primary" : ""}`}
                      data-haptic="selection"
                      onClick={() => setPeriod(value)}
                    >
                      {value === "monthly"
                        ? fr
                          ? "Mensuel"
                          : "Monthly"
                        : fr
                          ? "Annuel"
                          : "Yearly"}
                    </button>
                  ))}
                </div>

                {plansError ? (
                  <div className="mt-4">
                    <ErrorState error={plansError} onRetry={() => void loadCatalogue()} />
                  </div>
                ) : null}

                {!plans && !plansError ? (
                  <p className="mt-4 flex items-center gap-2 text-sm text-muted">
                    <Loader2 size={14} className="animate-spin" aria-hidden />
                    {fr ? "Lecture du catalogue…" : "Reading the catalogue…"}
                  </p>
                ) : null}

                {plans ? (
                  <>
                    <div className="mt-4 grid gap-3 xl:grid-cols-3">
                      {plans.items
                        .filter((plan) => plan.rank > 0 && plan.publiclyAvailable !== false)
                        .map((plan) => {
                          const isRecommended = plan.key === recommendedKey;
                          const isCurrent =
                            activePlan === plan.key ||
                            Boolean(
                              billing?.subscription.entitled &&
                                billing.subscription.planKey === plan.key
                            );
                          return (
                            <div
                              key={plan.key}
                              className={`flex flex-col border p-4 ${
                                isRecommended ? "border-ink" : "border-line"
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <p className="text-sm font-semibold">{plan.name}</p>
                                {isRecommended ? (
                                  <span className="border border-ink px-1.5 py-0.5 text-[0.6rem] uppercase tracking-wide">
                                    {fr ? "suffisant" : "sufficient"}
                                  </span>
                                ) : null}
                              </div>
                              <p className="mt-1 min-h-[3rem] text-xs leading-relaxed text-muted">
                                {fr
                                  ? (PLAN_COPY_FR[plan.key] ?? plan.description)
                                  : plan.description}
                              </p>
                              <p className="mt-2 text-lg font-semibold">
                                {priceLabel(plan)}
                                <span className="ml-1 text-xs font-normal text-muted">
                                  {period === "monthly"
                                    ? fr
                                      ? "/ mois"
                                      : "/ month"
                                    : fr
                                      ? "/ an"
                                      : "/ year"}
                                </span>
                              </p>
                              <dl className="mt-3 space-y-1 border-t border-line pt-2 text-[0.7rem]">
                                <div className="flex justify-between gap-2">
                                  <dt className="text-muted">{fr ? "Projets" : "Projects"}</dt>
                                  <dd className="tabular-nums">
                                    {limitLabel(plan.entitlements?.project_limit)}
                                  </dd>
                                </div>
                                <div className="flex justify-between gap-2">
                                  <dt className="text-muted">
                                    {fr ? "Tests / mois" : "Tests / month"}
                                  </dt>
                                  <dd className="tabular-nums">
                                    {limitLabel(plan.entitlements?.monthly_test_runs)}
                                  </dd>
                                </div>
                                <div className="flex justify-between gap-2">
                                  <dt className="text-muted">
                                    {fr ? "Audits IA / mois" : "AI audits / month"}
                                  </dt>
                                  <dd className="tabular-nums">
                                    {limitLabel(plan.entitlements?.monthly_ai_audits)}
                                  </dd>
                                </div>
                              </dl>
                              <button
                                type="button"
                                className={`app-btn mt-3 w-full ${isRecommended ? "app-btn-primary" : ""}`}
                                data-haptic="selection"
                                disabled={isCurrent || busyPlan !== null || !plans.paymentAvailable}
                                onClick={() => void startCheckout(plan)}
                              >
                                {busyPlan === plan.key ? (
                                  <Loader2 size={14} className="animate-spin" aria-hidden />
                                ) : null}
                                {isCurrent
                                  ? fr
                                    ? "Offre actuelle"
                                    : "Current plan"
                                  : fr
                                    ? `Choisir ${plan.name}`
                                    : `Choose ${plan.name}`}
                              </button>
                            </div>
                          );
                        })}
                    </div>

                    <p className="mt-3 text-[0.72rem] leading-relaxed text-muted">
                      {recommendedKey && projectCount !== null
                        ? projectCount === 0
                          ? fr
                            ? "Suggestion calculée : le premier forfait du catalogue, aucun projet n'étant encore enregistré."
                            : "Computed suggestion: the first plan in the catalogue, since no project is registered yet."
                          : fr
                            ? `Suggestion calculée : le premier forfait dont la limite de projets couvre vos ${projectCount} projet${projectCount > 1 ? "s" : ""}.`
                            : `Computed suggestion: the first plan whose project limit covers your ${projectCount} project${projectCount > 1 ? "s" : ""}.`
                        : fr
                          ? "Aucune suggestion n'est affichée quand le nombre de projets n'est pas disponible."
                          : "No suggestion is shown when the project count is unavailable."}
                    </p>

                    {!plans.paymentAvailable ? (
                      <p className="mt-3 border border-line p-3 text-xs leading-relaxed text-muted">
                        {fr
                          ? "Le fournisseur configuré ne peut pas encaisser sur ce déploiement : la caisse est désactivée, pas simulée."
                          : "The configured provider cannot take payments on this deployment: checkout is disabled, not simulated."}
                      </p>
                    ) : null}

                    {checkout ? (
                      <div className="mt-4 border border-line p-4">
                        <p className="text-sm font-medium">
                          {fr
                            ? "Paiement en cours de vérification"
                            : "Payment awaiting verification"}
                        </p>
                        <p className="mt-1 text-xs text-muted">
                          {fr
                            ? "Commande ouverte. L'accès ne change qu'après confirmation vérifiée côté serveur."
                            : "Order opened. Access changes only after the server verifies the payment."}
                        </p>
                        <div className="mt-3 flex flex-wrap gap-2">
                          <button
                            type="button"
                            className="app-btn app-btn-sm"
                            disabled={busyPlan !== null}
                            onClick={() => void checkPayment()}
                          >
                            {busyPlan === "status" ? (
                              <Loader2 size={14} className="animate-spin" aria-hidden />
                            ) : null}
                            {fr ? "Vérifier l'état" : "Check status"}
                          </button>
                          {plans.provider === "sandbox" ? (
                            <button
                              type="button"
                              className="app-btn app-btn-sm"
                              disabled={busyPlan !== null}
                              onClick={() => void settleSandbox()}
                            >
                              {busyPlan === "settle" ? (
                                <Loader2 size={14} className="animate-spin" aria-hidden />
                              ) : null}
                              {fr ? "Régler en sandbox" : "Settle in sandbox"}
                            </button>
                          ) : null}
                          <Link className="app-btn app-btn-sm" to="/app/billing">
                            {fr ? "Ouvrir la facturation" : "Open billing"}
                          </Link>
                        </div>
                      </div>
                    ) : null}

                    {notice ? (
                      <p
                        role="status"
                        className={`mt-3 text-sm ${notice.tone === "ok" ? "text-success" : "text-danger"}`}
                      >
                        {notice.text}
                      </p>
                    ) : null}

                    {active ? (
                      <div className="mt-4 flex items-start gap-2 border border-line p-4">
                        <ShieldCheck size={18} className="mt-0.5 text-success" aria-hidden />
                        <div>
                          <p className="text-sm font-medium">
                            {fr ? "Le forfait est actif." : "The plan is active."}
                          </p>
                          <p className="mt-1 text-xs text-muted">
                            {fr
                              ? "Confirmé par le statut vérifié de la transaction, pas par une redirection."
                              : "Confirmed by the verified transaction status, not by a browser redirect."}
                          </p>
                        </div>
                      </div>
                    ) : null}
                  </>
                ) : null}
              </section>
            ) : null}

            {error ? <p className="mt-4 text-sm text-danger">{error.message}</p> : null}

            <div className="mt-6 flex flex-wrap items-center gap-2">
              {index > 0 ? (
                <button
                  type="button"
                  className="app-btn app-btn-sm"
                  data-haptic="light"
                  onClick={() => setView(VIEWS[Math.max(0, index - 1)] ?? "projectType")}
                >
                  {fr ? "Retour" : "Back"}
                </button>
              ) : null}

              {view !== "plan" ? (
                <button
                  type="button"
                  className="app-btn app-btn-primary app-btn-sm"
                  disabled={!canContinue || busy}
                  data-haptic="light"
                  onClick={() => void next()}
                >
                  {busy ? <Loader2 size={14} className="animate-spin" aria-hidden /> : null}
                  {view === "diagnostic"
                    ? fr
                      ? "Voir le forfait"
                      : "See the plan"
                    : view === "target"
                      ? fr
                        ? "Voir ce qui va tourner"
                        : "See what will run"
                      : fr
                        ? "Continuer"
                        : "Continue"}
                  <ArrowRight size={14} aria-hidden />
                </button>
              ) : null}

              {view === "diagnostic" && hasPage && target.trim() ? (
                <Link
                  className="app-btn app-btn-sm"
                  to={`/app/start?target=${encodeURIComponent(target.trim())}`}
                >
                  {fr ? "Analyser sans attendre" : "Analyse now"}
                </Link>
              ) : null}

              {view === "plan" ? (
                <Link
                  className="app-btn app-btn-sm"
                  to="/app"
                  onClick={() => {
                    track({ name: "plan_dismissed", step: "plan" });
                    track({ name: "screen_completed", step: "plan" });
                  }}
                >
                  {fr ? "Continuer sans forfait" : "Continue without a plan"}
                </Link>
              ) : (
                <Link className="app-btn app-btn-sm ml-auto" to="/app" data-haptic="light">
                  {fr ? "Plus tard" : "Later"}
                </Link>
              )}
            </div>

            {data.onboarding.completed && view !== "plan" ? (
              <p className="mt-4 flex items-center gap-1.5 border-t border-line pt-3 text-xs text-success">
                <Check size={13} aria-hidden />
                {fr ? "Les quatre réponses sont enregistrées." : "All four answers are saved."}
              </p>
            ) : (
              <p className="mt-4 flex items-center gap-1.5 border-t border-line pt-3 text-xs text-muted">
                <Compass size={13} aria-hidden />
                {fr
                  ? "Tout est enregistré à chaque étape : rien à ressaisir si vous revenez plus tard."
                  : "Every step is saved: nothing to retype if you come back later."}
              </p>
            )}
          </Card>

          {view !== "diagnostic" ? (
            <p className="text-[0.7rem] leading-relaxed text-muted">
              {fr
                ? "PROOFCORE mesure ce qu'une page ou un projet observe à un instant donné. Il ne remplace ni un audit de sécurité, ni un test d'intrusion."
                : "PROOFCORE measures what a page or project observes at a given moment. It replaces neither a security audit nor a penetration test."}
            </p>
          ) : null}
        </div>

        {view !== "diagnostic" ? (
          <DossierRail scene={sceneFor(view)} profile={profile} coverage={coverage} fr={fr} />
        ) : null}
      </div>
    </div>
  );
}
