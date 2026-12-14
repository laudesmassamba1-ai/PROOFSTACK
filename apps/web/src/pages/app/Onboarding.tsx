import { ArrowLeft, ArrowRight, Check, Code2, Copy, Globe, ShoppingBag, Store } from "lucide-react";
import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router";
import { ErrorState, Loading } from "../../components/app/ui.js";
import { ModuleShape } from "../../components/brand/ModuleShape.js";
import { normalizeTarget } from "../../components/v2/ScanField.js";
import { StatusIcon } from "../../components/v2/StatusMark.js";
import { useI18n } from "../../i18n/index.js";
import { type ApiError, apiFetch } from "../../lib/api.js";
import { trackFunnelEvent } from "../../lib/funnel.js";
import {
  LEAD_MODULES,
  type LeadModule,
  MODULE_COPY,
  savePreferredModules,
  scanPath,
} from "../../lib/modules.js";
import { useSession } from "../../lib/session.js";

/**
 * The welcome, in four screens: what this is, what you have, what matters, go.
 *
 * Every answer changes something real. The kind of project decides whether an address can
 * be read at all; the priority chooses the checks; the address starts the first report.
 * Nothing asked here is asked again later, and every screen can be skipped.
 */

type ProjectType = "site" | "shop" | "saas" | "api" | "local";
type Goal = "conversion" | "security" | "indexing" | "quality" | "discovery";
type Step = 0 | 1 | 2 | 3;

const TYPES = [
  {
    id: "site",
    icon: Globe,
    fr: ["Un site", "Des pages que tout le monde peut lire."],
    en: ["A website", "Pages anyone can read."],
  },
  {
    id: "shop",
    icon: ShoppingBag,
    fr: ["Une boutique", "Un panier, un paiement."],
    en: ["A shop", "A cart, a payment."],
  },
  {
    id: "saas",
    icon: Store,
    fr: ["Une application en ligne", "Des écrans derrière une connexion."],
    en: ["A web application", "Screens behind a login."],
  },
  {
    id: "local",
    icon: Code2,
    fr: ["Du code sur ma machine", "Pas encore en ligne."],
    en: ["Code on my machine", "Not online yet."],
  },
] as const;

/** The checks each priority starts with. The person sees them and can change them. */
const GOALS: { id: Goal; fr: string; en: string; modules: LeadModule[] }[] = [
  {
    id: "conversion",
    fr: "Vendre sans blocage",
    en: "Sell without friction",
    modules: ["flow", "fail", "clean"],
  },
  {
    id: "security",
    fr: "Protéger mes utilisateurs",
    en: "Protect my users",
    modules: ["fail", "exit"],
  },
  {
    id: "indexing",
    fr: "Être trouvé et compris",
    en: "Be found and understood",
    modules: ["clean", "world", "exit"],
  },
  {
    id: "quality",
    fr: "Être accessible à tous",
    en: "Be accessible to all",
    modules: ["clean", "world"],
  },
  { id: "discovery", fr: "Tout vérifier", en: "Check everything", modules: [...LEAD_MODULES] },
];

const FUNNEL = ["workspace", "profile", "analysis", "address"] as const;

