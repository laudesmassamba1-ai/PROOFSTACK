import { Check, Copy, Loader2, MessageSquareText, RotateCw, ShieldAlert } from "lucide-react";
import type React from "react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link, Navigate, useSearchParams } from "react-router";
import { ScanMarkdown } from "../../components/app/ChatMarkdown.js";
import { ReportExport } from "../../components/app/ReportExport.js";
import { ScanReport } from "../../components/app/ScanReport.js";
import { SitePages } from "../../components/app/SitePages.js";
import { SiteResources } from "../../components/app/SiteResources.js";
import { SiteTree } from "../../components/app/SiteTree.js";
import { ErrorState, Loading } from "../../components/app/ui.js";
import { useI18n } from "../../i18n/index.js";
import { type ApiError, apiFetch } from "../../lib/api.js";
import { openAssistant } from "../../lib/assistant.js";
import { scanPath } from "../../lib/modules.js";
import { scanQuestion } from "../../lib/scanQuestion.js";
import { useSession } from "../../lib/session.js";
import { useControls } from "../../lib/useControls.js";

/**
 * One stored report, in full.
 *
 * It reads like the report shown right after a scan, because it is the same component. What
 * it adds is what only makes sense later: the follow-up of each point, the proof that the
 * site is yours, the AI reading and the exports. Starting a scan has its own screen.
 */

type ScanStatus = "PASS" | "WARN" | "FAIL" | "SKIPPED";

/**
 * A control's explanation, as the registry writes it.
 *
 * Fetched once per language from the public catalogue and indexed by `module:id`. Nothing
 * here is generated: when the catalogue cannot be reached, the finding keeps its observed
 * value and its one-line reason, and no text is invented to fill the gap.
 */
export interface ControlCopy {
  /** Registry id, present on the catalogue response; kept so the report can key it. */
  id?: string;
  /** Module the control belongs to; the report groups and names controls by it. */
  module?: string;
  title: string;
  objective: string;
  consequence: string;
  fix: string;
  verify: string;
  fixes: { stack: string; code: string }[];
  complexity: "low" | "medium" | "high";
  risk: "low" | "medium" | "high";
  /** What the scan reads to decide, and the shape it returns. */
  method?: string;
  result?: string;
  aliasOf?: string;
}

interface ScanFinding {
  module: "fail" | "clean" | "flow" | "world" | "exit" | "offense";
  id: string;
  status: ScanStatus;
  observed: string;
  why: string;
}

export interface ScanModuleSummary {
  module: "fail" | "clean" | "flow" | "world" | "exit" | "offense";
  passed: number;
  warnings: number;
  failed: number;
  skipped: number;
  score: number;
  verdict: "pass" | "warnings" | "fail" | "not_measured";
}

interface ScanResult {
  id?: string;
  projectId?: string | null;
  ownership?: "local" | "verified" | "unverified";
  redacted?: boolean;
  login?: { attempted: boolean; ok: boolean; status: number | null; reason?: string } | null;
  loginWall?: {
    detected: boolean;
    loginUrl: string | null;
    emailField: string | null;
    passwordField: string | null;
    reason: string | null;
  } | null;
  verification?: { tokenProvided: boolean; found: boolean; where: "meta" | "well-known" | null };
  url: string;
  finalUrl: string;
  title?: string | null;
  status: number;
  bytes: number;
  durationMs: number;
  scannedAt: string;
  findings: ScanFinding[];
  modules: ScanModuleSummary[];
  clientRendered: boolean;
  renderedInBrowser?: boolean;
  /** Present only when the run read the site, not just the address. */
  site?: ScanSite;
  scores?: { module: string; score: number; verdict: string; coverage: number }[];
  score?: { score: number; coverage: number; provisional: boolean };
}

interface ScanSite {
  pages: {
    url: string;
    finalUrl: string;
    status: number;
    title: string | null;
    bytes: number;
    durationMs: number;
    depth: number;
    measured: boolean;
    error: string | null;
    assets?: { kind: string; url: string }[];
  }[];
  skipped: { url: string; reason: string }[];
  robots: { found: boolean } | null;
  sitemap: { found: boolean } | null;
  truncated: boolean;
  truncatedBy: "pages" | "depth" | null;
  requests: number;
  durationMs: number;
  findings: {
    module: string;
    id: string;
    status: string;
    observed: string;
    why: string;
    pages: string[];
  }[];
}

type CorrectionState = "todo" | "in_progress" | "fixed" | "verify";

