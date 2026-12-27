import { ArrowRight, Globe, Loader2, MessageSquareText, RotateCw } from "lucide-react";
import type React from "react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router";
import {
  type AnalysisFacts,
  type AnalysisStructure,
  type AnalysisView,
  AnalysisWindow,
} from "../../components/app/AnalysisWindow.js";
import { ScanMarkdown } from "../../components/app/ChatMarkdown.js";
import { ModulePicker } from "../../components/app/ModulePicker.js";
import { Paywall } from "../../components/app/Paywall.js";
import { ReportExport } from "../../components/app/ReportExport.js";
import { ScanReport } from "../../components/app/ScanReport.js";
import { type LoginWall, type SiteCredentials, SiteLogin } from "../../components/app/SiteLogin.js";
import { SitePages } from "../../components/app/SitePages.js";
import { ErrorState } from "../../components/app/ui.js";
import { normalizeTarget } from "../../components/v2/ScanField.js";
import { useI18n } from "../../i18n/index.js";
import { type ApiError, apiFetch } from "../../lib/api.js";
import { openAssistant } from "../../lib/assistant.js";
import { type AnyModule, parseModules, preferredModules } from "../../lib/modules.js";
import { paywallOffer } from "../../lib/paywall.js";
import { countVerdicts } from "../../lib/publicScan.js";
import { announceDataChanged } from "../../lib/refresh.js";
import { scanQuestion } from "../../lib/scanQuestion.js";
import { answerScan, type ScanQuestion, type ScanStep, streamScan } from "../../lib/scanStream.js";
import { addToTrail, pictureTaken, type TrailEntry } from "../../lib/scanTrail.js";
import { useSession } from "../../lib/session.js";
import { useControls } from "../../lib/useControls.js";
import type { ControlCopy } from "./Scan.js";

/**
 * One address, the checks that matter, a report.
 *
 * The modules are chosen here and run on their own: a scan of "Sécurité" sends only what
 * security needs and reports only that. The report is read on this same screen.
 */

type ScanStatus = "PASS" | "WARN" | "FAIL" | "SKIPPED";

/**
 * The registry copy for one control, in the reader's language.
 *
 * The engine writes its `why` in English because it is a library that runs in a terminal,
 * a CI job and a Worker with no locale. The catalogue at /api/v1/controls carries the same
 * sentence in French, so the screen renders that instead of showing an English line in a
 * French page. When the catalogue is unreachable the engine's sentence stays: a finding is
 * never left without its reason.
 */
interface GuidedFinding {
  module: string;
  id: string;
  status: ScanStatus;
  observed: string;
  why: string;
}

interface GuidedModule {
  module: string;
  passed: number;
  warnings: number;
  failed: number;
  skipped: number;
  score: number;
  verdict: string;
}

interface ScanPreview {
  sharePercent: number;
  shownCount: number;
  totalCount: number;
  locked: { module: string; id: string }[];
}

/** The crawl section, only present when the site — not just the address — was read. */
interface ScanSite {
  pages: {
    url: string;
    status: number;
    depth: number;
    measured: boolean;
    error: string | null;
    title?: string | null;
    findings?: GuidedFinding[];
  }[];
  skipped: { url: string; reason: string }[];
  truncated: boolean;
  truncatedBy: "pages" | "depth" | null;
  requests: number;
}

interface GuidedScan {
  id?: string;
  url: string;
  finalUrl: string;
  status: number;
  bytes: number;
  durationMs: number;
  scannedAt?: string;
  findings: GuidedFinding[];
  /** Absent on a free analysis: module scores would reveal the withheld 40 %. */
  modules?: GuidedModule[];
  clientRendered: boolean;
  renderedInBrowser?: boolean;
  title?: string | null;
  /** Compté sur le document mesuré : sections, titres, images, dimensions. */
  structure?: AnalysisStructure | null;
  site?: ScanSite;
  /** How the sign-in went, when one was asked for. */
  login?: { attempted: boolean; ok: boolean; reason?: string } | null;
  session?: { renewed: number; lost: boolean };
}

const hostOf = (target: string) => {
  try {
    return new URL(target).host;
  } catch {
    return "";
  }
};