export function OnboardingPage() {
  const { workspaceId, user } = useSession();
  const { locale } = useI18n();
  const fr = locale === "fr";
  const navigate = useNavigate();
  const [ready, setReady] = useState(false);
  const [step, setStep] = useState<Step>(0);
  const [type, setType] = useState<ProjectType | null>(null);
  const [goal, setGoal] = useState<Goal | null>(null);
  const [modules, setModules] = useState<LeadModule[]>([...LEAD_MODULES]);
  const [target, setTarget] = useState("");
  const [invalid, setInvalid] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [copied, setCopied] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const moved = useRef(false);
  const firstName = user?.name?.trim().split(/\s+/)[0] ?? "";
  const local = type === "local" || type === "api";

  useEffect(() => {
    if (!workspaceId) return;
    let alive = true;
    apiFetch<{
      onboarding: { projectType: ProjectType | null; goal: Goal | null; target: string | null };
    }>(`/api/v1/onboarding?workspaceId=${encodeURIComponent(workspaceId)}`)
      .then(({ onboarding }) => {
        if (!alive) return;
        setType(onboarding.projectType);
        setGoal(onboarding.goal);
        setTarget(onboarding.target ?? "");
        const known = GOALS.find((item) => item.id === onboarding.goal);
        if (known) setModules(known.modules);
      })
      // The introduction does not need its saved answers to be useful.
      .catch(() => undefined)
      .finally(() => alive && setReady(true));
    return () => {
      alive = false;
    };
  }, [workspaceId]);

  useEffect(() => {
    if (!ready) return;
    trackFunnelEvent(workspaceId, { name: "screen_viewed", step: FUNNEL[step] });
    // The first screen keeps the page's own focus; the next ones announce their title.
    if (moved.current) heading.current?.focus();
  }, [ready, step, workspaceId]);

  const save = useCallback(
    async (patch: Record<string, unknown>) => {
      if (!workspaceId) return false;
      setBusy(true);
      setError(null);
      try {
        await apiFetch(`/api/v1/onboarding?workspaceId=${encodeURIComponent(workspaceId)}`, {
          method: "PUT",
          body: patch,
        });
        return true;
      } catch (caught) {
        setError(caught as ApiError);
        return false;
      } finally {
        setBusy(false);
      }
    },
    [workspaceId]
  );

  const go = (next: Step) => {
    moved.current = true;
    if (next > step)
      trackFunnelEvent(workspaceId, { name: "screen_completed", step: FUNNEL[step] });
    setError(null);
    setStep(next);
  };

  const next = async () => {
    if (step === 0) return go(1);
    if (step === 1 && type && (await save({ projectType: type }))) return go(2);
    if (step === 2 && goal && (await save({ goal, level: "beginner" }))) {
      savePreferredModules(modules.length === LEAD_MODULES.length ? [] : modules);
      go(3);
    }
  };

  const start = async (event: FormEvent) => {
    event.preventDefault();
    const url = normalizeTarget(target);
    if (!url) {
      setInvalid(true);
      document.getElementById("welcome-target")?.focus();
      return;
    }
    if (!(await save({ target: url }))) return;
    trackFunnelEvent(workspaceId, { name: "screen_completed", step: "address" });
    navigate(scanPath(url, modules.length === LEAD_MODULES.length ? [] : modules), {
      state: { run: true },
    });
  };

  if (!ready)
    return <Loading label={fr ? "Préparation de votre espace" : "Preparing your space"} />;

  const lit: readonly LeadModule[] = step < 2 ? LEAD_MODULES : modules;
  const command = "npx proofcore check http://localhost:3000";

  return (
    <div className="welcome" data-step={step}>
      <div className="welcome-main">
        <div className="welcome-top">
          <ol className="welcome-progress" aria-label={fr ? "Progression" : "Progress"}>
            {[0, 1, 2, 3].map((index) => (
              <li
                key={index}
                data-done={index < step || undefined}
                aria-current={index === step ? "step" : undefined}
              >
                <span className="sr-only">
                  {fr ? `Étape ${index + 1} sur 4` : `Step ${index + 1} of 4`}
                </span>
              </li>
            ))}
          </ol>
          <Link to="/app" className="ws-link">
            {fr ? "Passer" : "Skip"}
          </Link>
        </div>

        <div className="welcome-screen" key={step}>
          {step === 0 ? (
            <>
              <h1 ref={heading} tabIndex={-1}>
                {fr
                  ? `Bienvenue${firstName ? `, ${firstName}` : ""}.`
                  : `Welcome${firstName ? `, ${firstName}` : ""}.`}
              </h1>
              <p className="welcome-lede">
                {fr
                  ? "PROOFCORE lit votre site et vous dit, preuve à l'appui, ce qui marche et ce qu'il faut corriger."
                  : "PROOFCORE reads your site and tells you, with evidence, what works and what to fix."}
              </p>
              <ol className="welcome-how">
                {(fr
                  ? [
                      [
                        "Scannez",
                        "Donnez une adresse. Rien à installer, rien n'est modifié chez vous.",
                      ],
                      ["Comprenez", "Chaque point montre ce qui a été vu et pourquoi cela compte."],
                      [
                        "Corrigez",
                        "La marche à suivre est écrite. L'assistant répond à vos questions.",
                      ],
                    ]
                  : [
                      [
                        "Scan",
                        "Give an address. Nothing to install, nothing is changed on your side.",
                      ],
                      ["Understand", "Each point shows what was seen and why it matters."],
                      ["Fix", "The steps are written down. The assistant answers your questions."],
                    ]
                ).map(([title, body]) => (
                  <li key={title}>
                    <strong>{title}</strong>
                    <span>{body}</span>
                  </li>
                ))}
              </ol>
              <ul
                className="welcome-legend"
                aria-label={fr ? "Lire un résultat" : "Reading a result"}
              >
                {(
                  [
                    ["pass", fr ? "Réussi" : "Passed"],
                    ["warn", fr ? "À regarder" : "Worth a look"],
                    ["fail", fr ? "À corriger" : "To fix"],
                    [
                      "untested",
                      fr
                        ? "Non testé, jamais compté comme bon"
                        : "Not tested, never counted as good",
                    ],
                  ] as const
                ).map(([verdict, text]) => (
                  <li key={verdict} className="v2-status" data-verdict={verdict}>
                    <StatusIcon verdict={verdict} size={16} />
                    {text}
                  </li>
                ))}
              </ul>
            </>
          ) : null}

          {step === 1 ? (
            <>
              <h1 ref={heading} tabIndex={-1}>
                {fr ? "Qu'avez-vous à vérifier ?" : "What do you want to check?"}
              </h1>
              <div className="welcome-options">
                {TYPES.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className="welcome-option"
                    aria-pressed={type === item.id}
                    onClick={() => setType(item.id)}
                  >
                    <item.icon size={24} strokeWidth={1.6} aria-hidden="true" />
                    <span>
                      <strong>{item[locale][0]}</strong>
                      {item[locale][1]}
                    </span>
                    <Check
                      className="welcome-check"
                      size={18}
                      strokeWidth={2.5}
                      aria-hidden="true"
                    />
                  </button>
                ))}
              </div>
            </>
          ) : null}

          {step === 2 ? (
            <>
              <h1 ref={heading} tabIndex={-1}>
                {fr ? "Qu'est-ce qui compte le plus ?" : "What matters most?"}
              </h1>
              <div className="welcome-goals">
                {GOALS.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className="welcome-goal"
                    aria-pressed={goal === item.id}
                    onClick={() => {
                      setGoal(item.id);
                      setModules(item.modules);
                    }}
                  >
                    {item[locale]}
                  </button>
                ))}
              </div>
              {goal ? (
                <div className="welcome-modules">
                  <p className="ws-label">
                    {fr
                      ? "Contrôles choisis pour vous. Modifiez-les si besoin."
                      : "Checks chosen for you. Change them if needed."}
                  </p>
                  <ul>
                    {LEAD_MODULES.map((module) => {
                      const on = modules.includes(module);
                      return (
                        <li key={module}>
                          <label data-on={on || undefined}>
                            <input
                              type="checkbox"
                              checked={on}
                              disabled={on && modules.length === 1}
                              onChange={() =>
                                setModules(
                                  LEAD_MODULES.filter((item) =>
                                    item === module ? !on : modules.includes(item)
                                  )
                                )
                              }
                            />
                            <ModuleShape module={module} size={24} outline={!on} />
                            <span>
                              <strong>{MODULE_COPY[module].name[locale]}</strong>
                              {MODULE_COPY[module].question[locale]}
                            </span>
                          </label>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ) : null}
            </>
          ) : null}

          {step === 3 && !local ? (
            <form onSubmit={(event) => void start(event)} noValidate>
              <h1 ref={heading} tabIndex={-1}>
                {fr ? "Lancez votre premier scan." : "Run your first scan."}
              </h1>
              <p className="welcome-lede">
                {type === "saas"
                  ? fr
                    ? "Commencez par la page publique. Les écrans derrière une connexion se scannent ensuite, avec un compte de test."
                    : "Start with the public page. Screens behind a login come next, with a test account."
                  : fr
                    ? "Quelques secondes suffisent. Le scan lit la page comme un visiteur."
                    : "It takes a few seconds. The scan reads the page as a visitor would."}
              </p>
              <label className="ws-label" htmlFor="welcome-target">
                {fr ? "Adresse du site" : "Site address"}
              </label>
              <input
                id="welcome-target"
                className="welcome-input"
                type="text"
                inputMode="url"
                autoComplete="url"
                autoCapitalize="none"
                spellCheck={false}
                placeholder={fr ? "votresite.com" : "yoursite.com"}
                value={target}
                aria-invalid={invalid || undefined}
                aria-describedby={invalid ? "welcome-target-error" : undefined}
                onChange={(event) => {
                  setTarget(event.target.value);
                  setInvalid(false);
                }}
              />
              {invalid ? (
                <p id="welcome-target-error" className="ws-field-error" role="alert">
                  {fr
                    ? "Écrivez une adresse complète, par exemple votresite.com."
                    : "Enter a full address, for example yoursite.com."}
                </p>
              ) : null}
              <button
                type="submit"
                className="app-btn app-btn-primary app-btn-lg"
                disabled={busy}
                aria-busy={busy || undefined}
              >
                {fr ? "Lancer le scan" : "Run the scan"}
                <ArrowRight size={18} aria-hidden="true" />
              </button>
            </form>
          ) : null}

          {step === 3 && local ? (
            <>
              <h1 ref={heading} tabIndex={-1}>
                {fr ? "Scannez depuis votre machine." : "Scan from your machine."}
              </h1>
              <p className="welcome-lede">
                {fr
                  ? "Nos serveurs ne peuvent pas lire une adresse locale. La ligne de commande, si. Lancez votre application, puis cette commande."
                  : "Our servers cannot read a local address. The command line can. Start your application, then run this command."}
              </p>
              <div className="ws-command">
                <code>{command}</code>
                <button
                  type="button"
                  className="ws-icon"
                  aria-label={fr ? "Copier la commande" : "Copy the command"}
                  onClick={() => {
                    void navigator.clipboard?.writeText(command).then(() => {
                      setCopied(true);
                      window.setTimeout(() => setCopied(false), 1600);
                    });
                  }}
                >
                  {copied ? (
                    <Check size={16} aria-hidden="true" />
                  ) : (
                    <Copy size={16} aria-hidden="true" />
                  )}
                </button>
              </div>
              <div className="welcome-links">
                <Link to="/app/cli" className="app-btn app-btn-primary app-btn-lg">
                  {fr ? "Installer la ligne de commande" : "Install the command line"}
                </Link>
                <Link to="/app/files" className="app-btn app-btn-lg">
                  {fr ? "Analyser un dossier ici" : "Check a folder here"}
                </Link>
              </div>
            </>
          ) : null}

          {error ? <ErrorState error={error} /> : null}
        </div>

        <div className="welcome-foot">
          {step > 0 ? (
            <button type="button" className="app-btn" onClick={() => go((step - 1) as Step)}>
              <ArrowLeft size={16} aria-hidden="true" />
              {fr ? "Retour" : "Back"}
            </button>
          ) : null}
          {step < 3 ? (
            <button
              type="button"
              className="app-btn app-btn-primary app-btn-lg"
              disabled={busy || (step === 1 && !type) || (step === 2 && !goal)}
              onClick={() => void next()}
            >
              {step === 0 ? (fr ? "Commencer" : "Get started") : fr ? "Continuer" : "Continue"}
              <ArrowRight size={18} aria-hidden="true" />
            </button>
          ) : null}
        </div>
      </div>

      <div className="welcome-stage" aria-hidden="true">
        <span className="welcome-disc" />
        <div className="welcome-shapes">
          {LEAD_MODULES.map((module) => (
            <span key={module} data-on={lit.includes(module) || undefined}>
              <ModuleShape module={module} size={92} outline={!lit.includes(module)} />
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}