interface CorrectionItem extends ScanFinding {
  key: string;
  /** False when the finding disappeared from the latest scan of the project. */
  present: boolean;
  state: CorrectionState;
  note: string | null;
  updatedAt: string | null;
  /** The last time this one finding was re-checked against the live site. */
  verification: {
    at: string;
    status: string | null;
    observed: string | null;
    before: string | null;
    verdict: CorrectionVerdict | null;
  } | null;
}

type CorrectionVerdict = "fixed" | "still_present" | "worse" | "not_checked" | "inconclusive";

const VERDICT_COPY: Record<CorrectionVerdict, { fr: string; en: string; tone: string }> = {
  fixed: {
    fr: "Corrigé : le contrôle passe maintenant",
    en: "Fixed: the control passes now",
    tone: "text-success",
  },
  still_present: { fr: "Toujours présent", en: "Still present", tone: "text-danger" },
  worse: { fr: "Pire qu'avant", en: "Worse than before", tone: "text-danger" },
  not_checked: {
    fr: "Contrôle absent de cette lecture",
    en: "The control was not part of this reading",
    tone: "text-muted",
  },
  inconclusive: {
    fr: "Site illisible : rien n'est conclu",
    en: "Site unreachable: nothing concluded",
    tone: "text-muted",
  },
};

interface CorrectionsResponse {
  items: CorrectionItem[];
}

interface OwnershipProof {
  metaTag: string;
  wellKnownContent: string;
  wellKnownPath: string;
  instructions: string;
}

const CORRECTION_LABELS: Record<CorrectionState, { fr: string; en: string }> = {
  todo: { fr: "À traiter", en: "To fix" },
  in_progress: { fr: "En cours", en: "In progress" },
  fixed: { fr: "Corrigé", en: "Fixed" },
  verify: { fr: "À vérifier", en: "To verify" },
};

/** Older stored scans carry no module summaries: derive them from the findings
 * so an opened audit never crashes on a missing array. */
function moduleSummaries(scan: ScanResult): ScanModuleSummary[] {
  if (scan.modules?.length) return scan.modules;
  const order = ["world", "flow", "exit", "fail", "clean", "offense"] as const;
  return order
    .map((module) => {
      const items = scan.findings.filter((f) => f.module === module);
      if (items.length === 0) return null;
      const st = (f: ScanFinding): string => f.status.toLowerCase();
      const passed = items.filter((f) => st(f) === "pass").length;
      const warnings = items.filter((f) => st(f) === "warn").length;
      const failed = items.filter((f) => st(f) === "fail").length;
      const skipped = items.filter((f) => ["skipped", "pending"].includes(st(f))).length;
      const score = Math.round((passed / items.length) * 100);
      const verdict: ScanModuleSummary["verdict"] =
        failed > 0
          ? "fail"
          : warnings > 0
            ? "warnings"
            : skipped === items.length
              ? "not_measured"
              : "pass";
      return { module, passed, warnings, failed, skipped, score, verdict };
    })
    .filter((m): m is ScanModuleSummary => m !== null);
}

