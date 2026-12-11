import {
  AlertTriangle,
  ArrowRight,
  Check,
  Eye,
  Loader2,
  Minus,
  RefreshCw,
  ScanLine,
  X,
} from "lucide-react";
import type React from "react";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link, useSearchParams } from "react-router";
import { Paywall } from "../../components/app/Paywall.js";
import { ReportExport } from "../../components/app/ReportExport.js";
import { SiteResources } from "../../components/app/SiteResources.js";
import { SiteTree } from "../../components/app/SiteTree.js";
import { Card, ErrorState } from "../../components/app/ui.js";
import { useI18n } from "../../i18n/index.js";
import { PageHeader } from "../../layouts/AppLayout.js";
import { API_BASE, ApiError, apiFetch } from "../../lib/api.js";
import { groupCorrections } from "../../lib/correctionGroups.js";
import { paywallOffer } from "../../lib/paywall.js";
import { useSession } from "../../lib/session.js";

/**
 * Scanning a URL from the app.
 *
 * The six families, on one address, without configuration. FLOW is a page-level reading of
 * the journey (does an entry point exist, does it answer, how would it be paid) — not the
 * engine's full checkout walk, and the findings say so.
 *
 * "Interpréter avec l'IA" sends the report to the account's own model: the findings are
 * facts, but what they *mean for this site* is a judgement, and that is what the AI is for.
 * It is the same chat endpoint the AI page uses, so there is one place where a key lives.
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

interface ScanComparison {
  before: string;
  after: string;
  resolved: { key: string; module: string; id: string; status: string; observed: string }[];
  persisting: { key: string; module: string; id: string; status: string; observed: string }[];
  appeared: { key: string; module: string; id: string; status: string; observed: string }[];
  counts: { resolved: number; persisting: number; appeared: number };
}

interface CorrectionsResponse {
  auditId: string | null;
  scannedAt?: string;
  items: CorrectionItem[];
  comparison: ScanComparison | null;
}

const SCAN_STATUS_LABELS: Record<ScanStatus, { fr: string; en: string }> = {
  PASS: { fr: "Réussi", en: "Pass" },
  WARN: { fr: "Avert.", en: "Warn" },
  FAIL: { fr: "Échec", en: "Fail" },
  SKIPPED: { fr: "Ignoré", en: "Skipped" },
};

const SKIP_REASONS_FR: Record<string, string> = {
  "disallowed by robots.txt": "interdit par robots.txt",
  "excluded by pattern": "exclu par un motif",
  "page limit reached": "limite de pages atteinte",
};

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

interface ScanStep {
  id: string;
  label: string;
  status: "pending" | "running" | "done" | "failed";
  detail?: string;
}

/** What the server withheld from a free analysis. Results are never sent to the browser. */
interface ScanPreview {
  sharePercent: number;
  shownCount: number;
  totalCount: number;
  locked: { module: string; id: string }[];
}

type StreamMessage = {
  type?: string;
  id?: string;
  label?: string;
  status?: ScanStep["status"] | number;
  detail?: string;
  message?: string;
  code?: string;
  audit?: ScanResult & { id: string; projectId?: string | null };
  comparison?: ScanComparison | null;
  preview?: ScanPreview;
};

/**
 * The scan's real phases arrive as server-sent events.
 *
 * Each event is written by the server after the phase it names has started or finished,
 * so the list cannot advance on its own while the server is idle. A refused scan still
 * throws an ApiError with the server's exact code and message.
 */
async function streamScan(
  payload: unknown,
  onStep: (step: ScanStep) => void
): Promise<{
  audit: ScanResult & { id: string; projectId?: string | null };
  comparison: ScanComparison | null;
  preview: ScanPreview | null;
}> {
  // A site audit can measure up to 2000 pages. A fixed 60 s timer aborted a scan that was
  // still sending real progress, so the app reported a failure for work the server
  // completed. The server owns the scan budget; the browser only lets the user stop.
  const controller = new AbortController();
  const response = await fetch(`${API_BASE}/api/v1/audits/stream`, {
    method: "POST",
    headers: { accept: "text/event-stream", "content-type": "application/json" },
    credentials: "include",
    body: JSON.stringify(payload),
    signal: controller.signal,
  });
  if (!response.ok) {
    const text = await response.text();
    let parsed: { error?: { message?: string; code?: string } } | null = null;
    try {
      parsed = JSON.parse(text) as { error?: { message?: string; code?: string } };
    } catch {
      // A non-JSON refusal is still a refusal; the status is the reliable part.
    }
    throw new ApiError(
      parsed?.error?.message ?? `HTTP ${response.status}`,
      response.status,
      parsed?.error?.code ?? `http_${response.status}`
    );
  }
  if (!response.body) throw new ApiError("The scan stream is unavailable.", 502, "no_stream");

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let final: StreamMessage | null = null;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const chunks = buffer.split("\n\n");
    buffer = chunks.pop() ?? "";
    for (const chunk of chunks) {
      const line = chunk.split("\n").find((entry) => entry.startsWith("data:"));
      if (!line) continue;
      let message: StreamMessage;
      try {
        message = JSON.parse(line.slice(5).trim()) as StreamMessage;
      } catch {
        continue;
      }
      if (message.type === "step" && message.id && message.label) {
        onStep({
          id: message.id,
          label: message.label,
          status: typeof message.status === "string" ? message.status : "running",
          ...(message.detail ? { detail: message.detail } : {}),
        });
      } else if (message.type === "error") {
        throw new ApiError(
          message.message ?? "The scan could not run.",
          typeof message.status === "number" ? message.status : 502,
          message.code ?? "scan_failed"
        );
      } else if (message.type === "result" && message.audit) {
        final = message;
      }
    }
  }
  if (!final?.audit) {
    throw new ApiError("The scan stream ended without a result.", 502, "stream_incomplete");
  }
  return {
    audit: final.audit,
    comparison: final.comparison ?? null,
    preview: final.preview ?? null,
  };
}

interface AuditSummary {
  id: string;
  url: string;
  worstVerdict: string;
  failed: number;
  warnings: number;
  createdAt: string;
}

const MODULE_LABELS: Record<string, { fr: string; en: string }> = {
  fail: { fr: "Sécurité", en: "Security" },
  clean: { fr: "Interface", en: "Interface" },
  flow: { fr: "Parcours", en: "Journey" },
  world: { fr: "International", en: "Global" },
  exit: { fr: "Données", en: "Data" },
  offense: { fr: "Surface d'attaque", en: "Attack surface" },
};

const STATUS_STYLE: Record<ScanStatus, string> = {
  PASS: "is-pass",
  WARN: "is-warn",
  FAIL: "is-fail",
  SKIPPED: "is-skip",
};

function statusIcon(status: ScanStatus) {
  if (status === "PASS") return <Check size={12} aria-hidden />;
  if (status === "WARN") return <AlertTriangle size={12} aria-hidden />;
  if (status === "FAIL") return <X size={12} aria-hidden />;
  return <Eye size={12} aria-hidden />;
}