/** The facts the model reads. Same shape as the scan page, kept short on purpose. */
function report(scan: GuidedScan): string {
  return [
    `Scan de ${scan.finalUrl} (HTTP ${scan.status}, ${Math.round(scan.bytes / 1024)} kB, ${scan.durationMs} ms).`,
    "",
    "Résumé par famille :",
    ...(scan.modules ?? []).map(
      (item) =>
        `- ${item.module.toUpperCase()}: ${item.verdict} — ${item.passed} pass, ${item.warnings} warn, ${item.failed} fail, ${item.skipped} skipped (score ${item.score}/100)`
    ),
    "",
    "Constats :",
    ...scan.findings.map(
      (item) =>
        `- [${item.module.toUpperCase()}][${item.status}] ${item.id}: ${item.observed} — ${item.why}`
    ),
    "",
    scan.clientRendered
      ? "Attention : la page est rendue côté client, donc les constats sur le contenu et la mise en page ne portent que sur le HTML initial."
      : "",
    ...(scan.site
      ? [
          "",
          `Exploration de site : ${scan.site.pages.filter((page) => page.measured).length} page(s) examinée(s) sur ${scan.site.pages.length + scan.site.skipped.length} découverte(s), ${scan.site.requests} requête(s).`,
          ...(scan.site.skipped.length > 0
            ? [
                "Adresses non examinées (ne pas conclure à leur sujet) :",
                ...scan.site.skipped.slice(0, 20).map((page) => `- ${page.url} — ${page.reason}`),
              ]
            : []),
          scan.site.truncated
            ? `Exploration arrêtée par la limite : ${scan.site.truncatedBy ?? "budget"}.`
            : "",
        ]
      : []),
  ].join("\n");
}