/** What the model reads: facts, counts, and what could not be measured. */
function reportForModel(scan: ScanResult): string {
  return [
    `Scan de ${scan.finalUrl} (HTTP ${scan.status}, ${Math.round(scan.bytes / 1024)} kB, ${scan.durationMs} ms).`,
    "",
    "Résumé par famille :",
    ...moduleSummaries(scan).map(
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
    scan.clientRendered && !scan.renderedInBrowser
      ? "Attention : la page est rendue côté client, donc les constats sur le contenu et la mise en page ne portent que sur le HTML initial."
      : "",
  ].join("\n");
}

const hostOf = (url: string) => url.replace(/^https?:\/\//, "").replace(/\/.*$/, "");

export function ScanPage(): React.ReactElement {
  const [params] = useSearchParams();
  const auditId = params.get("audit");
  // The old address of the scan form, still in bookmarks and messages.
  if (!auditId) return <Navigate to={scanPath(params.get("url") ?? "")} replace />;
  return (
    <StoredReport
      key={auditId}
      auditId={auditId}
      project={params.get("project")}
      explainNow={params.get("explain") === "1"}
    />
  );
}

function StoredReport({
  auditId,
  project,
  explainNow,
}: {
  auditId: string;
  project: string | null;
  explainNow: boolean;
}) {
  const { locale } = useI18n();
  const fr = locale === "fr";
  const { workspaceId } = useSession();
  const controls = useControls(locale);
  const [scan, setScan] = useState<ScanResult | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [projectId, setProjectId] = useState(project);
  const [corrections, setCorrections] = useState<Record<string, CorrectionItem>>({});
  const [followError, setFollowError] = useState<{ key: string; message: string } | null>(null);
  const [working, setWorking] = useState<string | null>(null);
  const [explanation, setExplanation] = useState<string | null>(null);
  const [explaining, setExplaining] = useState(false);
  const [explainError, setExplainError] = useState<string | null>(null);
  const explained = useRef(false);

  const load = useCallback(async () => {
    if (!workspaceId) return;
    setError(null);
    try {
      const body = await apiFetch<{ id: string; projectId: string | null; result: ScanResult }>(
        `/api/v1/audits/${encodeURIComponent(auditId)}?workspaceId=${workspaceId}`
      );
      setScan(body.result);
      setProjectId(body.projectId ?? project);
    } catch (caught) {
      setError(caught as ApiError);
    }
  }, [workspaceId, auditId, project]);
  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!workspaceId || !projectId) return;
    let alive = true;
    apiFetch<CorrectionsResponse>(
      `/api/v1/projects/${projectId}/corrections?workspaceId=${workspaceId}`
    )
      .then((body) => {
        if (!alive) return;
        setCorrections(
          Object.fromEntries(body.items.map((item) => [`${item.module}:${item.id}`, item]))
        );
      })
      // The follow-up is an addition to the report, never a reason to hide it.
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [workspaceId, projectId]);

  const follow = async (item: CorrectionItem, act: () => Promise<Partial<CorrectionItem>>) => {
    setWorking(item.key);
    setFollowError(null);
    try {
      const change = await act();
      setCorrections((current) => ({
        ...current,
        [`${item.module}:${item.id}`]: { ...item, ...change },
      }));
    } catch (caught) {
      setFollowError({
        key: item.key,
        message:
          (caught as ApiError).message ||
          (fr
            ? "Le suivi n'a pas répondu. Réessayez."
            : "The follow-up did not answer. Try again."),
      });
    } finally {
      setWorking(null);
    }
  };
  const pathOf = (item: CorrectionItem) =>
    `/api/v1/projects/${projectId}/corrections/${encodeURIComponent(item.key)}`;
  const setState = (item: CorrectionItem, state: CorrectionState) =>
    follow(item, async () => {
      await apiFetch(`${pathOf(item)}?workspaceId=${workspaceId}`, {
        method: "PATCH",
        body: { state },
      });
      return { state };
    });
  /** Reads this one point again on the live site: a fix counts once the site shows it. */
  const recheck = (item: CorrectionItem) =>
    follow(item, async () => {
      const result = await apiFetch<{
        verdict: CorrectionVerdict;
        after: { status: string; observed: string } | null;
        checkedAt: string;
      }>(`${pathOf(item)}/verify?workspaceId=${workspaceId}`, {
        method: "POST",
        timeoutMs: 30_000,
      });
      return {
        state: result.verdict === "fixed" ? "fixed" : item.state,
        verification: {
          at: result.checkedAt,
          status: result.after?.status ?? null,
          observed: result.after?.observed ?? null,
          before: item.observed,
          verdict: result.verdict,
        },
      };
    });

  const explain = useCallback(async () => {
    if (!workspaceId || !scan) return;
    setExplaining(true);
    setExplainError(null);
    try {
      const body = await apiFetch<{ message: string }>("/api/v1/ai/chat", {
        method: "POST",
        body: {
          workspaceId,
          effort: "balanced",
          // The question first, on its own line: it becomes the title of the conversation.
          message: `${scanQuestion(fr, scan.finalUrl)}\n\n${reportForModel(scan)}`,
        },
      });
      setExplanation(body.message);
    } catch (caught) {
      const failure = caught as ApiError;
      setExplainError(
        failure.code === "ai_not_configured"
          ? fr
            ? "Connectez un modèle d'IA pour lire ici un résumé de ce rapport."
            : "Connect an AI model to read a summary of this report here."
          : failure.message || (fr ? "L'IA n'a pas répondu." : "The AI did not answer.")
      );
    } finally {
      setExplaining(false);
    }
  }, [workspaceId, scan, fr]);

  // Asked once by the address, right after a scan. Opening an old report spends nothing.
  useEffect(() => {
    if (!explainNow || !scan || explained.current) return;
    explained.current = true;
    void explain();
  }, [explainNow, scan, explain]);

  if (error) {
    return (
      <div className="app-page">
        <ErrorState error={error} onRetry={() => void load()} />
      </div>
    );
  }
  if (!scan) {
    return (
      <div className="app-page">
        <Loading label={fr ? "Lecture du rapport" : "Reading the report"} />
      </div>
    );
  }

  const host = hostOf(scan.finalUrl);
  const read = new Date(scan.scannedAt).toLocaleString(fr ? "fr-FR" : "en-GB", {
    dateStyle: "long",
    timeStyle: "short",
  });

  return (
    <div className="app-page ws-stored-report">
      <h1 className="sr-only">{fr ? `Rapport de ${host}` : `Report on ${host}`}</h1>
      <ScanReport
        scan={scan}
        controls={controls}
        meta={
          fr
            ? `Lu le ${read}, réponse HTTP ${scan.status}.`
            : `Read on ${read}, HTTP ${scan.status}.`
        }
        actions={
          <>
            <Link className="app-btn" to={scanPath(scan.url)} state={{ run: true }}>
              <RotateCw size={16} aria-hidden="true" />
              {fr ? "Refaire ce scan" : "Run again"}
            </Link>
            <button
              type="button"
              className="app-btn"
              onClick={() =>
                openAssistant({
                  message: fr
                    ? `Que dois-je corriger en premier sur ${scan.finalUrl} ?`
                    : `What should I fix first on ${scan.finalUrl}?`,
                  label: host,
                })
              }
            >
              <MessageSquareText size={16} aria-hidden="true" />
              {fr ? "Demander à l'assistant" : "Ask the assistant"}
            </button>
          </>
        }
        detail={(point) => {
          const item = corrections[`${point.module}:${point.id}`];
          if (!item) return null;
          return (
            <FollowUp
              item={item}
              busy={working === item.key}
              failure={followError?.key === item.key ? followError.message : null}
              onState={(state) => void setState(item, state)}
              onRecheck={() => void recheck(item)}
            />
          );
        }}
      >
        <div className="ws-report-side">
          {scan.login?.ok === false ? (
            <section className="ws-panel" role="status">
              <h3>{fr ? "Connexion refusée par le site" : "Sign-in refused by the site"}</h3>
              <p className="ws-muted">
                {fr
                  ? "Ce rapport ne porte que sur les pages publiques. Refaites le scan avec un autre compte pour lire le reste."
                  : "This report covers the public pages only. Run the scan again with another account to read the rest."}
              </p>
            </section>
          ) : null}

          {scan.redacted ? <OwnershipPanel workspaceId={workspaceId} /> : null}

          <section className="ws-panel scan-ai">
            <h3>{fr ? "Le résumé de l'assistant" : "The assistant's summary"}</h3>
            {explaining ? (
              <p className="ws-thinking" role="status">
                <span aria-hidden="true" />
                <span aria-hidden="true" />
                <span aria-hidden="true" />
                {fr ? "Lecture du rapport" : "Reading the report"}
              </p>
            ) : explanation ? (
              <ScanMarkdown text={explanation} />
            ) : explainError ? (
              <>
                <p className="ws-muted">{explainError}</p>
                <Link to="/app/ai?connect=1" className="app-btn app-btn-sm">
                  {fr ? "Connecter un modèle" : "Connect a model"}
                </Link>
              </>
            ) : (
              <>
                <p className="ws-muted">
                  {fr
                    ? "Ce que le rapport veut dire pour ce site, et par quoi commencer."
                    : "What the report means for this site, and where to start."}
                </p>
                <button type="button" className="app-btn app-btn-sm" onClick={() => void explain()}>
                  {fr ? "Résumer ce rapport" : "Summarise this report"}
                </button>
              </>
            )}
          </section>

          <section className="ws-panel">
            <h3>{fr ? "Garder ce rapport" : "Keep this report"}</h3>
            <ReportExport
              scan={{ ...scan, modules: moduleSummaries(scan) }}
              // The same `/api/v1/controls` answer: it carries the fixes the exports print.
              controls={controls as unknown as Record<string, ControlCopy>}
              fr={fr}
            />
          </section>
        </div>
      </ScanReport>

      {scan.site ? (
        <>
          <SitePages
            pages={scan.site.pages}
            skipped={scan.site.skipped}
            truncated={scan.site.truncated}
            controls={controls}
          />
          <section className="ws-panel ws-stored-map">
            <SiteTree pages={scan.site.pages} fr={fr} />
            <SiteResources pages={scan.site.pages} fr={fr} />
          </section>
        </>
      ) : null}
    </div>
  );
}