export function ScanPage(): React.ReactElement {
  const { locale } = useI18n();
  const fr = locale === "fr";
  const session = useSession();
  const [params] = useSearchParams();
  // Set by the project page: open that exact audit, and interpret it without another click.
  const requestedAudit = params.get("audit");
  const requestedProject = params.get("project");
  const wantsExplanation = params.get("explain") === "1";
  const explainedFor = useRef<string | null>(null);
  const [url, setUrl] = useState("https://");
  const [cookie, setCookie] = useState("");
  const [showAuth, setShowAuth] = useState(false);
  /** A dismissed login wall must not reopen on the next click for the same target. */
  const [dismissedWallFor, setDismissedWallFor] = useState<string | null>(null);
  /** A site usually offers an account, not a cookie jar: that is the default path. */
  const [authMode, setAuthMode] = useState<"account" | "cookie">("account");
  /** Read the site, not just the address. Off by default: it costs the target requests. */
  const [readSite, setReadSite] = useState(true);
  const [maxPages, setMaxPages] = useState(2000);
  /** Overrides for sites whose form cannot be read from the page. */
  const [loginEndpoint, setLoginEndpoint] = useState("");
  const [loginVerify, setLoginVerify] = useState("");
  const [loginUrl, setLoginUrl] = useState("");
  const [emailField, setEmailField] = useState("");
  const [passwordField, setPasswordField] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  /** Why the dialog opened: a detected wall, or the site refusing the credentials. */
  const [loginNotice, setLoginNotice] = useState<string | null>(null);
  const [showVerify, setShowVerify] = useState(false);
  const [verify, setVerify] = useState<{
    metaTag: string;
    wellKnownContent: string;
    wellKnownPath: string;
    instructions: string;
  } | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [scan, setScan] = useState<ScanResult | null>(null);
  const [preview, setPreview] = useState<ScanPreview | null>(null);
  const [auditId, setAuditId] = useState<string | null>(null);
  // A scan belongs to a project only when it was started from one. Tracking, comparison
  // and re-control are project features: a pasted URL has no baseline to compare to.
  const [scanProjectId, setScanProjectId] = useState<string | null>(requestedProject);
  const [corrections, setCorrections] = useState<CorrectionsResponse | null>(null);
  const [verifyingCorrection, setVerifyingCorrection] = useState<string | null>(null);
  const [correctionsError, setCorrectionsError] = useState<string | null>(null);
  const [savingCorrection, setSavingCorrection] = useState<string | null>(null);
  const [steps, setSteps] = useState<ScanStep[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | Error | null>(null);
  const [history, setHistory] = useState<AuditSummary[]>([]);
  const [controls, setControls] = useState<Record<string, ControlCopy>>({});
  const [explanation, setExplanation] = useState<string | null>(null);
  const [explaining, setExplaining] = useState(false);
  const [explainError, setExplainError] = useState<string | null>(null);

  const loadCorrections = useCallback(
    async (project: string | null = scanProjectId) => {
      if (!session.workspaceId || !project) {
        setCorrections(null);
        return;
      }
      try {
        const body = await apiFetch<CorrectionsResponse>(
          `/api/v1/projects/${project}/corrections?workspaceId=${session.workspaceId}`
        );
        setCorrections(body);
        setCorrectionsError(null);
      } catch (caught) {
        // The board is an addition to the report, never a reason to hide it.
        setCorrectionsError(
          (caught as ApiError).message || (fr ? "Suivi indisponible." : "Tracking unavailable.")
        );
      }
    },
    [session.workspaceId, scanProjectId, fr]
  );

  /**
   * Re-checks one finding against the live site, now.
   *
   * This is the loop the product was missing: a fix is only a fix once the site says so,
   * and waiting for the next full scan to learn one answer is a poor trade. The verdict is
   * shown as it came back, including "inconclusive" when the site could not be read.
   */
  const verifyCorrection = async (key: string) => {
    if (!session.workspaceId || !scanProjectId) return;
    setVerifyingCorrection(key);
    setCorrectionsError(null);
    try {
      const result = await apiFetch<{
        verdict: CorrectionVerdict;
        after: { status: string; observed: string } | null;
        checkedAt: string;
      }>(
        `/api/v1/projects/${scanProjectId}/corrections/${encodeURIComponent(key)}/verify?workspaceId=${session.workspaceId}`,
        { method: "POST", timeoutMs: 30_000 }
      );
      setCorrections((current) =>
        current
          ? {
              ...current,
              items: current.items.map((item) =>
                item.key === key
                  ? {
                      ...item,
                      // A proven fix is the one verdict that also moves the workflow.
                      state: result.verdict === "fixed" ? "fixed" : item.state,
                      verification: {
                        at: result.checkedAt,
                        status: result.after?.status ?? null,
                        observed: result.after?.observed ?? null,
                        before: item.observed,
                        verdict: result.verdict,
                      },
                    }
                  : item
              ),
            }
          : current
      );
    } catch (caught) {
      setCorrectionsError(
        (caught as ApiError).message || (fr ? "Vérification impossible." : "Verification failed.")
      );
    } finally {
      setVerifyingCorrection(null);
    }
  };

  const setCorrection = async (key: string, state: CorrectionState) => {
    if (!session.workspaceId || !scanProjectId) return;
    setSavingCorrection(key);
    setCorrectionsError(null);
    try {
      await apiFetch(
        `/api/v1/projects/${scanProjectId}/corrections/${encodeURIComponent(key)}?workspaceId=${session.workspaceId}`,
        { method: "PATCH", body: { state } }
      );
      setCorrections((current) =>
        current
          ? {
              ...current,
              items: current.items.map((item) =>
                item.key === key ? { ...item, state, updatedAt: new Date().toISOString() } : item
              ),
            }
          : current
      );
    } catch (caught) {
      setCorrectionsError(
        (caught as ApiError).message || (fr ? "État non enregistré." : "State not saved.")
      );
    } finally {
      setSavingCorrection(null);
    }
  };

  const loadHistory = useCallback(async () => {
    if (!session.workspaceId) return;
    try {
      const body = await apiFetch<{ items: AuditSummary[] }>(
        `/api/v1/audits?workspaceId=${session.workspaceId}&limit=10`
      );
      setHistory(body.items);
      return body.items;
    } catch {
      // History is a convenience; a failure here must not block scanning.
    }
  }, [session.workspaceId]);

  useEffect(() => {
    // The catalogue is the explanation. Revalidate it instead of trusting a day-old
    // HTTP copy: a deploy must not leave the app quoting yesterday's control text in a
    // PDF. A failure leaves the findings readable with their raw observation only.
    let cancelled = false;
    void apiFetch<{ items: (ControlCopy & { module: string; id: string })[] }>(
      `/api/v1/controls?locale=${locale}`,
      { cache: "no-cache" }
    )
      .then((body) => {
        if (cancelled) return;
        const index: Record<string, ControlCopy> = {};
        for (const item of body.items) {
          // Keep the module and id on the copy: the report keys by `module:id` and must
          // still explain a finding when the keys are read back from storage.
          index[`${item.module}:${item.id}`] = item as ControlCopy;
        }
        setControls(index);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [locale]);

  useEffect(() => {
    // Opening the page shows the last scan rather than an empty form: the result someone
    // came back for is usually the one they just took. A requested audit wins over it.
    void loadHistory().then((items) => {
      const target = requestedAudit ?? items?.[0]?.id;
      if (!target) return;
      void apiFetch<{ id: string; projectId: string | null; result: ScanResult }>(
        `/api/v1/audits/${target}?workspaceId=${session.workspaceId}`
      )
        .then((body) => {
          setScan(body.result);
          setAuditId(body.id);
          setUrl(body.result.url);
          const project = body.projectId ?? requestedProject;
          setScanProjectId(project ?? null);
          void loadCorrections(project ?? null);
        })
        .catch(() => undefined);
    });
  }, [loadHistory, session.workspaceId, requestedAudit, requestedProject, loadCorrections]);

  useEffect(() => {
    if (!showAuth) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setShowAuth(false);
      setLoginNotice(null);
      setPassword("");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [showAuth]);

  /**
   * One read, before any credential is asked: does this address put a password form in
   * front of the visitor? The answer comes from the server, which reads the real page.
   */
  const detectLogin = async (target: string) => {
    if (!session.workspaceId) return null;
    try {
      const body = await apiFetch<{
        login: {
          detected: boolean;
          loginUrl: string | null;
          emailField: string | null;
          passwordField: string | null;
          reason: string | null;
        };
      }>("/api/v1/audits/login-check", {
        method: "POST",
        body: { workspaceId: session.workspaceId, url: target },
        timeoutMs: 60_000,
      });
      return body.login;
    } catch {
      // Detection is an addition, never a gate: a failed probe lets the ordinary scan
      // run and report what it could actually see.
      return null;
    }
  };
  const run = async () => {
    if (!session.workspaceId || busy) return;
    const target = url.trim();
    if (!/^https?:\/\/\S+/i.test(target)) {
      setError(
        new Error(
          fr ? "Une adresse http(s) complète est nécessaire." : "A full http(s) address is needed."
        )
      );
      return;
    }
    let effectiveLoginUrl = loginUrl.trim();
    // Signing in is only useful if the scan then walks what the login unlocked: without
    // this, a manually-opened login panel would measure one page and call it a site.
    const hasSession =
      (authMode === "account" && Boolean(email.trim() && password)) ||
      (authMode === "cookie" && Boolean(cookie.trim()));
    const effectiveReadSite = readSite || hasSession;
    if (effectiveReadSite && !readSite) setReadSite(true);
    if (authMode === "account" && (email.trim() || password)) {
      if (!effectiveLoginUrl) {
        const wall = await detectLogin(target);
        if (wall?.loginUrl) {
          effectiveLoginUrl = wall.loginUrl;
          setLoginUrl(wall.loginUrl);
        }
      }
      if (!email.trim() || password.length === 0) {
        setError(
          new Error(
            fr
              ? "Identifiant (ou email) et mot de passe sont nécessaires."
              : "Username (or email) and password are needed."
          )
        );
        return;
      }
      if (!/^https?:\/\/\S+/i.test(effectiveLoginUrl)) {
        setError(
          new Error(
            fr
              ? "Donne l'adresse complète de la page de connexion du site."
              : "Give the full URL of the site's login page."
          )
        );
        return;
      }
    }
    // No credentials yet: read the target once and ask before spending a scan on a page
    // that will only show the login form. A detected wall also turns on the site crawl,
    // because the point of signing in is to reach what is behind it.
    if (authMode === "account" && !(email.trim() && password) && dismissedWallFor !== target) {
      setBusy(true);
      const wall = await detectLogin(target);
      setBusy(false);
      if (wall?.detected) {
        if (wall.loginUrl) setLoginUrl(wall.loginUrl);
        // The names the real form uses are worth keeping: an unusual field name is a
        // common reason a login is refused, and the advanced panel can now name it.
        if (wall.emailField) setEmailField(wall.emailField);
        if (wall.passwordField) setPasswordField(wall.passwordField);
        setReadSite(true);
        setLoginNotice(
          fr
            ? "Ce site protège une partie de son contenu derrière une connexion. Saisis l'identifiant (ou l'email) et le mot de passe de ton compte sur ce site : l'analyse se connectera, puis parcourra l'application derrière le formulaire."
            : "This site puts part of its content behind a login. Enter the username (or email) and password of your account on this site: the scan will sign in, then walk the application behind the form."
        );
        setShowAuth(true);
        return;
      }
    }
    setShowAuth(false);
    setBusy(true);
    setError(null);
    setScan(null);
    setPreview(null);
    setExplanation(null);
    setExplainError(null);
    setSteps([
      {
        id: "request",
        label: fr ? "Validation et quota" : "Validation and quota",
        status: "pending",
      },
      {
        id: "fetch",
        label: fr ? "Lecture de la page et analyse" : "Page read and analysis",
        status: "pending",
      },
      { id: "verdict", label: fr ? "Calcul du verdict" : "Verdict calculation", status: "pending" },
      {
        id: "save",
        label: fr ? "Enregistrement et comparaison" : "Storing and comparison",
        status: "pending",
      },
    ]);
    try {
      const body = await streamScan(
        {
          workspaceId: session.workspaceId,
          url: target,
          ...(scanProjectId ? { projectId: scanProjectId } : {}),
          ...(authMode === "cookie" && cookie.trim() ? { headers: { cookie: cookie.trim() } } : {}),
          ...(effectiveReadSite ? { crawl: { maxPages } } : {}),
          ...(authMode === "account" && email.trim() && password
            ? {
                login: {
                  url: effectiveLoginUrl,
                  email: email.trim(),
                  password,
                  ...(loginEndpoint.trim() ? { endpoint: loginEndpoint.trim() } : {}),
                  ...(loginVerify.trim() ? { verifyUrl: loginVerify.trim() } : {}),
                  ...(emailField.trim() ? { emailField: emailField.trim() } : {}),
                  ...(passwordField.trim() ? { passwordField: passwordField.trim() } : {}),
                },
              }
            : {}),
        },
        (step) =>
          setSteps((current) => {
            const index = current.findIndex((entry) => entry.id === step.id);
            if (index === -1) return [...current, step];
            return current.map((entry, position) => (position === index ? step : entry));
          })
      );
      setScan(body.audit);
      setPreview(body.preview ?? null);
      setAuditId(body.audit.id);
      const project = body.audit.projectId ?? scanProjectId;
      if (project) setScanProjectId(project);
      // The pre-flight probe can miss a wall a JavaScript application draws late. The
      // scan itself saw the form; ask now instead of presenting the public surface as
      // the whole application.
      let wallPrompted = false;
      if (!body.audit.login?.attempted && body.audit.loginWall?.detected) {
        wallPrompted = true;
        if (body.audit.loginWall.loginUrl) setLoginUrl(body.audit.loginWall.loginUrl);
        if (body.audit.loginWall.emailField) setEmailField(body.audit.loginWall.emailField);
        if (body.audit.loginWall.passwordField)
          setPasswordField(body.audit.loginWall.passwordField);
        setReadSite(true);
        setLoginNotice(
          fr
            ? "Cette page contient un formulaire de connexion. L'analyse n'a lu que la partie publique : saisis tes identifiants pour parcourir l'application derrière le formulaire."
            : "This page contains a login form. The scan read the public part only: enter your credentials to walk the application behind the form."
        );
        setShowAuth(true);
      }
      const login = body.audit.login;
      if (login?.ok === false) {
        // The scan ran, but only over the public surface. Say it and ask again instead of
        // presenting an incomplete report as the whole site.
        setLoginNotice(
          fr
            ? `La connexion a échoué : le site n'a montré que ses pages publiques.${login.reason ? ` Motif : ${login.reason}` : ""} Vérifie l'adresse de la page de connexion et les identifiants, puis réessaie.`
            : `Sign-in failed: the site only showed its public pages.${login.reason ? ` Reason: ${login.reason}` : ""} Check the login page URL and the credentials, then try again.`
        );
        setShowAuth(true);
      } else if (!wallPrompted) {
        // The password exists to be used once; a failed attempt keeps it so a typo can be
        // corrected without retyping the whole form.
        setPassword("");
        setShowAuth(false);
        setLoginNotice(null);
      }
      // The server already compared this scan to the previous one; reloading the board
      // shows the same comparison next to the four workflow states.
      await Promise.all([loadHistory(), loadCorrections(project)]);
    } catch (caught) {
      setError(caught as ApiError);
      setSteps((current) =>
        current.map((step) => (step.status === "running" ? { ...step, status: "failed" } : step))
      );
    } finally {
      setBusy(false);
    }
  };

  const openPast = async (id: string) => {
    if (!session.workspaceId) return;
    setBusy(true);
    setError(null);
    setExplanation(null);
    try {
      const body = await apiFetch<{ id: string; projectId: string | null; result: ScanResult }>(
        `/api/v1/audits/${id}?workspaceId=${session.workspaceId}`
      );
      setScan(body.result);
      setAuditId(body.id);
      const project = body.projectId ?? scanProjectId;
      if (project) setScanProjectId(project);
      await loadCorrections(project);
    } catch (caught) {
      setError(caught as ApiError);
    } finally {
      setBusy(false);
    }
  };

  /** The report the model reads: facts, counts, and what could not be measured. */
  const reportForModel = useCallback((): string => {
    if (!scan) return "";
    const moduleSummary = moduleSummaries(scan);
    const lines = [
      `Scan de ${scan.finalUrl} (HTTP ${scan.status}, ${Math.round(scan.bytes / 1024)} kB, ${scan.durationMs} ms).`,
      "",
      "Résumé par famille :",
      ...moduleSummary.map(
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
    ];
    return lines.join("\n");
  }, [scan]);

  const explain = useCallback(async () => {
    if (!session.workspaceId || !scan || explaining) return;
    setExplaining(true);
    setExplainError(null);
    setExplanation(null);
    try {
      const body = await apiFetch<{ message: string }>("/api/v1/ai/chat", {
        method: "POST",
        body: {
          workspaceId: session.workspaceId,
          effort: "balanced",
          message: fr
            ? `Voici le résultat brut d'un scan PROOFCORE. Interprète-le pour quelqu'un qui n'est pas expert : quels sont les trois problèmes les plus coûteux, pourquoi ils comptent pour ce site précis, et dans quel ordre les corriger. Sois concret, cite les constats par leur identifiant, et dis clairement ce que le scan n'a pas pu mesurer.\n\n${reportForModel()}`
            : `Here is the raw result of a PROOFCORE scan. Interpret it for someone who is not an expert: which three problems cost the most, why they matter for this site, and in what order to fix them. Be concrete, cite findings by their id, and state clearly what the scan could not measure.\n\n${reportForModel()}`,
        },
      });
      setExplanation(body.message);
    } catch (caught) {
      const apiError = caught as ApiError;
      setExplainError(
        apiError.code === "ai_not_configured"
          ? fr
            ? "Aucun fournisseur d'IA n'est connecté. Ajoute une clé dans la page IA, puis reviens ici."
            : "No AI provider is connected. Add a key on the AI page, then come back."
          : apiError.message || (fr ? "L'IA n'a pas répondu." : "The AI did not answer.")
      );
    } finally {
      setExplaining(false);
    }
  }, [session.workspaceId, scan, explaining, fr, reportForModel]);

  // The project page asks for the reading in the URL, so the user lands on it, not on a
  // button. The ref keeps a re-render from sending the same report twice.
  useEffect(() => {
    if (!wantsExplanation || !scan || !auditId) return;
    if (explainedFor.current === auditId) return;
    explainedFor.current = auditId;
    void explain();
  }, [wantsExplanation, scan, auditId, explain]);

  const loadVerification = async () => {
    if (!session.workspaceId) return;
    setShowVerify(true);
    if (verify) return;
    try {
      const body = await apiFetch<{
        metaTag: string;
        wellKnownContent: string;
        wellKnownPath: string;
        instructions: string;
      }>(`/api/v1/audits/verification-token?workspaceId=${session.workspaceId}`);
      setVerify(body);
    } catch (caught) {
      setError(caught as ApiError);
    }
  };

  const copy = async (value: string, key: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(key);
      window.setTimeout(() => setCopied((current) => (current === key ? null : current)), 1600);
    } catch {
      // Clipboard refused: the text stays selectable, which is enough.
    }
  };

  const grouped = (module: string) =>
    (scan?.findings ?? []).filter((item) => item.module === module);

  // A reading that needs no model: what is broken, how much, and what to touch first.
  // The AI card below adds judgement; this line still says something true without a key.
  const failing = (scan?.findings ?? []).filter((item) => item.status === "FAIL");
  const warning = (scan?.findings ?? []).filter((item) => item.status === "WARN");
  const plainSummary = !scan
    ? null
    : `${
        fr
          ? `${failing.length} problème${failing.length === 1 ? "" : "s"} bloquant${failing.length === 1 ? "" : "s"}, ${warning.length} avertissement${warning.length === 1 ? "" : "s"}.`
          : `${failing.length} blocking issue${failing.length === 1 ? "" : "s"}, ${warning.length} warning${warning.length === 1 ? "" : "s"}.`
      }${
        failing.length > 0
          ? ` ${fr ? "À corriger d'abord :" : "Fix first:"} ${failing
              .slice(0, 3)
              // The registry title is in the interface's language; the raw `why` is the
              // engine's English sentence and belongs inside the detail block, not here.
              .map((item) => `${controls[`${item.module}:${item.id}`]?.title ?? item.why}`)
              .join(" · ")}`
          : ""
      }`;

  // The board is read by cause: two rows that share a cause are one task to do.
  const correctionGroups = groupCorrections(corrections?.items ?? []);

  return (
    <div className="app-page">
      <PageHeader
        eyebrow={fr ? "SCAN / SANS CONFIGURATION" : "SCAN / NO SETUP"}
        title={fr ? "UNE ADRESSE, SIX MODULES." : "ONE ADDRESS, SIX MODULES."}
        description={
          fr
            ? "FAIL, CLEAN, FLOW, WORLD, EXIT et OFFENSE sur une adresse, sans configuration. Pour tester localhost, lance la même chose depuis le CLI : proofcore scan http://localhost:3000"
            : "FAIL, CLEAN, FLOW, WORLD, EXIT and OFFENSE on one address, with no setup. To test localhost, run the same thing from the CLI: proofcore scan http://localhost:3000"
        }
      />

      <Card className="scan-bar">
        <ScanLine size={17} aria-hidden className="scan-bar-icon" />
        <label className="sr-only" htmlFor="scan-url">
          {fr ? "Adresse à scanner" : "Address to scan"}
        </label>
        <input
          id="scan-url"
          type="url"
          value={url}
          onChange={(event) => setUrl(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") void run();
          }}
          placeholder="https://ton-site.com"
          className="app-input scan-input"
          spellCheck={false}
          autoComplete="off"
        />
        <label className="scan-crawl">
          <input
            type="checkbox"
            checked={readSite}
            onChange={(event) => setReadSite(event.target.checked)}
          />
          <span>{fr ? "Lire tout le site" : "Read the whole site"}</span>
          {readSite ? (
            <select
              value={maxPages}
              onChange={(event) => setMaxPages(Number(event.target.value))}
              aria-label={fr ? "Nombre de pages" : "Number of pages"}
              className="scan-crawl-pages"
            >
              {[10, 25, 50, 100, 200, 500, 1000, 2000].map((value) => (
                <option key={value} value={value}>
                  {value} {fr ? "pages" : "pages"}
                  {value === 2000 ? (fr ? " (maximum)" : " (maximum)") : ""}
                </option>
              ))}
            </select>
          ) : null}
        </label>
        <button
          type="button"
          className="app-btn app-btn-primary"
          onClick={() => void run()}
          disabled={busy}
        >
          {busy ? (
            <Loader2 size={14} className="animate-spin" aria-hidden />
          ) : (
            <ScanLine size={14} aria-hidden />
          )}
          {fr ? "Scanner" : "Scan"}
        </button>
        <button
          type="button"
          className="app-btn app-btn-sm"
          onClick={() => {
            setDismissedWallFor(null);
            setShowAuth((value) => !value);
          }}
          aria-expanded={showAuth}
        >
          {fr ? "Page protégée" : "Page behind a login"}
        </button>
      </Card>

      {showAuth
        ? createPortal(
            // biome-ignore lint/a11y/noStaticElementInteractions: the backdrop only dismisses the dialog; the dialog itself is a labelled modal and Escape works too.
            <div
              className="scan-auth-backdrop"
              role="presentation"
              onMouseDown={(event) => {
                if (event.target !== event.currentTarget) return;
                setShowAuth(false);
                setLoginNotice(null);
                setPassword("");
              }}
            >
              <div
                className="scan-auth-dialog"
                role="dialog"
                aria-modal="true"
                aria-labelledby="scan-auth-title"
              >
                <Card className="scan-auth">
                  <div className="scan-auth-head">
                    <div>
                      <h2 id="scan-auth-title">
                        {fr ? "Connexion au site" : "Sign in to the site"}
                      </h2>
                      <p>
                        {fr
                          ? "L'analyse utilise ces identifiants une seule fois, pour lire ce qui se trouve derrière le formulaire. Ils ne sont pas enregistrés."
                          : "The scan uses these credentials once, to read what is behind the form. They are not stored."}
                      </p>
                    </div>
                    <button
                      type="button"
                      className="scan-auth-close"
                      aria-label={fr ? "Fermer" : "Close"}
                      onClick={() => {
                        setDismissedWallFor(url.trim());
                        setShowAuth(false);
                        setLoginNotice(null);
                        setPassword("");
                      }}
                    >
                      <X size={16} aria-hidden />
                    </button>
                  </div>
                  {loginNotice ? (
                    <p className="scan-auth-notice" role="status">
                      <AlertTriangle size={14} aria-hidden />
                      <span>{loginNotice}</span>
                    </p>
                  ) : null}
                  <div
                    className="scan-auth-modes"
                    role="tablist"
                    aria-label={fr ? "Méthode de connexion" : "Sign-in method"}
                  >
                    <button
                      type="button"
                      role="tab"
                      aria-selected={authMode === "account"}
                      className={authMode === "account" ? "is-active" : ""}
                      onClick={() => setAuthMode("account")}
                    >
                      {fr ? "Compte du site" : "Site account"}
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={authMode === "cookie"}
                      className={authMode === "cookie" ? "is-active" : ""}
                      onClick={() => setAuthMode("cookie")}
                    >
                      Cookie
                    </button>
                  </div>

                  {authMode === "account" ? (
                    <div className="scan-auth-grid">
                      <p className="scan-auth-hint">
                        {fr
                          ? "Crée de préférence un compte dédié à l'audit sur le site, avec un rôle de lecture. L'app s'en sert pour voir les pages derrière le login, puis oublie tout : rien n'est stocké."
                          : "Preferably create an account dedicated to the audit on the site, with a read-only role. The app uses it to see the pages behind the login, then forgets it: nothing is stored."}
                      </p>
                      <label className="scan-field">
                        <span>{fr ? "Page de connexion" : "Login page"}</span>
                        <input
                          type="url"
                          value={loginUrl}
                          onChange={(event) => setLoginUrl(event.target.value)}
                          placeholder="https://ton-site.com/login"
                          className="app-input"
                          spellCheck={false}
                          autoComplete="off"
                        />
                      </label>
                      <label className="scan-field">
                        <span>
                          {fr ? "Email ou identifiant du compte" : "Account email or username"}
                        </span>
                        <input
                          type="text"
                          value={email}
                          onChange={(event) => setEmail(event.target.value)}
                          placeholder={
                            fr
                              ? "audit@ton-site.com ou mon-identifiant"
                              : "audit@site.com or my-username"
                          }
                          className="app-input"
                          spellCheck={false}
                          autoComplete="off"
                          autoCapitalize="none"
                        />
                      </label>
                      <label className="scan-field">
                        <span>{fr ? "Mot de passe" : "Password"}</span>
                        <input
                          type="password"
                          value={password}
                          onChange={(event) => setPassword(event.target.value)}
                          className="app-input"
                          autoComplete="off"
                        />
                      </label>
                      <details className="scan-auth-advanced">
                        <summary>
                          {fr
                            ? "Le site ne suit pas le standard ? (formulaire en JavaScript, autre domaine)"
                            : "The site does not follow the standard? (JavaScript form, other domain)"}
                        </summary>
                        <p className="scan-auth-hint">
                          {fr
                            ? "Le scan lit la page, trouve le formulaire, son action et son jeton anti-CSRF, puis vérifie la session sur une page qui l'exige. Renseigne ces deux champs seulement si l'une de ces étapes échoue : la raison exacte est alors affichée."
                            : "The scan reads the page, finds the form, its action and its anti-CSRF token, then proves the session on a page that requires it. Fill these two fields only if one of those steps fails: the exact reason is then shown."}
                        </p>
                        <label className="scan-field">
                          <span>
                            {fr
                              ? "URL de soumission (si différente)"
                              : "Submission URL (if different)"}
                          </span>
                          <input
                            type="url"
                            value={loginEndpoint}
                            onChange={(event) => setLoginEndpoint(event.target.value)}
                            placeholder="https://ton-site.com/api/auth/sign-in"
                            className="app-input"
                            spellCheck={false}
                            autoComplete="off"
                          />
                        </label>
                        <label className="scan-field">
                          <span>
                            {fr
                              ? "Page qui exige la session (preuve du login)"
                              : "Page that requires the session (proof of login)"}
                          </span>
                          <input
                            type="url"
                            value={loginVerify}
                            onChange={(event) => setLoginVerify(event.target.value)}
                            placeholder="https://ton-site.com/dashboard"
                            className="app-input"
                            spellCheck={false}
                            autoComplete="off"
                          />
                        </label>
                        <label className="scan-field">
                          <span>
                            {fr
                              ? "Nom du champ identifiant (si le formulaire est inhabituel)"
                              : "Identifier field name (if the form is unusual)"}
                          </span>
                          <input
                            type="text"
                            value={emailField}
                            onChange={(event) => setEmailField(event.target.value)}
                            placeholder="username"
                            className="app-input"
                            spellCheck={false}
                            autoComplete="off"
                          />
                        </label>
                        <label className="scan-field">
                          <span>{fr ? "Nom du champ mot de passe" : "Password field name"}</span>
                          <input
                            type="text"
                            value={passwordField}
                            onChange={(event) => setPasswordField(event.target.value)}
                            placeholder="password"
                            className="app-input"
                            spellCheck={false}
                            autoComplete="off"
                          />
                        </label>
                      </details>
                    </div>
                  ) : (
                    <div className="scan-auth-grid">
                      <p className="scan-auth-hint">
                        {fr
                          ? "Colle l'en-tête Cookie de ton navigateur. Il sert à la requête, n'est pas stocké et n'apparaît pas dans l'historique."
                          : "Paste your browser's Cookie header. It is used for the request, not stored, and not shown in history."}
                      </p>
                      <label className="scan-field">
                        <span>{fr ? "Cookie de session" : "Session cookie"}</span>
                        <input
                          type="text"
                          value={cookie}
                          onChange={(event) => setCookie(event.target.value)}
                          placeholder="session=…; other=…"
                          className="app-input"
                          spellCheck={false}
                          autoComplete="off"
                        />
                      </label>
                    </div>
                  )}
                  <div className="scan-auth-actions">
                    <button
                      type="button"
                      className="app-btn app-btn-primary"
                      onClick={() => void run()}
                      disabled={busy}
                    >
                      {busy ? (
                        <Loader2 size={14} className="animate-spin" aria-hidden />
                      ) : (
                        <ScanLine size={14} aria-hidden />
                      )}
                      {authMode === "account"
                        ? fr
                          ? "Se connecter et analyser"
                          : "Sign in and scan"
                        : fr
                          ? "Utiliser ce cookie et analyser"
                          : "Use this cookie and scan"}
                    </button>
                    <button
                      type="button"
                      className="app-btn app-btn-sm"
                      onClick={() => {
                        setDismissedWallFor(url.trim());
                        setShowAuth(false);
                        setLoginNotice(null);
                        setPassword("");
                      }}
                    >
                      {fr ? "Annuler" : "Cancel"}
                    </button>
                  </div>
                </Card>
              </div>
            </div>,
            document.body
          )
        : null}

      {!scan && steps.length === 0 ? (
        <Card className="scan-preview">
          <p className="scan-preview-head">
            {fr ? "CE QUE L'ADRESSE VA SUBIR" : "WHAT THE ADDRESS GOES THROUGH"}
          </p>
          <ul className="scan-preview-grid">
            {[
              {
                id: "fail",
                note: fr ? "entêtes, cookies, CSP, exposition" : "headers, cookies, CSP, exposure",
              },
              {
                id: "clean",
                note: fr
                  ? "titres, contrastes, labels, poids"
                  : "headings, contrast, labels, weight",
              },
              {
                id: "flow",
                note: fr ? "parcours critique, bouton à bouton" : "critical journey, end to end",
              },
              {
                id: "world",
                note: fr ? "noms, montants, dates, locales" : "names, amounts, dates, locales",
              },
              {
                id: "exit",
                note: fr ? "export, aller-retour, intégrité" : "export, round-trip, integrity",
              },
            ].map((module) => (
              <li key={module.id} className="scan-preview-item">
                <span className="scan-preview-id">{module.id.toUpperCase()}</span>
                <span className="scan-preview-name">
                  {MODULE_LABELS[module.id]?.[fr ? "fr" : "en"]}
                </span>
                <span className="scan-preview-note">{module.note}</span>
              </li>
            ))}
          </ul>
          <p className="scan-preview-foot">
            {fr
              ? "Chaque lecture produit un constat nommé, avec ce qui a été observé et pourquoi. Rien n'est simulé."
              : "Each pass produces a named finding with what was observed and why. Nothing is simulated."}
          </p>
        </Card>
      ) : null}

      {error && paywallOffer(error) ? (
        <Paywall error={error} onDismiss={() => setError(null)} />
      ) : error ? (
        <ErrorState error={error} onRetry={() => void run()} />
      ) : null}

      {steps.length > 0 ? (
        <Card className="scan-progress-card">
          <p className="scan-findings-head">
            {fr ? "DÉROULÉ RÉEL" : "REAL RUN"}{" "}
            <span>
              {fr ? "écrit par le serveur, pas animé" : "written by the server, not animated"}
            </span>
          </p>
          <ol className="scan-progress-list">
            {steps.map((step) => (
              <li key={step.id} className={`scan-progress-step is-${step.status}`}>
                <span className="scan-progress-mark" aria-hidden>
                  {step.status === "done" ? (
                    <Check size={12} />
                  ) : step.status === "failed" ? (
                    <X size={12} />
                  ) : step.status === "running" ? (
                    <Loader2 size={12} className="animate-spin" />
                  ) : (
                    <span className="scan-progress-dot" />
                  )}
                </span>
                <span className="scan-progress-label">{step.label}</span>
                {step.detail ? <span className="scan-progress-detail">{step.detail}</span> : null}
              </li>
            ))}
          </ol>
        </Card>
      ) : null}

      {scan && preview ? (
        <Card className="scan-paywall">
          <p className="app-eyebrow">{fr ? "ANALYSE GRATUITE" : "FREE ANALYSIS"}</p>
          <h2 className="scan-paywall-title">
            {preview.shownCount} / {preview.totalCount} {fr ? "tests visibles" : "tests visible"} —{" "}
            {preview.sharePercent} %
          </h2>
          <p className="scan-paywall-body">
            {fr
              ? "Les autres résultats n'ont jamais quitté le serveur : ils ne sont ni stockés ni affichés. Un abonnement débloque l'analyse complète et toutes les fonctionnalités."
              : "The other results never left the server: they are neither stored nor displayed. A subscription unlocks the full analysis and every feature."}
          </p>
          {preview.locked.length > 0 ? (
            <details className="scan-paywall-locked">
              <summary>
                {preview.locked.length} {fr ? "tests restants" : "remaining tests"}
              </summary>
              <ul>
                {preview.locked.slice(0, 40).map((item) => (
                  <li key={`${item.module}:${item.id}`}>
                    <code>{item.module.toUpperCase()}</code> {item.id}
                  </li>
                ))}
              </ul>
              {preview.locked.length > 40 ? <p>+ {preview.locked.length - 40} …</p> : null}
            </details>
          ) : null}
          <Link to="/app/billing" className="app-btn app-btn-primary">
            {fr ? "Voir les offres" : "See plans"} <ArrowRight size={14} />
          </Link>
        </Card>
      ) : null}

      {scan ? (
        <>
          <div className="scan-verdict-row">
            <div>
              <p className="app-eyebrow">{new URL(scan.finalUrl).host}</p>
              <p className="scan-meta">
                HTTP {scan.status} · {Math.round(scan.bytes / 1024)} kB · {scan.durationMs} ms ·{" "}
                {scan.findings.length} {fr ? "constats" : "findings"}
              </p>
            </div>
            <span className={`scan-ownership is-${scan.ownership ?? "unverified"}`}>
              {scan.ownership === "local"
                ? fr
                  ? "Local"
                  : "Local"
                : scan.ownership === "verified"
                  ? fr
                    ? "Propriétaire vérifié"
                    : "Verified owner"
                  : fr
                    ? "Site distant non vérifié"
                    : "Remote, unverified"}
            </span>
            <button
              type="button"
              className="app-btn app-btn-primary"
              onClick={() => void explain()}
              disabled={explaining}
            >
              {explaining ? <Loader2 size={13} className="animate-spin" aria-hidden /> : null}
              {fr ? "Interpréter avec l'IA" : "Interpret with AI"}
            </button>
          </div>

          <ReportExport scan={scan} controls={controls} fr={fr} />

          {scan.login?.ok === false ? (
            <p className="scan-notice">
              <AlertTriangle size={13} aria-hidden />
              {fr
                ? `Le site a refusé les identifiants : le scan n'a vu que les pages publiques.${scan.login.reason ? ` Motif : ${scan.login.reason}` : ""}`
                : `The site refused the credentials, so the scan only saw public pages.${scan.login.reason ? ` Reason: ${scan.login.reason}` : ""}`}
            </p>
          ) : null}

          {scan.redacted ? (
            <div className="scan-ownership-gate">
              <p className="scan-ownership-title">
                <Eye size={13} aria-hidden />
                {fr ? "Failles réelles, emplacements masqués" : "Real weaknesses, hidden locations"}
              </p>
              <p>
                {fr
                  ? "Ce site n'est pas prouvé comme le tien : le scan dit ce qui ne va pas, pas où exactement. C'est ce qui empêche l'outil de servir de carte à un attaquant."
                  : "This site is not proven to be yours: the scan says what is wrong, not exactly where. That is what stops the tool from becoming a map for an attacker."}
              </p>
              <button
                type="button"
                className="app-btn app-btn-sm"
                onClick={() => void loadVerification()}
              >
                {fr ? "Prouver que ce site est le mien" : "Prove this site is mine"}
              </button>
              {showVerify ? (
                verify ? (
                  <div className="scan-verify">
                    <p className="scan-auth-hint">{verify.instructions}</p>
                    <div className="scan-verify-row">
                      <code>{verify.metaTag}</code>
                      <button
                        type="button"
                        className="app-btn app-btn-sm"
                        onClick={() => void copy(verify.metaTag, "meta")}
                      >
                        {copied === "meta" ? (
                          <Check size={13} aria-hidden />
                        ) : (
                          <Eye size={13} aria-hidden />
                        )}
                        {fr ? "Copier la balise" : "Copy the tag"}
                      </button>
                    </div>
                    <div className="scan-verify-row">
                      <code>{verify.wellKnownPath}</code>
                      <code>{verify.wellKnownContent}</code>
                      <button
                        type="button"
                        className="app-btn app-btn-sm"
                        onClick={() => void copy(verify.wellKnownContent, "file")}
                      >
                        {copied === "file" ? (
                          <Check size={13} aria-hidden />
                        ) : (
                          <Eye size={13} aria-hidden />
                        )}
                        {fr ? "Copier le contenu" : "Copy the content"}
                      </button>
                    </div>
                    <p className="scan-auth-hint">
                      {fr
                        ? "Publie l'un des deux, puis relance le scan : les emplacements exacts apparaîtront."
                        : "Publish either one, then re-run the scan: the exact locations will appear."}
                    </p>
                  </div>
                ) : (
                  <p className="scan-auth-hint">
                    {fr ? "Chargement du jeton…" : "Loading the token…"}
                  </p>
                )
              ) : null}
            </div>
          ) : null}

          {scan.clientRendered && !scan.renderedInBrowser ? (
            <p className="scan-notice">
              <Eye size={13} aria-hidden />
              {fr
                ? "Cette page se dessine dans le navigateur : les constats sur le contenu ne portent que sur le HTML initial."
                : "This page draws itself in the browser: content findings only cover the initial HTML."}
            </p>
          ) : null}

          <div className="scan-modules">
            {moduleSummaries(scan).map((item) => (
              <div key={item.module} className={`scan-module is-${item.verdict}`}>
                <span className="scan-module-name">{item.module.toUpperCase()}</span>
                <span className="scan-module-label">
                  {MODULE_LABELS[item.module]?.[fr ? "fr" : "en"]}
                </span>
                <span className="scan-module-score">
                  {item.verdict === "not_measured" ? "—" : `${item.score}`}
                </span>
                <span className="scan-module-counts">
                  {item.passed} · {item.warnings} · {item.failed} · {item.skipped}
                </span>
              </div>
            ))}
          </div>

          {plainSummary ? (
            <p className="scan-notice">
              <ScanLine size={13} aria-hidden />
              {plainSummary}
            </p>
          ) : null}

          {scan.site ? (
            <Card className="scan-site">
              <div className="scan-site-head">
                <div>
                  <p className="scan-findings-head">
                    {fr ? "LE SITE, PAS SEULEMENT L'ADRESSE" : "THE SITE, NOT JUST THE ADDRESS"}{" "}
                    <span>
                      {fr
                        ? `${scan.site.pages.filter((page) => page.measured).length} page(s) mesurée(s) sur ${scan.site.pages.length} lue(s) · ${scan.site.requests} requête(s)`
                        : `${scan.site.pages.filter((page) => page.measured).length} page(s) measured of ${scan.site.pages.length} read · ${scan.site.requests} request(s)`}
                    </span>
                  </p>
                  {scan.score ? (
                    <p className="scan-site-score">
                      <strong>{scan.score.score}</strong>
                      <span>/100</span>
                      <span className="scan-site-coverage">
                        {fr ? "couverture des contrôles" : "control coverage"}{" "}
                        {Math.round(scan.score.coverage * 100)} %
                        {scan.score.provisional ? (fr ? " · provisoire" : " · provisional") : ""}
                      </span>
                    </p>
                  ) : null}
                  {scan.score ? (
                    <p className="scan-auth-hint">
                      {fr
                        ? "Note = borne basse de Wilson sur le taux de réussite pondéré par le risque de chaque contrôle, × la couverture des contrôles (mesurés / applicables). Le nombre de pages lues est indiqué séparément. Recalculable à la main."
                        : "Score = Wilson lower bound on the risk-weighted pass rate, × control coverage (measured / applicable). Pages read are reported separately. Recomputable by hand."}
                    </p>
                  ) : null}
                </div>
              </div>

              {scan.site.truncated ? (
                <p className="scan-notice">
                  <AlertTriangle size={13} aria-hidden />
                  {fr
                    ? `Lecture interrompue par la limite de ${
                        scan.site.truncatedBy === "depth" ? "profondeur" : "pages"
                      } : ce rapport ne couvre qu'une partie du site, et la note le dit.`
                    : `Reading stopped at the ${
                        scan.site.truncatedBy ?? "page"
                      } limit: this report covers part of the site, and the score says so.`}
                </p>
              ) : null}

              <ul className="scan-site-pages">
                {scan.site.pages.slice(0, 12).map((page) => (
                  <li key={page.url} className="scan-site-page">
                    <span
                      className={`scan-site-status is-${page.measured ? "ok" : "skip"}`}
                      aria-hidden
                    >
                      {page.measured ? <Check size={11} /> : <Minus size={11} />}
                    </span>
                    <span className="scan-site-path">{new URL(page.url).pathname}</span>
                    <span className="scan-site-page-meta">
                      {page.status} · {Math.round(page.bytes / 1024)} kB · {page.durationMs} ms
                      {page.title ? ` · ${page.title.slice(0, 48)}` : ""}
                    </span>
                  </li>
                ))}
                {scan.site.pages.length > 12 ? (
                  <li className="scan-site-page">
                    <span className="scan-site-path">
                      {fr
                        ? `+ ${scan.site.pages.length - 12} autre(s)`
                        : `+ ${scan.site.pages.length - 12} more`}
                    </span>
                  </li>
                ) : null}
              </ul>

              <SiteTree pages={scan.site.pages} fr={fr} />
              <SiteResources pages={scan.site.pages} fr={fr} />

              {scan.site.skipped.length > 0 ? (
                <details className="scan-site-skipped">
                  <summary>
                    {fr
                      ? `${scan.site.skipped.length} adresse(s) volontairement non suivie(s)`
                      : `${scan.site.skipped.length} address(es) deliberately not followed`}
                  </summary>
                  <ul>
                    {scan.site.skipped.slice(0, 20).map((item) => (
                      <li key={item.url}>
                        <code>{item.url}</code> —{" "}
                        {fr ? (SKIP_REASONS_FR[item.reason] ?? item.reason) : item.reason}
                      </li>
                    ))}
                  </ul>
                </details>
              ) : null}

              {(() => {
                const defects = scan.site.findings.filter(
                  (item) => item.status === "FAIL" || item.status === "WARN"
                );
                if (defects.length === 0) {
                  return (
                    <p className="scan-auth-hint">
                      {fr
                        ? "Aucun défaut de site : liens, redirections, titres, poids, TLS et déclarations tiennent."
                        : "No site-level defect: links, redirects, titles, weight, TLS and declarations hold."}
                    </p>
                  );
                }
                return (
                  <ul className="scan-site-defects">
                    {defects.map((item) => {
                      const copy = controls[`${item.module}:${item.id}`];
                      return (
                        <li key={`${item.module}:${item.id}`} className={`is-${item.status}`}>
                          <p className="scan-site-defect-head">
                            <span aria-hidden>{item.status === "FAIL" ? "✗" : "!"}</span>{" "}
                            {copy?.title ?? item.id}
                          </p>
                          <p className="scan-site-defect-observed">{item.observed}</p>
                          {item.pages.length > 0 ? (
                            <ul className="scan-site-defect-pages">
                              {item.pages.slice(0, 5).map((page) => (
                                <li key={page}>
                                  <a href={page} target="_blank" rel="noreferrer noopener">
                                    {page}
                                  </a>
                                </li>
                              ))}
                              {item.pages.length > 5 ? (
                                <li>
                                  {fr
                                    ? `et ${item.pages.length - 5} autre(s)`
                                    : `and ${item.pages.length - 5} more`}
                                </li>
                              ) : null}
                            </ul>
                          ) : null}
                          {copy ? (
                            <details>
                              <summary>
                                {fr ? "Pourquoi, et quoi faire" : "Why, and what to do"}
                              </summary>
                              <p>
                                <strong>{fr ? "Ce que cela expose" : "What it exposes"} : </strong>
                                {copy.consequence}
                              </p>
                              <p>
                                <strong>{fr ? "Le correctif" : "The fix"} : </strong>
                                {copy.fix}
                              </p>
                              <p>
                                <strong>{fr ? "Comment vérifier" : "How to verify"} : </strong>
                                {copy.verify}
                              </p>
                            </details>
                          ) : null}
                        </li>
                      );
                    })}
                  </ul>
                );
              })()}
            </Card>
          ) : null}

          {explanation || explainError ? (
            <Card className="scan-ai">
              <p className="scan-ai-head">{fr ? "Lecture de l'IA" : "AI reading"}</p>
              {explanation ? <p className="scan-ai-body">{explanation}</p> : null}
              {explainError ? (
                <p className="scan-ai-error">
                  {explainError}{" "}
                  {explainError.includes("clé") || explainError.includes("provider") ? (
                    <Link to="/app/ai" className="app-text-link">
                      {fr ? "Configurer l'IA" : "Set up the AI"}{" "}
                      <ArrowRight size={12} aria-hidden />
                    </Link>
                  ) : null}
                </p>
              ) : null}
            </Card>
          ) : null}

          {scanProjectId ? (
            <Card className="scan-corrections">
              <div className="flex flex-wrap items-start justify-between gap-3 px-5 pt-4">
                <div>
                  <p className="scan-findings-head">
                    {fr ? "SUIVI DES CORRECTIONS" : "CORRECTION TRACKING"}{" "}
                    <span>
                      {fr ? "quatre états, et un re-contrôle" : "four states, and a re-check"}
                    </span>
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-muted">
                    {fr
                      ? "Un état décrit votre travail, pas le verdict du site. Seul un nouveau scan dit si le problème a disparu : « Re-contrôler » relance la même adresse et compare par identifiant de constat."
                      : "A state describes your work, not the site's verdict. Only a new scan says whether the problem is gone: “Re-check” runs the same address again and compares by finding id."}
                  </p>
                </div>
                <button
                  type="button"
                  className="app-btn app-btn-sm"
                  onClick={() => void run()}
                  disabled={busy}
                >
                  <RefreshCw size={13} className={busy ? "animate-spin" : undefined} />{" "}
                  {busy ? (fr ? "Re-contrôle…" : "Re-checking…") : fr ? "Re-contrôler" : "Re-check"}
                </button>
              </div>

              {corrections?.comparison ? (
                <div className="mx-5 mt-3 rounded-[var(--radius)] bg-surface-alt px-3 py-2 text-xs">
                  <p className="font-medium">
                    {fr ? "Comparaison avec le scan précédent" : "Compared with the previous scan"}:{" "}
                    <span className="text-success">
                      {corrections.comparison.counts.resolved} {fr ? "corrigés" : "resolved"}
                    </span>
                    {" · "}
                    <span className="text-warning">
                      {corrections.comparison.counts.persisting}{" "}
                      {fr ? "toujours présents" : "still present"}
                    </span>
                    {" · "}
                    <span className="text-danger">
                      {corrections.comparison.counts.appeared} {fr ? "nouveaux" : "new"}
                    </span>
                  </p>
                  {corrections.comparison.resolved.length > 0 ? (
                    <p className="mt-1 text-muted">
                      {fr ? "Disparus :" : "Gone:"}{" "}
                      {corrections.comparison.resolved.map((item) => item.id).join(" · ")}
                    </p>
                  ) : null}
                  {corrections.comparison.appeared.length > 0 ? (
                    <p className="mt-1 text-muted">
                      {fr ? "Apparus :" : "New:"}{" "}
                      {corrections.comparison.appeared.map((item) => item.id).join(" · ")}
                    </p>
                  ) : null}
                </div>
              ) : (
                <p className="mx-5 mt-3 text-xs text-muted">
                  {fr
                    ? "Aucune comparaison encore : ce scan est le premier de ce projet. Le prochain re-contrôle en produira une."
                    : "No comparison yet: this is the project's first scan. The next re-check will produce one."}
                </p>
              )}

              {correctionsError ? (
                <p className="mx-5 mt-2 text-xs text-danger">{correctionsError}</p>
              ) : null}

              {corrections && corrections.items.length > 0 ? (
                <div className="mt-3">
                  {correctionGroups.map((group) => (
                    <section key={group.cause} className="scan-correction-group">
                      <h4 className="scan-correction-group-title">
                        <span>{group.label[fr ? "fr" : "en"]}</span>
                        <span>
                          {group.open} {fr ? "à traiter" : "open"}
                          {group.fixed > 0
                            ? ` · ${group.fixed} ${
                                fr ? (group.fixed === 1 ? "corrigé" : "corrigés") : "fixed"
                              }`
                            : ""}
                        </span>
                      </h4>
                      <ul className="divide-y divide-border">
                        {group.items.map((item) => (
                          <li
                            key={item.key}
                            className="flex flex-wrap items-center gap-3 px-5 py-2.5 text-sm"
                          >
                            <span
                              className={`scan-finding-status ${STATUS_STYLE[item.status as ScanStatus] ?? ""}`}
                            >
                              {statusIcon(item.status as ScanStatus)}
                              {SCAN_STATUS_LABELS[item.status as ScanStatus]?.[fr ? "fr" : "en"] ??
                                item.status}
                            </span>
                            <div className="min-w-0 flex-1">
                              <p className="app-mono text-xs">
                                {item.id}
                                {controls[`${item.module}:${item.id}`] ? (
                                  <span className="scan-finding-title">
                                    {controls[`${item.module}:${item.id}`]?.title}
                                  </span>
                                ) : null}
                              </p>
                              <p className="truncate text-xs text-muted">{item.observed}</p>
                              {!item.present ? (
                                <p className="text-xs text-success">
                                  {fr
                                    ? "Absent du dernier scan — confirmez s'il est réellement corrigé."
                                    : "Absent from the latest scan — confirm it is actually fixed."}
                                </p>
                              ) : null}
                              {item.verification?.verdict ? (
                                <p
                                  className={`text-xs ${VERDICT_COPY[item.verification.verdict].tone}`}
                                >
                                  {VERDICT_COPY[item.verification.verdict][fr ? "fr" : "en"]}
                                  {item.verification.observed
                                    ? ` · ${item.verification.observed}`
                                    : ""}
                                  <span className="text-muted">
                                    {" "}
                                    {new Date(item.verification.at).toLocaleString(
                                      fr ? "fr-FR" : "en-GB",
                                      { dateStyle: "short", timeStyle: "short" }
                                    )}
                                  </span>
                                </p>
                              ) : null}
                            </div>
                            {item.status === "FAIL" || item.status === "WARN" ? (
                              <button
                                type="button"
                                className="app-button app-button-ghost text-xs"
                                disabled={verifyingCorrection !== null}
                                onClick={() => void verifyCorrection(item.key)}
                                title={
                                  fr
                                    ? "Relit cette page maintenant et compare ce contrôle à ce qu'il était."
                                    : "Reads this page again now and compares this control to what it was."
                                }
                              >
                                {verifyingCorrection === item.key ? (
                                  <Loader2 size={13} className="animate-spin" aria-hidden />
                                ) : (
                                  <RefreshCw size={13} aria-hidden />
                                )}
                                {fr ? "Vérifier" : "Verify"}
                              </button>
                            ) : null}
                            <label className="text-xs text-muted">
                              <span className="sr-only">
                                {fr ? `État de ${item.id}` : `State of ${item.id}`}
                              </span>
                              <select
                                className="app-input"
                                value={item.state}
                                disabled={savingCorrection === item.key}
                                onChange={(event) =>
                                  void setCorrection(
                                    item.key,
                                    event.target.value as CorrectionState
                                  )
                                }
                              >
                                {(Object.keys(CORRECTION_LABELS) as CorrectionState[]).map(
                                  (state) => (
                                    <option key={state} value={state}>
                                      {CORRECTION_LABELS[state][fr ? "fr" : "en"]}
                                    </option>
                                  )
                                )}
                              </select>
                            </label>
                          </li>
                        ))}
                      </ul>
                    </section>
                  ))}
                </div>
              ) : (
                <p className="px-5 py-3 text-xs text-muted">
                  {fr
                    ? "Aucun constat à suivre sur le dernier scan de ce projet."
                    : "No finding to track on this project's latest scan."}
                </p>
              )}
            </Card>
          ) : (
            <p className="scan-notice">
              <ScanLine size={13} aria-hidden />
              {fr
                ? "Ce scan n'est rattaché à aucun projet : il n'a pas de baseline pour un re-contrôle. Lancez-le depuis la page d'un projet pour suivre ses corrections."
                : "This scan is not attached to a project, so there is no baseline to compare against. Start it from a project page to track corrections."}
            </p>
          )}

          {(["fail", "clean", "flow", "world", "exit", "offense"] as const).map((module) => {
            const items = grouped(module);
            if (items.length === 0) return null;
            return (
              <Card key={module} className="scan-findings">
                <p className="scan-findings-head">
                  {module.toUpperCase()} <span>{MODULE_LABELS[module]?.[fr ? "fr" : "en"]}</span>
                </p>
                <ul>
                  {items.map((item) => {
                    const copy = controls[`${item.module}:${item.id}`];
                    const fixable = item.status === "FAIL" || item.status === "WARN";
                    return (
                      <li key={item.id} className={STATUS_STYLE[item.status]}>
                        <span className="scan-finding-status">
                          {statusIcon(item.status)}
                          {SCAN_STATUS_LABELS[item.status]?.[fr ? "fr" : "en"] ?? item.status}
                        </span>
                        <div className="scan-finding-body">
                          <p className="scan-finding-id">
                            {item.id}
                            {copy ? <span className="scan-finding-title">{copy.title}</span> : null}
                          </p>
                          <p className="scan-finding-observed">{item.observed}</p>
                          <p className="scan-finding-why">
                            {fr && copy ? copy.objective : item.why}
                          </p>
                          {copy && fixable ? (
                            <details className="scan-finding-explain">
                              <summary>
                                {fr ? "Comprendre et corriger" : "Understand and fix"}
                              </summary>
                              <dl>
                                <dt>{fr ? "Ce qui est établi" : "What is established"}</dt>
                                <dd>{copy.objective}</dd>
                                <dt>{fr ? "Ce que cela expose" : "What it exposes"}</dt>
                                <dd>{copy.consequence}</dd>
                                <dt>{fr ? "Le correctif" : "The fix"}</dt>
                                <dd>{copy.fix}</dd>
                                {copy.fixes.length > 0 ? (
                                  <>
                                    <dt>{fr ? "Exemple" : "Example"}</dt>
                                    <dd>
                                      {copy.fixes.map((example) => (
                                        <div key={example.stack} className="scan-fix-example">
                                          <span className="scan-fix-stack">{example.stack}</span>
                                          <pre>{example.code}</pre>
                                        </div>
                                      ))}
                                    </dd>
                                  </>
                                ) : null}
                                <dt>{fr ? "Comment vérifier" : "How to verify"}</dt>
                                <dd>{copy.verify}</dd>
                              </dl>
                            </details>
                          ) : null}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </Card>
            );
          })}

          {auditId ? (
            <p className="scan-saved">
              {fr ? "Scan enregistré dans l'espace de travail." : "Scan saved to the workspace."}
            </p>
          ) : null}
        </>
      ) : null}

      {history.length > 0 ? (
        <Card className="scan-history">
          <p className="scan-findings-head">
            {fr ? "Scans précédents" : "Previous scans"} <RefreshCw size={12} aria-hidden />
          </p>
          <ul>
            {history.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  className="scan-history-row"
                  onClick={() => void openPast(item.id)}
                >
                  <span className={`scan-history-dot is-${item.worstVerdict}`} aria-hidden />
                  <span className="scan-history-url">{item.url}</span>
                  <span className="scan-history-counts">
                    {item.failed} fail · {item.warnings} warn
                  </span>
                  <time dateTime={item.createdAt}>
                    {new Date(item.createdAt).toLocaleDateString(fr ? "fr-FR" : "en-GB")}
                  </time>
                </button>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}
    </div>
  );
}
