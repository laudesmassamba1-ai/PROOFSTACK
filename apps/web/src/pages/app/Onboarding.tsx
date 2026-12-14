import type { OnboardingEventInput } from "@proofcore/contracts";
import {
  type AnalysisTargetType,
  goalForRisk,
  ONBOARDING_DEADLINE_LABELS,
  ONBOARDING_DEADLINES,
  ONBOARDING_RISK_LABELS,
  ONBOARDING_RISKS,
  ONBOARDING_ROLE_LABELS,
  ONBOARDING_ROLES,
  type OnboardingDeadline,
  type OnboardingRisk,
  type OnboardingRole,
  type OnboardingState,
  PROJECT_TYPE_LABELS,
  PROJECT_TYPES,
  type ProjectType,
  planAnalysis,
  requiredSeats,
  TEAM_SCALE_LABELS,
  TEAM_SCALES,
  type TeamScale,
} from "@proofcore/core";
import { ArrowRight, Loader2, ShieldCheck } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router";
import { ErrorState, Loading } from "../../components/app/ui.js";
import { useI18n } from "../../i18n/index.js";
import { type ApiError, apiFetch, postJson } from "../../lib/api.js";
import { currencyExponent, formatMinor } from "../../lib/format.js";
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
import "../../styles/onboarding-protocol.css";

/**
 * The seven-step protocol, on real data.
 *
 * The rhythm is the prototype's: a dossier that opens itself, one question at a time,
 * an analysis that actually runs, then the arithmetic and the price. The content is
 * not the prototype's: every finding is read from a real scan, every count from the
 * capability registry, every amount from the billing catalogue. A step that cannot
 * show a real result says so and lets the person continue; it never fills the gap with
 * a demonstration finding.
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
  onboarding: OnboardingState;
  steps: string[];
  progress: { filled: number; total: number; next: string | null; complete: boolean };
  recommendation: Recommendation | null;
  freeAnalyses: { used: number; limit: number };
}

interface PlanOption extends PlanShape {
  name: string;
  description: string;
  prepaidOnly: boolean;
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

type ScanStatus = "PASS" | "WARN" | "FAIL" | "SKIPPED";

interface ScanFinding {
  module: string;
  id: string;
  status: ScanStatus;
  observed: string;
  why: string;
}

interface ScanPreview {
  sharePercent: number;
  shownCount: number;
  totalCount: number;
  locked: { module: string; id: string }[];
}

interface ScanPayload {
  audit: {
    id: string;
    url: string;
    finalUrl: string;
    title?: string | null;
    status: number;
    durationMs: number;
    findings: ScanFinding[];
    preview?: ScanPreview;
  };
  preview?: ScanPreview;
}

const STEPS = [
  {
    id: "workspace",
    fr: "Votre espace",
    en: "Your workspace",
    gauge: 12,
    timeFr: "≈ 2 min",
    timeEn: "≈ 2 min",
  },
  {
    id: "profile",
    fr: "Votre rôle",
    en: "Your role",
    gauge: 31,
    timeFr: "≈ 1 min",
    timeEn: "≈ 1 min",
  },
  {
    id: "address",
    fr: "Une adresse",
    en: "An address",
    gauge: 42,
    timeFr: "≈ 30 s",
    timeEn: "≈ 30 s",
  },
  {
    id: "analysis",
    fr: "Une analyse",
    en: "One analysis",
    gauge: 50,
    timeFr: "≈ 1 min",
    timeEn: "≈ 1 min",
  },
  {
    id: "impact",
    fr: "Ce que ça change",
    en: "What changes",
    gauge: 64,
    timeFr: "≈ 1 min",
    timeEn: "≈ 1 min",
  },
  { id: "simulation", fr: "90 jours", en: "90 days", gauge: 79, timeFr: "30 s", timeEn: "30 s" },
  { id: "plan", fr: "Le forfait", en: "The plan", gauge: 91, timeFr: "≈ 1 min", timeEn: "≈ 1 min" },
] as const;

type ProtocolStep = (typeof STEPS)[number]["id"];

const PLAN_COPY_FR: Record<string, string> = {
  starter: "Les six modules sur un projet, le CLI et un mois d'historique.",
  developer: "Toute la profondeur des modules, l'API, GitHub et 90 jours d'historique.",
  team: "Espaces partagés, rapports clients et dix sièges.",
  agency: "Dix espaces clients, projets illimités et cinquante sièges.",
  enterprise: "Espaces et sièges illimités, 25 000 exécutions et un contact dédié.",
};

function hostOf(target: string): string {
  try {
    return new URL(target.includes("://") ? target : `https://${target}`).host;
  } catch {
    return target;
  }
}

function withScheme(raw: string): string {
  const trimmed = raw.trim();
  return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
}

function validTarget(raw: string): boolean {
  if (raw.trim().length < 4) return false;
  try {
    const url = new URL(withScheme(raw));
    return url.hostname.length > 0;
  } catch {
    return false;
  }
}

function money(major: number, currency: string, locale: string): string {
  const minor = String(Math.round(major * 10 ** currencyExponent(currency)));
  return formatMinor(minor, currency, locale);
}

function statusOrder(status: ScanStatus): number {
  return status === "FAIL" ? 0 : status === "WARN" ? 1 : status === "PASS" ? 2 : 3;
}

function impactCopy(risk: OnboardingRisk | null, fr: boolean) {
  if (risk === "money") {
    return {
      title: fr
        ? "Un paiement qui aboutit, ou la raison exacte du blocage."
        : "A payment that completes, or the exact reason it does not.",
      lead: fr
        ? "Le parcours d'achat est lu comme un client le vit : de la page au retour du prestataire. Ce qui casse est nommé, daté, et rejouable."
        : "The purchase journey is read the way a customer lives it: from the page to the provider's return. What breaks is named, dated and replayable.",
      points: [
        {
          title: fr ? "Le parcours entier" : "The whole journey",
          body: fr
            ? "Panier, paiement, confirmation : les étapes qui perdent une vente."
            : "Cart, payment, confirmation: the steps that lose a sale.",
        },
        {
          title: fr ? "La preuve datée" : "Dated evidence",
          body: fr
            ? "Chaque contrôle laisse une trace lisible par la personne qui doit corriger."
            : "Every check leaves a trace the person fixing it can read.",
        },
        {
          title: fr ? "Le rejeu" : "Replay",
          body: fr
            ? "Le même scénario repart après correction : la régression ne revient pas en silence."
            : "The same scenario runs again after the fix: the regression does not return silently.",
        },
      ],
    };
  }
  if (risk === "data") {
    return {
      title: fr
        ? "Savoir quelles données sont exposées, et à quelle page."
        : "Know which data is exposed, and on which page.",
      lead: fr
        ? "Une page peut montrer à un visiteur les données d'un autre. PROOFCORE lit ce que la page renvoie vraiment, sans supposer que le code fait ce qu'il annonce."
        : "A page can show one visitor another's data. PROOFCORE reads what the page actually returns, without assuming the code does what it claims.",
      points: [
        {
          title: fr ? "Ce qui sort" : "What leaves",
          body: fr
            ? "Les en-têtes, les identifiants et les réponses observés, pas une politique théorique."
            : "Observed headers, identifiers and responses, not a theoretical policy.",
        },
        {
          title: fr ? "Ce qui manque" : "What is missing",
          body: fr
            ? "Une protection absente est un constat, pas un avis."
            : "A missing protection is a finding, not an opinion.",
        },
        {
          title: fr ? "Ce qui reste" : "What remains",
          body: fr
            ? "Un contrôle impossible à exécuter rend SKIPPED, jamais « aucun problème »."
            : "A check that cannot run returns SKIPPED, never “no problem”.",
        },
      ],
    };
  }
  if (risk === "agent") {
    return {
      title: fr
        ? "Un agent qui reste dans son périmètre, avec la preuve."
        : "An agent that stays within its remit, with proof.",
      lead: fr
        ? "Un agent qui agit sur un site doit être jugé sur ses actes, pas sur sa promesse. Les contrôles observent les actions autorisées et celles qui ne le sont pas."
        : "An agent acting on a site must be judged on its acts, not its promise. The checks observe permitted actions and the ones that are not.",
      points: [
        {
          title: fr ? "Le périmètre" : "The remit",
          body: fr
            ? "Ce que l'agent peut lire, écrire et déclencher, contrôlé à chaque exécution."
            : "What the agent may read, write and trigger, checked on every run.",
        },
        {
          title: fr ? "La trace" : "The trail",
          body: fr
            ? "Une action hors périmètre laisse une preuve horodatée, pas une impression."
            : "An out-of-remit action leaves dated evidence, not an impression.",
        },
        {
          title: fr ? "La limite" : "The limit",
          body: fr
            ? "PROOFCORE ne certifie pas l'agent : il prouve ce qu'il a observé, à cet instant."
            : "PROOFCORE does not certify the agent: it proves what it observed, at that moment.",
        },
      ],
    };
  }
  return {
    title: fr
      ? "Une page qui répond, et ce qui la fait tomber."
      : "A page that answers, and what makes it fall.",
    lead: fr
      ? "La disponibilité n'est pas une promesse de statut : c'est une lecture répétée de la page, de ses ressources et de son temps de réponse."
      : "Uptime is not a status promise: it is a repeated reading of the page, its resources and its response time.",
    points: [
      {
        title: fr ? "La réponse" : "The response",
        body: fr
          ? "Le statut HTTP et le délai réellement mesurés, à l'instant du contrôle."
          : "The HTTP status and delay actually measured at check time.",
      },
      {
        title: fr ? "Les ressources" : "The resources",
        body: fr
          ? "Une page peut répondre et rester inutilisable parce qu'un fichier manque."
          : "A page can answer and remain unusable because a file is missing.",
      },
      {
        title: fr ? "La répétition" : "Repetition",
        body: fr
          ? "Un historique de contrôles dit ce qui a changé, pas seulement l'état du jour."
          : "A history of checks says what changed, not only today's state.",
      },
    ],
  };
}

/** Capabilities per module, as bars. Zero stays visible: a module that cannot run is a fact. */
function CoverageBars({
  rows,
  emptyLabel,
}: {
  rows: readonly { module: string; capabilities: number }[];
  emptyLabel: string;
}) {
  if (rows.length === 0) return <p className="ob-muted">{emptyLabel}</p>;
  const max = Math.max(1, ...rows.map((row) => row.capabilities));
  return (
    <ul className="ob-bars">
      {rows.map((row) => (
        <li key={row.module}>
          <span className="ob-bar-label">{row.module}</span>
          <span className="ob-bar-track">
            <span style={{ width: `${(row.capabilities / max) * 100}%` }} />
          </span>
          <span className="ob-bar-value">{row.capabilities}</span>
        </li>
      ))}
    </ul>
  );
}