/** Where one point stands, and a way to know whether the fix worked. */
function FollowUp({
  item,
  busy,
  failure,
  onState,
  onRecheck,
}: {
  item: CorrectionItem;
  busy: boolean;
  failure: string | null;
  onState: (state: CorrectionState) => void;
  onRecheck: () => void;
}) {
  const { locale } = useI18n();
  const fr = locale === "fr";
  const verdict = item.verification?.verdict;
  return (
    <div className="ws-follow">
      <label>
        {fr ? "Suivi" : "Follow-up"}
        <select
          className="app-input"
          value={item.state}
          disabled={busy}
          onChange={(event) => onState(event.target.value as CorrectionState)}
        >
          {(Object.keys(CORRECTION_LABELS) as CorrectionState[]).map((state) => (
            <option key={state} value={state}>
              {CORRECTION_LABELS[state][locale]}
            </option>
          ))}
        </select>
      </label>
      <button type="button" className="app-btn app-btn-sm" disabled={busy} onClick={onRecheck}>
        {busy ? (
          <Loader2 size={15} className="animate-spin" aria-hidden="true" />
        ) : (
          <RotateCw size={15} aria-hidden="true" />
        )}
        {fr ? "Vérifier sur le site" : "Check on the site"}
      </button>
      {verdict ? (
        <p className={VERDICT_COPY[verdict].tone} role="status">
          {VERDICT_COPY[verdict][locale]}
        </p>
      ) : null}
      {failure ? (
        <p className="text-danger" role="alert">
          {failure}
        </p>
      ) : null}
    </div>
  );
}