export function StartPage(): React.ReactElement {
  const session = useSession();
  const { locale } = useI18n();
  const fr = locale === "fr";
  // The onboarding hands its answer over in the URL: the address someone typed once is
  // not typed again on the scan screen.
  const [search] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const [url, setUrl] = useState(() => search.get("target") ?? "");
  /** `null` until the person chooses: the widest scan their plan includes. */
  const [chosen, setChosen] = useState<"page" | "site" | null>(null);
  const [entitled, setEntitled] = useState<boolean | null>(null);
  const choice = chosen ?? (entitled ? "site" : "page");
  /** Empty means every module. An address that names modules wins over the saved choice. */
  const [modules, setModules] = useState<AnyModule[]>(() =>
    search.has("modules") ? parseModules(search.get("modules")) : preferredModules()
  );
  const [invalid, setInvalid] = useState(false);
  /** A crawl asks the target for several pages: the budget is chosen, not guessed. */
  const [maxPages, setMaxPages] = useState(100);
  const [scan, setScan] = useState<GuidedScan | null>(null);
  const [preview, setPreview] = useState<ScanPreview | null>(null);
  const [auditId, setAuditId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | Error | null>(null);
  const [explanation, setExplanation] = useState<string | null>(null);
  const [explaining, setExplaining] = useState(false);
  const [explainError, setExplainError] = useState<string | null>(null);
  const controls = useControls(locale);
  /** The sign-in dialog: why it is open, and for which site. */
  const [signIn, setSignIn] = useState<{
    host: string;
    wall: LoginWall | null;
    refusal: string | null;
    /** Set when a running scan is waiting for this answer. */
    question?: ScanQuestion;
  } | null>(null);
  const [checking, setChecking] = useState(false);
  /** Sites the person chose to scan from the outside: they are not asked twice. */
  const publicOnly = useRef(new Set<string>());
  /**
   * La fenêtre d'analyse : ouverte au départ de la requête, fermée quand la personne le
   * décide. `respondedAt` est l'heure réelle de la réponse, pas une estimation.
   */
  const [steps, setSteps] = useState<ScanStep[]>([]);
  const [views, setViews] = useState<AnalysisView[]>([]);
  /** The steps of a site scan; `null` while a single page is scanned. */
  const [trail, setTrail] = useState<TrailEntry[] | null>(null);
  const [browser, setBrowser] = useState<boolean | null>(null);
  const [live, setLive] = useState<{
    target: string;
    startedAt: number;
    respondedAt: number | null;
  } | null>(null);

  const interpret = useCallback(
    async (result: GuidedScan) => {
      if (!session.workspaceId) return;
      setExplaining(true);
      setExplainError(null);
      setExplanation(null);
      try {
        const body = await apiFetch<{ message: string }>("/api/v1/ai/chat", {
          method: "POST",
          body: {
            workspaceId: session.workspaceId,
            effort: "balanced",
            // The question first, on a line of its own: it is what the history will show.
            // The report follows after a blank line, for the model only.
            message: `${scanQuestion(fr, result.finalUrl)}\n\n${report(result)}`,
          },
        });
        setExplanation(body.message);
      } catch (caught) {
        const apiError = caught as ApiError;
        setExplainError(
          apiError.code === "ai_not_configured"
            ? fr
              ? "Connectez un modèle d'IA pour lire ici un résumé de ce rapport."
              : "Connect an AI model to read a summary of this report here."
            : apiError.message || (fr ? "L'IA n'a pas répondu." : "The AI did not answer.")
        );
      } finally {
        setExplaining(false);
      }
    },
    [session.workspaceId, fr]
  );

  const plan = useCallback(async (): Promise<boolean> => {
    if (!session.workspaceId) return false;
    try {
      const body = await apiFetch<{ subscription: { entitled: boolean } }>(
        `/api/v1/billing?workspaceId=${session.workspaceId}`
      );
      setEntitled(body.subscription.entitled);
      return body.subscription.entitled;
    } catch {
      // Unknown is not "subscribed": the server decides when the scan is asked.
      return false;
    }
  }, [session.workspaceId]);
  useEffect(() => {
    void plan();
  }, [plan]);

  /** One read of the page, before anything is spent: does it ask for an account? */
  const findLogin = async (target: string): Promise<LoginWall | null> => {
    setChecking(true);
    try {
      const body = await apiFetch<{ login: LoginWall }>("/api/v1/audits/login-check", {
        method: "POST",
        body: { workspaceId: session.workspaceId, url: target },
        timeoutMs: 60_000,
      });
      return body.login.detected ? body.login : null;
    } catch {
      // The question is a help, never a gate: without an answer the scan runs as asked.
      return null;
    } finally {
      setChecking(false);
    }
  };

  /** Answer the scan that is waiting. Declining keeps the pages it has already read. */
  const reply = async (question: ScanQuestion, credentials: SiteCredentials | null) => {
    if (credentials === null) setSignIn(null);
    try {
      await answerScan(question, credentials);
    } catch (caught) {
      setSignIn(null);
      setError(caught as ApiError);
    }
  };

  /** One scan at a time: the state below arrives a render late, a second click does not. */
  const running = useRef(false);
  const run = async (credentials?: SiteCredentials) => {
    if (!session.workspaceId || busy || checking || running.current) return;
    running.current = true;
    try {
      await runOnce(credentials);
    } finally {
      running.current = false;
    }
  };
  const runOnce = async (credentials?: SiteCredentials) => {
    const target = normalizeTarget(url);
    if (!target) {
      setInvalid(true);
      document.getElementById("start-url")?.focus();
      return;
    }
    setInvalid(false);
    const host = hostOf(target);
    const included = entitled ?? (await plan());
    const scope = credentials ? "site" : (chosen ?? (included ? "site" : "page"));
    // A site scan reads the public pages first and asks by itself, at the sign-in page.
    const asks = scope === "site" && !publicOnly.current.has(host);
    if (!credentials && !asks && !publicOnly.current.has(host)) {
      const wall = await findLogin(target);
      if (wall) {
        setSignIn({ host, wall, refusal: null });
        return;
      }
    }
    setBusy(true);
    setError(null);
    setScan(null);
    setPreview(null);
    setAuditId(null);
    setExplanation(null);
    setExplainError(null);
    setLive({ target, startedAt: Date.now(), respondedAt: null });
    setSteps([]);
    setViews([]);
    setBrowser(null);
    /** The same trail, readable at once: a picture must find its step in the same tick. */
    let walked: TrailEntry[] = [];
    const walk = (next: TrailEntry[]) => {
      walked = next;
      setTrail(next);
    };
    setTrail(scope === "site" ? walked : null);
    /** The scan asked by itself: its questions already said what the site refused. */
    let answered = false;
    let gesture = { fr: "Ouvre la page", en: "Opens the page" };
    const respond = () =>
      setLive((current) =>
        // Une réponse déjà datée n'est pas redatée : c'est l'instant où elle est arrivée.
        current && current.respondedAt === null ? { ...current, respondedAt: Date.now() } : current
      );
    try {
      // Le flux, pas la réponse unique : chaque étape affichée dans la fenêtre est un
      // événement que le serveur a écrit après l'avoir atteinte.
      const body = await streamScan<GuidedScan & { id: string }, null, ScanPreview>(
        {
          workspaceId: session.workspaceId,
          url: target,
          ...(modules.length > 0 ? { modules } : {}),
          ...(scope === "site" ? { crawl: { maxPages } } : {}),
          ...(credentials?.cookie
            ? { headers: { cookie: credentials.cookie } }
            : credentials
              ? { login: credentials }
              : {}),
          ...(asks ? { askLogin: true } : {}),
        },
        {
          onQuestion: (question) => {
            answered = true;
            setSignIn({
              host,
              wall: question.login,
              refusal: question.refused
                ? fr
                  ? "Le site a refusé la connexion. Vérifiez l'identifiant, le mot de passe et la page de connexion."
                  : "The site refused the sign-in. Check the username, the password and the login page."
                : null,
              question,
            });
          },
          onQuestionClosed: (id) =>
            setSignIn((current) => (current?.question?.id === id ? null : current)),
          onStart: (start) => setBrowser(start.browser),
          onStep: (step) => {
            // Pages are checked while others are shown: only the one shown names a picture.
            if (step.status === "running" && step.id !== "measure") {
              gesture = { fr: step.label, en: step.en?.label ?? step.label };
            }
            setSteps((current) => {
              const index = current.findIndex((entry) => entry.id === step.id);
              if (index === -1) return [...current, step];
              return current.map((entry, position) => (position === index ? step : entry));
            });
          },
          onTrail: (entry) => walk(addToTrail(walked, entry)),
          onView: (view) => {
            // A gesture's picture belongs to the page the browser is using.
            const step = walked.find((entry) =>
              view.key
                ? entry.key === view.key
                : entry.kind === "page" && entry.status === "running"
            );
            const caption = view.key && step ? { fr: step.label, en: step.labelEn } : gesture;
            if (view.key) walk(pictureTaken(walked, view.key));
            setViews((current) =>
              [...current, { ...view, caption, ...(step ? { key: step.key } : {}) }].slice(-48)
            );
          },
        }
      );
      const refused = credentials !== undefined && !answered && body.audit.login?.ok === false;
      setSignIn(
        refused
          ? {
              host,
              wall: {
                detected: true,
                loginUrl: credentials.url,
                emailField: credentials.emailField ?? null,
                passwordField: credentials.passwordField ?? null,
              },
              refusal: fr
                ? "Le site a refusé la connexion. Vérifiez l'identifiant, le mot de passe et la page de connexion. Le rapport affiché ne porte que sur les pages publiques."
                : "The site refused the sign-in. Check the username, the password and the login page. The report on screen covers the public pages only.",
            }
          : null
      );
      setScan(body.audit);
      setPreview(body.preview ?? null);
      setAuditId(body.audit.id);
      respond();
      // The scan is now a run: every counter, module card and history on the other
      // screens reads it. Saying so here is what keeps them from showing yesterday.
      announceDataChanged({ reason: "scan.completed", auditId: body.audit.id });
      void interpret(body.audit);
    } catch (caught) {
      respond();
      setSignIn(null);
      setError(caught as ApiError);
    } finally {
      setBusy(false);
    }
  };

  // "Run the scan" pressed on another screen of the app. It travels in the navigation
  // state, never in the address: a link someone sends must not spend a scan by itself.
  const handedOver = useRef(false);
  const asked = (location.state as { run?: boolean } | null)?.run === true;
  // biome-ignore lint/correctness/useExhaustiveDependencies: one request, one scan
  useEffect(() => {
    if (!asked || handedOver.current || !session.workspaceId) return;
    handedOver.current = true;
    navigate(`${location.pathname}${location.search}`, { replace: true, state: null });
    void run();
  }, [asked, session.workspaceId]);

  const analysis = (
    <AnalysisWindow
      open={live !== null}
      target={live?.target ?? ""}
      startedAt={live?.startedAt ?? null}
      respondedAt={live?.respondedAt ?? null}
      steps={steps}
      views={views}
      trail={trail}
      browser={browser}
      facts={
        scan
          ? ({
              status: scan.status,
              bytes: scan.bytes,
              durationMs: scan.durationMs,
              title: scan.title ?? null,
              clientRendered: scan.clientRendered,
              renderedInBrowser: scan.renderedInBrowser,
              structure: scan.structure ?? null,
            } satisfies AnalysisFacts)
          : null
      }
      error={
        error
          ? fr
            ? "La requête a échoué. Le détail est dans la page."
            : "The request failed. The detail is in the page."
          : null
      }
      failures={scan ? countVerdicts(scan.findings).fail : null}
      fr={fr}
      onClose={() => setLive(null)}
    />
  );
  const site = scan?.site;

  return (
    <div className="app-page ws-start">
      <header className="app-page-head">
        <h1 className="app-page-title">{fr ? "Nouveau scan" : "New scan"}</h1>
        <p className="app-page-description">
          {fr
            ? "Donnez une adresse, choisissez quoi contrôler. Comptez jusqu'à une minute."
            : "Give an address, choose what to check. Allow up to a minute."}
        </p>
      </header>

      <form
        className="ws-panel ws-launch"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void run();
        }}
      >
        <div>
          <label className="ws-label" htmlFor="start-url">
            {fr ? "Adresse du site" : "Site address"}
          </label>
          <div className="ws-launch-row" data-invalid={invalid || undefined}>
            <Globe size={20} strokeWidth={1.75} aria-hidden="true" />
            <input
              id="start-url"
              type="text"
              inputMode="url"
              value={url}
              onChange={(event) => {
                setUrl(event.target.value);
                setInvalid(false);
              }}
              placeholder={fr ? "votresite.com" : "yoursite.com"}
              spellCheck={false}
              autoCapitalize="none"
              autoComplete="url"
              aria-invalid={invalid || undefined}
              aria-describedby={invalid ? "start-url-error" : undefined}
            />
            <button
              type="submit"
              className="app-btn app-btn-primary app-btn-lg"
              disabled={busy || checking}
              aria-busy={busy || checking || undefined}
            >
              {busy || checking ? (
                <Loader2 size={18} className="animate-spin" aria-hidden="true" />
              ) : null}
              {checking
                ? fr
                  ? "Lecture de l'accès"
                  : "Reading the access"
                : busy
                  ? fr
                    ? "Scan en cours"
                    : "Scanning"
                  : fr
                    ? "Lancer le scan"
                    : "Run the scan"}
            </button>
          </div>
          {invalid ? (
            <p id="start-url-error" className="ws-field-error" role="alert">
              {fr
                ? "Écrivez une adresse complète, par exemple votresite.com."
                : "Enter a full address, for example yoursite.com."}
            </p>
          ) : null}
          <p className="ws-hint">
            {fr
              ? "Analysez seulement un site que vous avez le droit de tester."
              : "Only scan a site you are allowed to test."}
          </p>
        </div>

        <ModulePicker value={modules} onChange={setModules} disabled={busy} />

        <div className="ws-launch-foot">
          <fieldset className="ws-segmented" disabled={busy}>
            <legend className="sr-only">{fr ? "Étendue du scan" : "Scan scope"}</legend>
            {(["page", "site"] as const).map((scope) => (
              <button
                key={scope}
                type="button"
                aria-pressed={choice === scope}
                onClick={() => setChosen(scope)}
              >
                {scope === "page"
                  ? fr
                    ? "Cette page"
                    : "This page"
                  : fr
                    ? "Tout le site"
                    : "The whole site"}
              </button>
            ))}
          </fieldset>
          {choice === "site" ? (
            <label className="ws-inline-field">
              {fr ? "Pages au maximum" : "Pages at most"}
              <input
                type="number"
                min={1}
                max={2000}
                value={maxPages}
                onChange={(event) =>
                  setMaxPages(Math.max(1, Math.min(2000, Number(event.target.value) || 1)))
                }
              />
            </label>
          ) : null}
          <p className="ws-muted">
            {choice === "site"
              ? fr
                ? entitled === false
                  ? "Réservé aux abonnements."
                  : "Chaque page est ouverte et contrôlée."
                : entitled === false
                  ? "For subscriptions."
                  : "Every page is opened and checked."
              : fr
                ? "Un navigateur utilise la page comme un visiteur. Rien n'est envoyé, payé ni supprimé."
                : "A browser uses the page like a visitor. Nothing is sent, paid or deleted."}
          </p>
          <button
            type="button"
            className="ws-link"
            disabled={busy || checking}
            onClick={() => {
              const target = normalizeTarget(url);
              if (!target) {
                setInvalid(true);
                document.getElementById("start-url")?.focus();
                return;
              }
              setSignIn({ host: hostOf(target), wall: null, refusal: null });
            }}
          >
            {fr ? "Se connecter au site" : "Sign in to the site"}
          </button>
        </div>
      </form>

      {error && paywallOffer(error) ? (
        <Paywall error={error} onDismiss={() => setError(null)} />
      ) : error ? (
        <ErrorState error={error} onRetry={() => void run()} />
      ) : null}

      <SiteLogin
        open={signIn !== null && (!busy || signIn.question !== undefined)}
        host={signIn?.host ?? ""}
        wall={signIn?.wall ?? null}
        refusal={signIn?.refusal ?? null}
        included={entitled === true}
        running={busy || signIn !== null}
        publicPages={signIn?.question?.publicPages}
        onSubmit={(credentials) =>
          signIn?.question ? void reply(signIn.question, credentials) : void run(credentials)
        }
        onPublic={() => {
          const host = signIn?.host;
          if (signIn?.question) {
            void reply(signIn.question, null);
            return;
          }
          setSignIn(null);
          if (!host) return;
          publicOnly.current.add(host);
          // After a refusal the public report is already on screen.
          if (!signIn?.refusal) void run();
        }}
        onClose={() => (signIn?.question ? void reply(signIn.question, null) : setSignIn(null))}
      />

      {analysis}

      {scan ? (
        <ScanReport
          scan={scan}
          controls={controls}
          locked={preview?.locked}
          actions={
            <>
              <button type="button" className="app-btn" onClick={() => void run()} disabled={busy}>
                <RotateCw size={16} aria-hidden="true" />
                {fr ? "Refaire ce scan" : "Run again"}
              </button>
              <button
                type="button"
                className="app-btn"
                onClick={() =>
                  openAssistant({
                    message: fr
                      ? `Que dois-je corriger en premier sur ${scan.finalUrl} ?`
                      : `What should I fix first on ${scan.finalUrl}?`,
                    label: new URL(scan.finalUrl).hostname,
                  })
                }
              >
                <MessageSquareText size={16} aria-hidden="true" />
                {fr ? "Demander à l'assistant" : "Ask the assistant"}
              </button>
            </>
          }
        >
          <div className="ws-report-side">
            <section className="ws-panel scan-ai">
              <h3>{fr ? "Le résumé de l'assistant" : "The assistant's summary"}</h3>
              {explaining ? (
                <p className="ws-thinking" role="status">
                  <span aria-hidden="true" />
                  <span aria-hidden="true" />
                  <span aria-hidden="true" />
                  {fr ? "Lecture du rapport" : "Reading the report"}
                </p>
              ) : null}
              {explanation ? <ScanMarkdown text={explanation} /> : null}
              {explainError ? (
                <>
                  <p className="ws-muted">{explainError}</p>
                  <Link to="/app/ai?connect=1" className="app-btn app-btn-sm">
                    {fr ? "Connecter un modèle" : "Connect a model"}
                  </Link>
                </>
              ) : null}
            </section>

            <section className="ws-panel">
              <h3>{fr ? "Garder ce rapport" : "Keep this report"}</h3>
              <ReportExport
                scan={{
                  ...scan,
                  modules: scan.modules ?? [],
                  scannedAt: scan.scannedAt ?? new Date().toISOString(),
                  site: scan.site
                    ? {
                        ...scan.site,
                        pages: scan.site.pages.map((page) => ({
                          ...page,
                          finalUrl: page.url,
                          title: page.title ?? null,
                          bytes: 0,
                          durationMs: 0,
                        })),
                        robots: null,
                        sitemap: null,
                        durationMs: 0,
                        findings: [],
                      }
                    : undefined,
                }}
                // The same `/api/v1/controls` answer: it carries the fixes the exports print.
                controls={controls as unknown as Record<string, ControlCopy>}
                fr={fr}
              />
            </section>

            <section className="ws-panel">
              <h3>{fr ? "Et ensuite" : "Next"}</h3>
              <ul className="ws-next">
                <li>
                  <Link to="/app/analyses">
                    {fr
                      ? "Retrouver ce rapport dans l'historique"
                      : "Find this report in the history"}
                    <ArrowRight size={16} aria-hidden="true" />
                  </Link>
                </li>
                <li>
                  <Link to="/app/projects">
                    {fr ? "Suivre ce site dans le temps" : "Track this site over time"}
                    <ArrowRight size={16} aria-hidden="true" />
                  </Link>
                </li>
                {auditId ? (
                  <li>
                    <Link to={`/app/scan?audit=${auditId}`}>
                      {fr ? "Voir le rapport complet" : "See the full report"}
                      <ArrowRight size={16} aria-hidden="true" />
                    </Link>
                  </li>
                ) : null}
              </ul>
            </section>
          </div>
        </ScanReport>
      ) : null}

      {site ? (
        <SitePages
          pages={site.pages}
          skipped={site.skipped}
          truncated={site.truncated}
          sessionLost={scan.session?.lost}
          controls={controls}
        />
      ) : null}
    </div>
  );
}