export function OnboardingPage() {
  const session = useSession();
  const { locale } = useI18n();
  const fr = locale === "fr";
  const workspace = session.workspaces.find((item) => item.id === session.workspaceId) ?? null;
  const canRename = workspace?.role === "owner" || workspace?.role === "admin";

  const [data, setData] = useState<Payload | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [view, setView] = useState<ProtocolStep>("workspace");
  const [busy, setBusy] = useState(false);

  const [workspaceName, setWorkspaceName] = useState(workspace?.name ?? "");
  const [nameError, setNameError] = useState<string | null>(null);
  const [teamScale, setTeamScale] = useState<TeamScale | null>(null);
  const [role, setRole] = useState<OnboardingRole | null>(null);
  const [risk, setRisk] = useState<OnboardingRisk | null>(null);
  const [deadline, setDeadline] = useState<OnboardingDeadline>("none");
  const [projectType, setProjectType] = useState<ProjectType | null>(null);
  const [target, setTarget] = useState("");

  const [scan, setScan] = useState<ScanPayload | null>(null);
  const [scanBusy, setScanBusy] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [scanErrorCode, setScanErrorCode] = useState<string | null>(null);
  const [autoScan, setAutoScan] = useState(false);
  const scanGuard = useRef(false);

  const [plans, setPlans] = useState<PlansPayload | null>(null);
  const [billing, setBilling] = useState<BillingPayload | null>(null);
  const [plansError, setPlansError] = useState<ApiError | null>(null);
  const [period, setPeriod] = useState<"monthly" | "yearly">("monthly");
  const [busyPlan, setBusyPlan] = useState<string | null>(null);
  const [checkout, setCheckout] = useState<{ intentId: string; planKey: string } | null>(null);
  const [notice, setNotice] = useState<{ tone: "ok" | "bad"; text: string } | null>(null);
  const [active, setActive] = useState(false);
  const [activePlan, setActivePlan] = useState<string | null>(null);

  const [hours, setHours] = useState(6);
  const [hourlyCost, setHourlyCost] = useState(400);

  const sessionIdRef = useRef<string | null>(null);
  if (sessionIdRef.current === null) {
    sessionIdRef.current =
      globalThis.crypto?.randomUUID?.() ??
      `s-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  }
  const onceRef = useRef(new Set<string>());
  const headingRef = useRef<HTMLHeadingElement>(null);
  const stepIndex = STEPS.findIndex((step) => step.id === view);
  const step = STEPS[stepIndex] ?? STEPS[0];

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

  const load = useCallback(async () => {
    if (!session.workspaceId) return;
    setError(null);
    try {
      const body = await apiFetch<Payload>(
        `/api/v1/onboarding?workspaceId=${encodeURIComponent(session.workspaceId)}`
      );
      setData(body);
      const saved = body.onboarding;
      setTeamScale(saved.teamScale);
      setRole(saved.role);
      setRisk(saved.risk);
      setDeadline(saved.deadline ?? "none");
      setProjectType(saved.projectType);
      setTarget(saved.target ?? "");
      // A returning dossier opens where the next unanswered question is. It never
      // re-runs a scan on load: a free analysis is a limited resource, not a page view.
      if (!saved.teamScale) setView("workspace");
      else if (!saved.role || !saved.risk) setView("profile");
      else if (!saved.projectType || !saved.target) setView("address");
      else setView("impact");
    } catch (caught) {
      setError(caught as ApiError);
    }
  }, [session.workspaceId]);

  // The workspace name lives in the session, not in the onboarding record. Sync the
  // field when the session resolves or another workspace is selected, without making
  // `load` depend on the name: a rename would otherwise re-fetch the dossier and reset
  // the step the person is on.
  useEffect(() => {
    setWorkspaceName(workspace?.name ?? "");
  }, [workspace?.name]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    void loadCatalogue();
  }, [loadCatalogue]);

  const save = useCallback(
    async (patch: Record<string, unknown>): Promise<Payload | null> => {
      if (!session.workspaceId) return null;
      setBusy(true);
      setError(null);
      try {
        const body = await apiFetch<Payload>(
          `/api/v1/onboarding?workspaceId=${encodeURIComponent(session.workspaceId)}`,
          { method: "PUT", body: patch }
        );
        setData(body);
        setTeamScale(body.onboarding.teamScale);
        setRole(body.onboarding.role);
        setRisk(body.onboarding.risk);
        setDeadline(body.onboarding.deadline ?? "none");
        setProjectType(body.onboarding.projectType);
        setTarget(body.onboarding.target ?? "");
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

  useEffect(() => {
    if (!data) return;
    const key = `view:${view}`;
    if (onceRef.current.has(key)) return;
    onceRef.current.add(key);
    track({ name: "screen_viewed", step: view });
    headingRef.current?.focus();
  }, [data, view, track]);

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
  const totals = coverageTotals(coverage);
  const unavailable = analysisPlan?.unavailable ?? [];

  const projectCount = projectCountFromUsage(billing?.usage);
  const seatsNeeded = requiredSeats({ teamScale, role });
  const recommendedKey = plans ? recommendPlanKey(plans.items, projectCount, seatsNeeded) : null;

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

  const hasPage = projectType !== null && projectType !== "api" && projectType !== "local";
  const freeUsed = data?.freeAnalyses.used ?? 0;
  const freeLimit = data?.freeAnalyses.limit ?? 2;

  const runScan = useCallback(async () => {
    if (!session.workspaceId || !hasPage || !validTarget(target) || scanBusy) return;
    // The server enforces this quota too, but asking it to refuse a request we already
    // know will fail teaches nothing and spends a round trip. The same message is shown
    // whether the refusal is local or remote.
    if (freeUsed >= freeLimit) {
      setScanError(
        fr
          ? "Les deux analyses offertes sont déjà utilisées. Le dossier continue sans nouvelle analyse."
          : "Both free analyses are already used. The dossier continues without another analysis."
      );
      setScanErrorCode("free_analysis_used");
      return;
    }
    setScanBusy(true);
    setScanError(null);
    setScanErrorCode(null);
    try {
      const payload = await postJson<ScanPayload>(
        "/api/v1/audits",
        { workspaceId: session.workspaceId, url: withScheme(target) },
        60_000
      );
      setScan(payload);
      const preview = payload.audit.preview ?? payload.preview;
      if (preview) {
        setData((current) =>
          current
            ? {
                ...current,
                freeAnalyses: { ...current.freeAnalyses, used: current.freeAnalyses.used + 1 },
              }
            : current
        );
      }
      haptic("success");
    } catch (caught) {
      if (caught instanceof Error) setScanError(caught.message);
      else setScanError(String(caught));
      if (caught instanceof Error && "code" in caught) {
        setScanErrorCode(String((caught as ApiError).code));
      }
    } finally {
      setScanBusy(false);
    }
  }, [session.workspaceId, hasPage, target, scanBusy, freeUsed, freeLimit, fr]);

  // The address screen's call to action explicitly starts the scan; arriving here from a
  // saved dossier does not. The guard closes React's development double-invocation so
  // one click cannot spend two free analyses.
  useEffect(() => {
    if (view !== "analysis" || !autoScan) return;
    if (scanGuard.current) return;
    scanGuard.current = true;
    setAutoScan(false);
    void runScan();
  }, [view, autoScan, runScan]);

  const continueWorkspace = async () => {
    const name = workspaceName.trim();
    if (name.length < 2 || name.length > 80) {
      setNameError(
        fr ? "Le nom doit faire entre 2 et 80 caractères." : "The name must be 2 to 80 characters."
      );
      return;
    }
    setNameError(null);
    if (!teamScale) return;
    setBusy(true);
    if (canRename && name !== workspace?.name) {
      try {
        await apiFetch(`/api/v1/workspaces/${encodeURIComponent(session.workspaceId ?? "")}`, {
          method: "PATCH",
          body: { name },
        });
        await session.refresh();
      } catch (caught) {
        setError(caught as ApiError);
        setBusy(false);
        return;
      }
    }
    setBusy(false);
    const body = await save({ teamScale });
    if (!body) return;
    track({ name: "screen_completed", step: "workspace" });
    setView("profile");
  };

  const continueProfile = async () => {
    if (!role || !risk) return;
    const body = await save({ role, risk, deadline });
    if (!body) return;
    track({ name: "screen_completed", step: "profile" });
    setView("address");
  };

  const continueAddress = async () => {
    if (!projectType || !validTarget(target)) return;
    const body = await save({ projectType, target: target.trim() });
    if (!body) return;
    track({ name: "screen_completed", step: "address" });
    setScan(null);
    setScanError(
      hasPage && freeUsed >= freeLimit
        ? fr
          ? "Les deux analyses offertes sont déjà utilisées. Le dossier continue avec le plan de contrôles."
          : "Both free analyses are already used. The dossier continues with the control plan."
        : null
    );
    setScanErrorCode(hasPage && freeUsed >= freeLimit ? "free_analysis_used" : null);
    scanGuard.current = false;
    setAutoScan(hasPage && freeUsed < freeLimit);
    setView("analysis");
  };

  const continueAnalysis = () => {
    if (scanBusy) return;
    track({ name: "screen_completed", step: "analysis" });
    setView("impact");
  };

  const continueImpact = () => {
    track({ name: "screen_completed", step: "impact" });
    setView("simulation");
  };

  const continueSimulation = () => {
    track({ name: "screen_completed", step: "simulation" });
    setView("plan");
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
  if (error && !data) return <ErrorState error={error} onRetry={() => void load()} />;
  if (!data) return <Loading label={fr ? "Ouverture du dossier…" : "Opening the dossier…"} />;

  const priceLabel = (plan: PlanOption) => {
    const price = priceFor(plan, period, plans?.currencies ?? []);
    if (!price) return "—";
    return formatMinor(price.amount.minor, price.amount.currency, fr ? "fr-FR" : "en-US");
  };
  const limitLabel = (value: number | boolean | undefined) => {
    if (typeof value !== "number") return "—";
    return value < 0 ? "∞" : String(value);
  };

  const displayCurrency = plans?.displayCurrency ?? "USD";
  const displayLocale = fr ? "fr-FR" : "en-US";
  const downtimeCost = money(hours * hourlyCost, displayCurrency, displayLocale);
  const recommendedPlan = plans?.items.find((plan) => plan.key === recommendedKey) ?? null;
  const recommendedMonthly = recommendedPlan
    ? priceFor(recommendedPlan, "monthly", plans?.currencies ?? [])
    : undefined;
  const planOver90 = recommendedMonthly
    ? formatMinor(
        String(Number(recommendedMonthly.amount.minor) * 3),
        recommendedMonthly.amount.currency,
        displayLocale
      )
    : null;

  const scanPreview = scan?.audit.preview ?? scan?.preview ?? null;
  const findings = scan?.audit.findings ?? [];
  const failed = findings.filter((item) => item.status === "FAIL").length;
  const warnings = findings.filter((item) => item.status === "WARN").length;
  const passed = findings.filter((item) => item.status === "PASS").length;
  const topFindings = [...findings]
    .sort((a, b) => statusOrder(a.status) - statusOrder(b.status))
    .slice(0, 3);
  const impact = impactCopy(risk, fr);

  const timeline = fr
    ? [
        {
          day: "J+9",
          without: "Une régression passe. Personne ne l’a vue : le contrôle manquait.",
          withProof:
            "Le contrôle échoue avant la mise en ligne. La livraison attend, la preuve est datée.",
        },
        {
          day: "J+23",
          without: "« Je suis facturé deux fois. » Le client l’a découvert avant vous.",
          withProof: "Le correctif a été rejoué ; le parcours repart avec sa preuve.",
        },
        {
          day: "J+58",
          without: "Le questionnaire du client tombe. La réponse est une promesse.",
          withProof: "Un lien daté part le jour même. Le dossier parle à votre place.",
        },
        {
          day: "J+90",
          without: "On ne sait pas dire ce qui a été vérifié, ni quand.",
          withProof: "Un historique de preuves, du premier contrôle au dernier.",
        },
      ]
    : [
        {
          day: "D+9",
          without: "A regression ships. Nobody saw it: the check was missing.",
          withProof: "The check fails before release. Shipping waits; the proof is dated.",
        },
        {
          day: "D+23",
          without: "“I was charged twice.” The customer found it before you did.",
          withProof: "The fix was replayed; the journey restarts with its proof.",
        },
        {
          day: "D+58",
          without: "The client's security questionnaire lands. The answer is a promise.",
          withProof: "A dated link goes out the same day. The dossier speaks for you.",
        },
        {
          day: "D+90",
          without: "Nobody can say what was checked, or when.",
          withProof: "A history of evidence, from the first check to the last.",
        },
      ];

  return (
    <div className="ob-shell">
      <div className="ob-gauge" aria-hidden>
        <span style={{ width: `${active ? 100 : step.gauge}%` }} />
      </div>

      <aside className="ob-rail" aria-label={fr ? "Progression du dossier" : "Dossier progress"}>
        <div className="ob-brand">
          <b>PROOFCORE</b>
          <span>/ protocole</span>
        </div>

        <div className="ob-dossier">
          <p className="ob-mono">{fr ? "dossier ouvert" : "dossier open"}</p>
          <p className="ob-dossier-name">
            {workspaceName.trim() || (fr ? "sans titre" : "untitled")}
          </p>
          <p className="ob-dossier-host">
            {target.trim() ? hostOf(target) : fr ? "adresse à définir" : "address to define"}
          </p>
        </div>

        <nav className="ob-nav">
          <ol className="ob-steps">
            {STEPS.map((entry, position) => {
              const state =
                position < stepIndex || active
                  ? "done"
                  : position === stepIndex
                    ? "current"
                    : "todo";
              return (
                <li key={entry.id} data-state={state}>
                  <i>{String(position + 1).padStart(2, "0")}</i>
                  <b>{entry[fr ? "fr" : "en"]}</b>
                </li>
              );
            })}
          </ol>
        </nav>

        <div className="ob-offer">
          <div className="ob-offer-line">
            <span>{fr ? "analyses offertes" : "free analyses"}</span>
            <b>
              {Math.min(freeUsed, freeLimit)} / {freeLimit}
            </b>
          </div>
          <div className="ob-pips" aria-hidden>
            {Array.from({ length: freeLimit }, (_, position) => (
              <span key={position} data-taken={position < freeUsed ? "1" : "0"} />
            ))}
          </div>
        </div>

        <Link className="ob-exit" to="/app">
          {fr ? "reprendre plus tard" : "resume later"}
        </Link>
      </aside>

      <main className="ob-main">
        <header className="ob-bar">
          <span>
            {fr ? "dossier / protocole" : "dossier / protocol"} ·{" "}
            <b>
              {fr ? "étape" : "step"} {stepIndex + 1} / {STEPS.length}
            </b>
          </span>
          <span>
            <b>{step[fr ? "timeFr" : "timeEn"]}</b> ·{" "}
            {fr ? "enregistré à chaque étape" : "saved at every step"}
          </span>
        </header>

        <div className="ob-column">
          <div className="ob-screen" key={view}>
            <p className="ob-fil">
              {fr ? "Étape" : "Step"} {stepIndex + 1} {fr ? "sur" : "of"} {STEPS.length} ·{" "}
              {step[fr ? "fr" : "en"]}
            </p>

            {view === "workspace" ? (
              <>
                <h1 ref={headingRef} tabIndex={-1}>
                  {fr ? "Ouvrons le dossier." : "Let’s open the dossier."}
                </h1>
                <p className="ob-lead">
                  {fr
                    ? "Le nom de l’espace apparaîtra sur les rapports. Les sièges décident du forfait, pas d’un argument commercial."
                    : "The workspace name appears on reports. Seats decide the plan, not a sales argument."}
                </p>

                <div className="ob-field">
                  <label htmlFor="ob-workspace-name">
                    {fr ? "Nom de l’espace" : "Workspace name"}
                  </label>
                  <input
                    id="ob-workspace-name"
                    type="text"
                    value={workspaceName}
                    maxLength={80}
                    disabled={!canRename}
                    onChange={(event) => setWorkspaceName(event.target.value)}
                    autoComplete="organization"
                    aria-invalid={nameError !== null}
                    aria-describedby={nameError ? "ob-name-error" : undefined}
                  />
                  <p
                    className={nameError ? "ob-help ob-error" : "ob-help"}
                    id={nameError ? "ob-name-error" : undefined}
                  >
                    {nameError
                      ? nameError
                      : canRename
                        ? fr
                          ? "2 à 80 caractères. Modifiable plus tard dans les réglages."
                          : "2 to 80 characters. Editable later in settings."
                        : fr
                          ? "Seuls les propriétaires et administrateurs peuvent renommer cet espace."
                          : "Only owners and admins can rename this workspace."}
                  </p>
                </div>

                <div className="ob-block">
                  <p className="ob-q">{fr ? "Qui travaille ici ?" : "Who works here?"}</p>
                  <div className="ob-options">
                    {TEAM_SCALES.map((value) => (
                      <button
                        key={value}
                        type="button"
                        className="ob-option"
                        aria-pressed={teamScale === value}
                        data-haptic="selection"
                        onClick={() => setTeamScale(value)}
                      >
                        <span className="ob-option-mark" aria-hidden />
                        <span className="ob-option-body">
                          <strong>{TEAM_SCALE_LABELS[value].name[fr ? "fr" : "en"]}</strong>
                          <small>{TEAM_SCALE_LABELS[value].hint[fr ? "fr" : "en"]}</small>
                        </span>
                      </button>
                    ))}
                  </div>
                </div>

                <p className="ob-why">
                  <b>{fr ? "Pourquoi maintenant ?" : "Why now?"}</b>{" "}
                  {fr
                    ? "Le siège est une limite du catalogue : recommander un forfait trop petit serait une erreur de calcul, pas une offre."
                    : "Seats are a catalogue limit: recommending a plan too small would be a calculation error, not an offer."}
                </p>

                <div className="ob-foot">
                  <button
                    type="button"
                    className="ob-cta"
                    disabled={!teamScale || busy || (canRename && workspaceName.trim().length < 2)}
                    onClick={() => void continueWorkspace()}
                  >
                    {busy ? <Loader2 size={15} className="ob-spin" aria-hidden /> : null}
                    {fr ? "Continuer" : "Continue"}
                    <ArrowRight size={15} aria-hidden />
                  </button>
                  <Link className="ob-later" to="/app">
                    {fr ? "Plus tard" : "Later"}
                  </Link>
                </div>
              </>
            ) : null}

            {view === "profile" ? (
              <>
                <h1 ref={headingRef} tabIndex={-1}>
                  {fr
                    ? "Quel est votre rôle dans la décision ?"
                    : "What is your role in the decision?"}
                </h1>
                <p className="ob-lead">
                  {fr
                    ? "Deux réponses, une seule fois. Le risque devient l’objectif des contrôles ; le rôle règle le niveau de détail, jamais ce qui est mesuré."
                    : "Two answers, asked once. Risk becomes the checks’ goal; role sets the level of detail, never what is measured."}
                </p>

                <div className="ob-block">
                  <p className="ob-q">{fr ? "Votre rôle" : "Your role"}</p>
                  <div className="ob-options">
                    {ONBOARDING_ROLES.map((value) => (
                      <button
                        key={value}
                        type="button"
                        className="ob-option"
                        aria-pressed={role === value}
                        data-haptic="selection"
                        onClick={() => setRole(value)}
                      >
                        <span className="ob-option-mark" aria-hidden />
                        <span className="ob-option-body">
                          <strong>{ONBOARDING_ROLE_LABELS[value].name[fr ? "fr" : "en"]}</strong>
                          <small>{ONBOARDING_ROLE_LABELS[value].hint[fr ? "fr" : "en"]}</small>
                        </span>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="ob-block">
                  <p className="ob-q">
                    {fr ? "Qu’est-ce qui peut coûter le plus cher ?" : "What can cost the most?"}
                  </p>
                  <div className="ob-options">
                    {ONBOARDING_RISKS.map((value) => (
                      <button
                        key={value}
                        type="button"
                        className="ob-option"
                        aria-pressed={risk === value}
                        data-haptic="selection"
                        onClick={() => setRisk(value)}
                      >
                        <span className="ob-option-mark" aria-hidden />
                        <span className="ob-option-body">
                          <strong>{ONBOARDING_RISK_LABELS[value].name[fr ? "fr" : "en"]}</strong>
                          <small>{ONBOARDING_RISK_LABELS[value].hint[fr ? "fr" : "en"]}</small>
                        </span>
                      </button>
                    ))}
                  </div>
                  {risk ? (
                    <p className="ob-derived">
                      {fr ? "Objectif transmis au moteur : " : "Goal passed to the engine: "}
                      <b>{goalForRisk(risk)}</b>
                      {fr ? ". Dérivé ici, pas ressaisi." : ". Derived here, not retyped."}
                    </p>
                  ) : null}
                </div>

                <div className="ob-block">
                  <p className="ob-q">{fr ? "Pour quand ?" : "By when?"}</p>
                  <div className="ob-segment">
                    {ONBOARDING_DEADLINES.map((value) => (
                      <button
                        key={value}
                        type="button"
                        aria-pressed={deadline === value}
                        data-haptic="selection"
                        onClick={() => setDeadline(value)}
                      >
                        {ONBOARDING_DEADLINE_LABELS[value].name[fr ? "fr" : "en"]}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="ob-foot">
                  <button type="button" className="ob-back" onClick={() => setView("workspace")}>
                    {fr ? "Retour" : "Back"}
                  </button>
                  <button
                    type="button"
                    className="ob-cta"
                    disabled={!role || !risk || busy}
                    onClick={() => void continueProfile()}
                  >
                    {busy ? <Loader2 size={15} className="ob-spin" aria-hidden /> : null}
                    {fr ? "Continuer" : "Continue"}
                    <ArrowRight size={15} aria-hidden />
                  </button>
                </div>
              </>
            ) : null}

            {view === "address" ? (
              <>
                <h1 ref={headingRef} tabIndex={-1}>
                  {fr ? "Où la preuve doit-elle être faite ?" : "Where should the proof be made?"}
                </h1>
                <p className="ob-lead">
                  {fr
                    ? "Une adresse suffit pour commencer. Le scan guidé lit une seule page : c’est la limite de l’analyse offerte, et elle est dite avant de lancer."
                    : "One address is enough to start. The guided scan reads a single page: that is the free analysis’s limit, said before it runs."}
                </p>

                <div className="ob-block">
                  <p className="ob-q">
                    {fr ? "Ce que vous voulez mesurer" : "What you want to measure"}
                  </p>
                  <div className="ob-types">
                    {PROJECT_TYPES.map((value) => (
                      <button
                        key={value}
                        type="button"
                        aria-pressed={projectType === value}
                        data-haptic="selection"
                        onClick={() => setProjectType(value)}
                      >
                        {PROJECT_TYPE_LABELS[value][fr ? "fr" : "en"]}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="ob-field">
                  <label htmlFor="ob-target">
                    {projectType === "api"
                      ? fr
                        ? "Adresse de l’API"
                        : "API address"
                      : projectType === "local"
                        ? fr
                          ? "Cible locale"
                          : "Local target"
                        : fr
                          ? "Adresse de la page"
                          : "Page address"}
                  </label>
                  <input
                    id="ob-target"
                    type="text"
                    value={target}
                    inputMode="url"
                    autoComplete="url"
                    placeholder={
                      projectType === "api"
                        ? "https://api.exemple.com/health"
                        : projectType === "local"
                          ? "http://localhost:8787"
                          : "https://votre-site.com"
                    }
                    onChange={(event) => setTarget(event.target.value)}
                    aria-invalid={target.length > 0 && !validTarget(target)}
                  />
                  <p className="ob-help">
                    {hasPage
                      ? fr
                        ? "Une page, sans connexion ni exploration du site. Le scan vérifie aussi que l’adresse est publique."
                        : "One page, without login or site crawl. The scan also checks the address is public."
                      : fr
                        ? "Ce type de cible n’a pas de page : les contrôles de projet se lancent depuis l’espace, pas ici."
                        : "This target type has no page: project checks run from the workspace, not here."}
                  </p>
                </div>

                <p className="ob-why">
                  <b>{fr ? "Ce qui est refusé." : "What is refused."}</b>{" "}
                  {fr
                    ? "Une adresse locale, privée ou derrière une connexion ne peut pas être lue par le scan public. Le message le dira, au lieu de faire semblant."
                    : "A local, private or login-protected address cannot be read by the public scan. The message says so instead of pretending."}
                </p>

                <div className="ob-foot">
                  <button type="button" className="ob-back" onClick={() => setView("profile")}>
                    {fr ? "Retour" : "Back"}
                  </button>
                  <button
                    type="button"
                    className="ob-cta"
                    disabled={!projectType || !validTarget(target) || busy}
                    onClick={() => void continueAddress()}
                  >
                    {busy ? <Loader2 size={15} className="ob-spin" aria-hidden /> : null}
                    {hasPage
                      ? fr
                        ? "Lire cette adresse"
                        : "Read this address"
                      : fr
                        ? "Voir ce qui va tourner"
                        : "See what will run"}
                    <ArrowRight size={15} aria-hidden />
                  </button>
                </div>
              </>
            ) : null}

            {view === "analysis" ? (
              <>
                <h1 ref={headingRef} tabIndex={-1}>
                  {hasPage
                    ? fr
                      ? "La première lecture."
                      : "The first reading."
                    : fr
                      ? "Pas de page à lire."
                      : "No page to read."}
                </h1>
                <p className="ob-lead">
                  {hasPage
                    ? fr
                      ? "Le scan lit réellement l’adresse, maintenant. Il montre 60 % de ses contrôles : le reste est retenu par le serveur, pas caché en CSS."
                      : "The scan actually reads the address, now. It shows 60% of its checks: the rest is withheld by the server, not hidden with CSS."
                    : fr
                      ? "Une API ou un projet local n’a pas de page publique. Le dossier montrera le plan de contrôles, sans inventer une analyse de page."
                      : "An API or local project has no public page. The dossier shows the control plan without inventing a page analysis."}
                </p>

                {!hasPage ? (
                  <div className="ob-note">
                    <p className="ob-note-title">
                      {fr ? "Aucune analyse de page possible" : "No page analysis possible"}
                    </p>
                    <p>
                      {recommendation
                        ? recommendation.reason[fr ? "fr" : "en"]
                        : fr
                          ? "Ce type de cible se contrôle depuis l’espace, avec les scénarios de projet."
                          : "This target type is checked from the workspace, with project scenarios."}
                    </p>
                    <Link className="ob-secondary" to="/app/analyses">
                      {fr ? "Voir les analyses de projet" : "See project analyses"}
                    </Link>
                  </div>
                ) : null}

                {hasPage ? (
                  <>
                    {scanBusy ? (
                      <div className="ob-scan" aria-live="polite">
                        <div className="ob-scan-head">
                          <span>{fr ? "lecture en cours" : "reading"}</span>
                          <b>{hostOf(target)}</b>
                        </div>
                        <p className="ob-scan-wait">
                          <Loader2 size={16} className="ob-spin" aria-hidden />
                          {fr
                            ? "La page est lue, les contrôles sont exécutés. Cela peut prendre quelques secondes."
                            : "The page is being read and the checks are running. This can take a few seconds."}
                        </p>
                        <p className="ob-help">
                          {fr
                            ? "Le scan consomme une des deux analyses offertes. Si l’adresse échoue, aucune analyse n’est comptée."
                            : "The scan uses one of the two free analyses. If the address fails, no analysis is counted."}
                        </p>
                      </div>
                    ) : null}

                    {!scanBusy && !scan ? (
                      <div className="ob-scan">
                        <div className="ob-scan-head">
                          <span>{fr ? "analyse offerte" : "free analysis"}</span>
                          <b>
                            {Math.max(0, freeLimit - freeUsed)} {fr ? "restante(s)" : "left"}
                          </b>
                        </div>
                        {scanError ? (
                          <>
                            <p className="ob-error" role="alert">
                              {scanError}
                            </p>
                            {scanErrorCode === "free_analysis_used" ? (
                              <p className="ob-help">
                                {fr
                                  ? "Le dossier peut continuer : le forfait est calculé sans nouvelle analyse."
                                  : "The dossier can continue: the plan is computed without another analysis."}
                              </p>
                            ) : null}
                            <button
                              type="button"
                              className="ob-secondary"
                              disabled={freeUsed >= freeLimit}
                              onClick={() => void runScan()}
                            >
                              {fr ? "Réessayer le scan" : "Retry the scan"}
                            </button>
                          </>
                        ) : (
                          <>
                            <p className="ob-scan-wait">
                              {fr
                                ? "Le lancement a été demandé depuis l’adresse, mais aucune analyse n’est encore revenue."
                                : "The scan was requested from the address screen, but no analysis has returned yet."}
                            </p>
                            <button
                              type="button"
                              className="ob-secondary"
                              disabled={freeUsed >= freeLimit}
                              onClick={() => void runScan()}
                            >
                              {fr ? "Lancer l’analyse offerte" : "Run the free analysis"}
                            </button>
                          </>
                        )}
                      </div>
                    ) : null}

                    {scan ? (
                      <div className="ob-scan">
                        <div className="ob-scan-head">
                          <span>{fr ? "analyse terminée" : "analysis complete"}</span>
                          <b>
                            {hostOf(scan.audit.finalUrl)} · HTTP {scan.audit.status}
                          </b>
                        </div>
                        <div className="ob-metrics">
                          <div>
                            <span>{fr ? "Échecs" : "Failures"}</span>
                            <b className="ob-fail">{failed}</b>
                          </div>
                          <div>
                            <span>{fr ? "Avertissements" : "Warnings"}</span>
                            <b>{warnings}</b>
                          </div>
                          <div>
                            <span>{fr ? "Réussites" : "Passes"}</span>
                            <b>{passed}</b>
                          </div>
                          <div>
                            <span>{fr ? "Durée" : "Duration"}</span>
                            <b>{(scan.audit.durationMs / 1000).toFixed(1)} s</b>
                          </div>
                        </div>

                        {scanPreview ? (
                          <p className="ob-preview-line">
                            {fr
                              ? `${scanPreview.shownCount} contrôles sur ${scanPreview.totalCount} affichés (${scanPreview.sharePercent} %). Les ${scanPreview.locked.length} autres sont retenus par le serveur.`
                              : `${scanPreview.shownCount} of ${scanPreview.totalCount} checks shown (${scanPreview.sharePercent}%). The other ${scanPreview.locked.length} are withheld by the server.`}
                          </p>
                        ) : null}

                        {topFindings.length > 0 ? (
                          <ul className="ob-findings">
                            {topFindings.map((finding) => (
                              <li
                                key={`${finding.module}-${finding.id}`}
                                className={
                                  finding.status === "FAIL"
                                    ? "is-fail"
                                    : finding.status === "WARN"
                                      ? "is-warn"
                                      : ""
                                }
                              >
                                <span className="ob-finding-status">{finding.status}</span>
                                <span className="ob-finding-body">
                                  <b>
                                    {finding.module} / {finding.id}
                                  </b>
                                  <small>{finding.observed || finding.why}</small>
                                </span>
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <p className="ob-help">
                            {fr
                              ? "Le scan n’a renvoyé aucun constat affichable. Ce n’est pas une preuve d’absence de problème."
                              : "The scan returned no displayable finding. That is not proof there is no problem."}
                          </p>
                        )}

                        <p className="ob-fine">
                          {fr
                            ? "Une analyse prouve ce qu’elle a observé, à cette adresse et à cet instant. Elle ne certifie pas que le produit est sûr."
                            : "An analysis proves what it observed, at that address and at that moment. It does not certify the product is safe."}
                        </p>
                      </div>
                    ) : null}

                    <div className="ob-second-slot">
                      <div>
                        <p className="ob-note-title">
                          {fr ? "La seconde analyse" : "The second analysis"}
                        </p>
                        <p>
                          {freeUsed >= freeLimit
                            ? fr
                              ? "Les deux analyses offertes sont utilisées. Le dossier continue avec ce qu’elles ont montré."
                              : "Both free analyses are used. The dossier continues with what they showed."
                            : fr
                              ? "Elle reste disponible après l’ouverture du dossier, pour une autre adresse. Elle n’est pas dépensée ici pour remplir un écran."
                              : "It remains available after the dossier opens, for another address. It is not spent here to fill a screen."}
                        </p>
                      </div>
                      <span className="ob-counter">
                        {Math.max(0, freeLimit - freeUsed)} / {freeLimit}
                      </span>
                    </div>

                    {scan ? (
                      <div className="ob-block">
                        <p className="ob-q">
                          {fr ? "Ce que le profil prévoit" : "What the profile plans"}
                        </p>
                        <div className="ob-coverage">
                          <CoverageBars
                            rows={coverage}
                            emptyLabel={
                              fr
                                ? "Aucun module applicable à cette cible."
                                : "No module applies to this target."
                            }
                          />
                        </div>
                      </div>
                    ) : null}
                  </>
                ) : null}

                <div className="ob-foot">
                  <button type="button" className="ob-back" onClick={() => setView("address")}>
                    {fr ? "Retour" : "Back"}
                  </button>
                  <button
                    type="button"
                    className="ob-cta"
                    disabled={scanBusy}
                    onClick={continueAnalysis}
                  >
                    {fr ? "Continuer" : "Continue"}
                    <ArrowRight size={15} aria-hidden />
                  </button>
                </div>
              </>
            ) : null}

            {view === "impact" ? (
              <>
                <h1 ref={headingRef} tabIndex={-1}>
                  {impact.title}
                </h1>
                <p className="ob-lead">{impact.lead}</p>

                <div className="ob-impact">
                  {impact.points.map((point, position) => (
                    <article key={point.title}>
                      <span className="ob-impact-index">
                        {String(position + 1).padStart(2, "0")}
                      </span>
                      <h2>{point.title}</h2>
                      <p>{point.body}</p>
                    </article>
                  ))}
                </div>

                <div className="ob-dossier-card">
                  <div className="ob-dossier-head">
                    <span>{fr ? "le dossier, maintenant" : "the dossier, now"}</span>
                    <b>
                      {profile
                        ? profile[fr ? "fr" : "en"].name
                        : fr
                          ? "aucun profil"
                          : "no profile"}
                    </b>
                  </div>
                  <dl>
                    <div>
                      <dt>{fr ? "Cible" : "Target"}</dt>
                      <dd>{target.trim() ? hostOf(target) : "—"}</dd>
                    </div>
                    <div>
                      <dt>{fr ? "Modules mesurables" : "Measurable modules"}</dt>
                      <dd>{profile ? totals.modules : "—"}</dd>
                    </div>
                    <div>
                      <dt>{fr ? "Contrôles planifiés" : "Planned checks"}</dt>
                      <dd>{profile ? totals.capabilities : "—"}</dd>
                    </div>
                    <div>
                      <dt>{fr ? "Analyse réelle" : "Real analysis"}</dt>
                      <dd>
                        {scan
                          ? fr
                            ? `${failed} échec(s), ${warnings} avertissement(s)`
                            : `${failed} failure(s), ${warnings} warning(s)`
                          : "—"}
                      </dd>
                    </div>
                  </dl>
                  {profile ? (
                    <div className="ob-dossier-bars">
                      <CoverageBars rows={coverage} emptyLabel="—" />
                    </div>
                  ) : null}
                </div>

                {unavailable.length > 0 ? (
                  <div className="ob-note">
                    <p className="ob-note-title">
                      {fr
                        ? "Ce ne sera pas mesuré, et pourquoi"
                        : "What will not be measured, and why"}
                    </p>
                    <ul>
                      {unavailable.map((item) => (
                        <li key={item.module}>
                          <b>{item.module}</b>
                          {" — "}
                          {fr
                            ? item.reason
                            : `This module does not apply to a ${analysisPlan?.targetType ?? "page"} analysis.`}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}

                <p className="ob-fine">
                  {fr
                    ? "Un module indisponible rend SKIPPED, jamais « aucun problème ». La différence est la même partout dans le produit."
                    : "An unavailable module returns SKIPPED, never “no problem”. The difference is the same everywhere in the product."}
                </p>

                <div className="ob-foot">
                  <button type="button" className="ob-back" onClick={() => setView("analysis")}>
                    {fr ? "Retour" : "Back"}
                  </button>
                  <button type="button" className="ob-cta" onClick={continueImpact}>
                    {fr ? "Et sur 90 jours ?" : "What about 90 days?"}
                    <ArrowRight size={15} aria-hidden />
                  </button>
                </div>
              </>
            ) : null}

            {view === "simulation" ? (
              <>
                <h1 ref={headingRef} tabIndex={-1}>
                  {fr ? "Le même trimestre, deux fois." : "The same quarter, twice."}
                </h1>
                <p className="ob-lead">
                  {fr
                    ? "Le tableau ci-dessous est un scénario d’illustration, pas un historique. Les deux curseurs, eux, ne calculent que votre arithmétique."
                    : "The table below is an illustrative scenario, not a history. The two sliders compute only your arithmetic."}
                </p>

                <table
                  className="ob-timeline"
                  aria-label={fr ? "Exemple de trimestre" : "Example quarter"}
                >
                  <thead>
                    <tr className="ob-timeline-head">
                      <th scope="col" aria-label={fr ? "Jour" : "Day"} />
                      <th scope="col">{fr ? "sans preuve" : "without proof"}</th>
                      <th scope="col">{fr ? "avec PROOFCORE" : "with PROOFCORE"}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {timeline.map((row) => (
                      <tr className="ob-timeline-row" key={row.day}>
                        <td data-label={fr ? "jour" : "day"}>
                          <b>{row.day}</b>
                          {row.without}
                        </td>
                        <td
                          className="ob-with"
                          data-label={fr ? "avec PROOFCORE" : "with PROOFCORE"}
                        >
                          {row.withProof}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>

                <div className="ob-calc">
                  <div className="ob-calc-head">
                    <span>{fr ? "votre exposition" : "your exposure"}</span>
                    <span>{fr ? "vos chiffres, pas les nôtres" : "your numbers, not ours"}</span>
                  </div>
                  <label className="ob-slider" htmlFor="ob-hours">
                    <span>{fr ? "Heures d’indisponibilité" : "Hours of downtime"}</span>
                    <output htmlFor="ob-hours">{hours} h</output>
                    <input
                      id="ob-hours"
                      type="range"
                      min={1}
                      max={72}
                      step={1}
                      value={hours}
                      onChange={(event) => setHours(Number(event.target.value))}
                    />
                  </label>
                  <label className="ob-slider" htmlFor="ob-cost">
                    <span>{fr ? "Coût d’une heure d’arrêt" : "Cost of one hour down"}</span>
                    <output htmlFor="ob-cost">
                      {money(hourlyCost, displayCurrency, displayLocale)}
                    </output>
                    <input
                      id="ob-cost"
                      type="range"
                      min={50}
                      max={3000}
                      step={50}
                      value={hourlyCost}
                      onChange={(event) => setHourlyCost(Number(event.target.value))}
                    />
                  </label>
                  <div className="ob-total">
                    <span>
                      {hours} h × {money(hourlyCost, displayCurrency, displayLocale)} =
                    </span>
                    <b>{downtimeCost}</b>
                  </div>
                  {recommendedPlan && planOver90 ? (
                    <p className="ob-calc-note">
                      {fr
                        ? `${recommendedPlan.name} sur 90 jours : ${planOver90}. Le calcul ne dit pas que le forfait évite l’incident ; il met les deux montants au même endroit.`
                        : `${recommendedPlan.name} over 90 days: ${planOver90}. The calculation does not claim the plan prevents the incident; it puts both amounts in the same place.`}
                    </p>
                  ) : null}
                  <p className="ob-calc-note">
                    {fr
                      ? "Ni une prédiction, ni un devis : le coût réel dépend de votre contrat, de vos clients et du moment."
                      : "Neither a prediction nor a quote: the real cost depends on your contract, your customers and the moment."}
                  </p>
                </div>

                <div className="ob-foot">
                  <button type="button" className="ob-back" onClick={() => setView("impact")}>
                    {fr ? "Retour" : "Back"}
                  </button>
                  <button type="button" className="ob-cta" onClick={continueSimulation}>
                    {fr ? "Voir le forfait" : "See the plan"}
                    <ArrowRight size={15} aria-hidden />
                  </button>
                </div>

                <p className="ob-micro">
                  {fr
                    ? "Forfaits · paiement SasPay · activation après vérification serveur · sans reconduction tacite"
                    : "Plans · SasPay checkout · activation after server verification · no automatic renewal"}
                </p>
              </>
            ) : null}

            {view === "plan" ? (
              <>
                <h1 ref={headingRef} tabIndex={-1}>
                  {active
                    ? fr
                      ? "Le dossier est ouvert."
                      : "The dossier is open."
                    : fr
                      ? "Ce que coûte la preuve."
                      : "What the proof costs."}
                </h1>

                {active ? (
                  <div className="ob-active">
                    <div className="ob-stamp" aria-hidden>
                      <ShieldCheck size={26} />
                      <span>PROOFCORE</span>
                    </div>
                    <div>
                      <p className="ob-note-title">{fr ? "Forfait actif." : "Plan active."}</p>
                      <p>
                        {fr
                          ? "Confirmé par le statut vérifié de la transaction, pas par une redirection du navigateur."
                          : "Confirmed by the verified transaction status, not by a browser redirect."}
                      </p>
                      <div className="ob-active-actions">
                        <Link className="ob-cta" to="/app">
                          {fr ? "Entrer dans l’espace" : "Enter the workspace"}
                          <ArrowRight size={15} aria-hidden />
                        </Link>
                        <Link className="ob-secondary" to="/app/billing">
                          {fr ? "Voir la facturation" : "See billing"}
                        </Link>
                      </div>
                    </div>
                  </div>
                ) : (
                  <>
                    <p className="ob-lead">
                      {fr
                        ? "Les montants viennent du catalogue servi par l’API. La devise affichée est celle que le fournisseur peut réellement débiter."
                        : "Amounts come from the catalogue served by the API. The currency shown is the one the provider can actually charge."}
                    </p>

                    <div className="ob-segment ob-period">
                      {(["monthly", "yearly"] as const).map((value) => (
                        <button
                          key={value}
                          type="button"
                          aria-pressed={period === value}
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
                      <div className="ob-note">
                        <ErrorState error={plansError} onRetry={() => void loadCatalogue()} />
                      </div>
                    ) : null}

                    {!plans && !plansError ? (
                      <p className="ob-scan-wait">
                        <Loader2 size={15} className="ob-spin" aria-hidden />
                        {fr ? "Lecture du catalogue…" : "Reading the catalogue…"}
                      </p>
                    ) : null}

                    {plans ? (
                      <>
                        <div className="ob-plans">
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
                                <article
                                  key={plan.key}
                                  className={isRecommended ? "is-recommended" : ""}
                                >
                                  <div className="ob-plan-head">
                                    <h2>{plan.name}</h2>
                                    {isRecommended ? (
                                      <span className="ob-plan-tag">
                                        {fr ? "suffisant" : "sufficient"}
                                      </span>
                                    ) : null}
                                  </div>
                                  <p className="ob-plan-copy">
                                    {fr
                                      ? (PLAN_COPY_FR[plan.key] ?? plan.description)
                                      : plan.description}
                                  </p>
                                  <p className="ob-plan-price">
                                    {priceLabel(plan)}
                                    <span>
                                      {period === "monthly"
                                        ? fr
                                          ? "/ mois"
                                          : "/ month"
                                        : fr
                                          ? "/ an"
                                          : "/ year"}
                                    </span>
                                  </p>
                                  <dl className="ob-plan-limits">
                                    <div>
                                      <dt>{fr ? "Projets" : "Projects"}</dt>
                                      <dd>{limitLabel(plan.entitlements?.project_limit)}</dd>
                                    </div>
                                    <div>
                                      <dt>{fr ? "Sièges" : "Seats"}</dt>
                                      <dd>{limitLabel(plan.entitlements?.team_members)}</dd>
                                    </div>
                                    <div>
                                      <dt>{fr ? "Audits IA / mois" : "AI audits / month"}</dt>
                                      <dd>{limitLabel(plan.entitlements?.monthly_ai_audits)}</dd>
                                    </div>
                                  </dl>
                                  <button
                                    type="button"
                                    className={
                                      isRecommended
                                        ? "ob-cta ob-plan-cta"
                                        : "ob-secondary ob-plan-cta"
                                    }
                                    data-haptic="selection"
                                    disabled={
                                      isCurrent || busyPlan !== null || !plans.paymentAvailable
                                    }
                                    onClick={() => void startCheckout(plan)}
                                  >
                                    {busyPlan === plan.key ? (
                                      <Loader2 size={14} className="ob-spin" aria-hidden />
                                    ) : null}
                                    {isCurrent
                                      ? fr
                                        ? "Offre actuelle"
                                        : "Current plan"
                                      : fr
                                        ? `Choisir ${plan.name}`
                                        : `Choose ${plan.name}`}
                                  </button>
                                </article>
                              );
                            })}
                        </div>

                        <p className="ob-suggestion">
                          {recommendedKey
                            ? fr
                              ? `Suggestion calculée : le premier forfait qui couvre ${projectCount ?? 0} projet(s) et ${seatsNeeded} siège(s) supplémentaire(s).`
                              : `Computed suggestion: the first plan covering ${projectCount ?? 0} project(s) and ${seatsNeeded} extra seat(s).`
                            : fr
                              ? "Aucune suggestion n’est affichée tant que le catalogue n’est pas lisible."
                              : "No suggestion is shown while the catalogue cannot be read."}
                        </p>

                        {!plans.paymentAvailable ? (
                          <p className="ob-note">
                            {fr
                              ? "Le fournisseur configuré ne peut pas encaisser sur ce déploiement : la caisse est désactivée, pas simulée."
                              : "The configured provider cannot take payments on this deployment: checkout is disabled, not simulated."}
                          </p>
                        ) : null}

                        {checkout ? (
                          <div className="ob-checkout">
                            <p className="ob-note-title">
                              {fr
                                ? "Paiement en cours de vérification"
                                : "Payment awaiting verification"}
                            </p>
                            <p>
                              {fr
                                ? "Commande ouverte. L’accès ne change qu’après confirmation vérifiée côté serveur."
                                : "Order opened. Access changes only after the server verifies the payment."}
                            </p>
                            <div className="ob-checkout-actions">
                              <button
                                type="button"
                                className="ob-secondary"
                                disabled={busyPlan !== null}
                                onClick={() => void checkPayment()}
                              >
                                {busyPlan === "status" ? (
                                  <Loader2 size={14} className="ob-spin" aria-hidden />
                                ) : null}
                                {fr ? "Vérifier l’état" : "Check status"}
                              </button>
                              {plans.provider === "sandbox" ? (
                                <button
                                  type="button"
                                  className="ob-secondary"
                                  disabled={busyPlan !== null}
                                  onClick={() => void settleSandbox()}
                                >
                                  {busyPlan === "settle" ? (
                                    <Loader2 size={14} className="ob-spin" aria-hidden />
                                  ) : null}
                                  {fr ? "Régler en sandbox" : "Settle in sandbox"}
                                </button>
                              ) : null}
                              <Link className="ob-secondary" to="/app/billing">
                                {fr ? "Ouvrir la facturation" : "Open billing"}
                              </Link>
                            </div>
                          </div>
                        ) : null}

                        {notice ? (
                          <p
                            role="status"
                            className={notice.tone === "ok" ? "ob-notice ok" : "ob-notice bad"}
                          >
                            {notice.text}
                          </p>
                        ) : null}
                      </>
                    ) : null}

                    <div className="ob-foot">
                      <Link
                        className="ob-later"
                        to="/app"
                        onClick={() => {
                          track({ name: "plan_dismissed", step: "plan" });
                          track({ name: "screen_completed", step: "plan" });
                        }}
                      >
                        {fr ? "Continuer sans forfait" : "Continue without a plan"}
                      </Link>
                    </div>
                  </>
                )}

                {active ? null : (
                  <p className="ob-micro">
                    {fr
                      ? "Paiement SasPay · activation après vérification serveur · sans reconduction tacite"
                      : "SasPay checkout · activation after server verification · no automatic renewal"}
                  </p>
                )}
              </>
            ) : null}

            {error ? (
              <p className="ob-error" role="alert">
                {error.message}
              </p>
            ) : null}
          </div>
        </div>
      </main>
    </div>
  );
}