/** Exact locations are only shown to the owner of the site: this is how to prove it. */
function OwnershipPanel({ workspaceId }: { workspaceId: string | null }) {
  const { locale } = useI18n();
  const fr = locale === "fr";
  const [proof, setProof] = useState<OwnershipProof | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);

  const open = async () => {
    if (!workspaceId) return;
    setBusy(true);
    setFailed(false);
    try {
      setProof(
        await apiFetch<OwnershipProof>(
          `/api/v1/audits/verification-token?workspaceId=${workspaceId}`
        )
      );
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };
  const copy = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(value);
      window.setTimeout(() => setCopied(null), 1600);
    } catch {
      // Clipboard refused: the text stays selectable.
    }
  };
  const line = (value: string) => (
    <div className="ws-proof">
      <code>{value}</code>
      <button type="button" className="ws-icon" onClick={() => void copy(value)}>
        {copied === value ? (
          <Check size={16} aria-hidden="true" />
        ) : (
          <Copy size={16} aria-hidden="true" />
        )}
        <span className="sr-only" aria-live="polite">
          {copied === value ? (fr ? "Copié" : "Copied") : fr ? "Copier" : "Copy"}
        </span>
      </button>
    </div>
  );

  return (
    <section className="ws-panel">
      <h3>
        <ShieldAlert size={17} aria-hidden="true" />{" "}
        {fr ? "Emplacements masqués" : "Hidden locations"}
      </h3>
      <p className="ws-muted">
        {fr
          ? "Le rapport dit ce qui ne va pas, sans dire où : rien ne prouve encore que ce site est à vous."
          : "The report says what is wrong but not where: nothing proves yet that this site is yours."}
      </p>
      {proof ? (
        <>
          <p>
            {fr ? "Ajoutez cette balise à la page d'accueil :" : "Add this tag to the home page:"}
          </p>
          {line(proof.metaTag)}
          <p>
            {fr ? "Ou publiez ce texte à l'adresse " : "Or publish this text at "}
            <code>{proof.wellKnownPath}</code>
          </p>
          {line(proof.wellKnownContent)}
          <p className="ws-muted">
            {fr
              ? "Refaites ensuite le scan : les emplacements exacts apparaîtront."
              : "Then run the scan again: the exact locations will appear."}
          </p>
        </>
      ) : (
        <button
          type="button"
          className="app-btn app-btn-sm"
          disabled={busy}
          onClick={() => void open()}
        >
          {fr ? "Prouver que ce site est à moi" : "Prove this site is mine"}
        </button>
      )}
      {failed ? (
        <p className="text-danger" role="alert">
          {fr
            ? "Le jeton n'a pas pu être lu. Réessayez."
            : "The token could not be read. Try again."}
        </p>
      ) : null}
    </section>
  );
}
