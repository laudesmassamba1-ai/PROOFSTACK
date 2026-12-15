import { ArrowUpRight, MessageSquareText, RefreshCw, RotateCw } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router";
import { InlineCode } from "../../components/app/InlineCode.js";
import { Empty, ErrorState, Loading } from "../../components/app/ui.js";
import { PaintedShape } from "../../components/brand/PaintedShape.js";
import { StatusIcon, StatusMark } from "../../components/v2/StatusMark.js";
import { useI18n } from "../../i18n/index.js";
import { PageHeader } from "../../layouts/AppLayout.js";
import { type ApiError, apiFetch } from "../../lib/api.js";
import { openAssistant } from "../../lib/assistant.js";
import { formatDate, relativeTime } from "../../lib/format.js";
import { ALL_MODULES, isModule, MODULE_COPY, scanPath } from "../../lib/modules.js";
import { useAutoRefresh } from "../../lib/refresh.js";
import {
  REMEDIATION_OUTCOME_LABEL,
  REMEDIATION_STATUS_LABEL,
  REMEDIATION_STATUS_ORDER,
} from "../../lib/remediationText.js";
import { useSession } from "../../lib/session.js";
import { controlName, useControls } from "../../lib/useControls.js";

/**
 * The remediation queue.
 *
 * A workspace fixes defects in batches, not one finding at a time: this screen answers
 * "what is open, who owns it, what is the next concrete step, and what did the last
 * measurement say". It reads the same records the finding panel writes — no third
 * source of truth — and a remediation only reaches "vérifiée" through a later analysis.
 */

interface Step {
  step: string;
  at: string;
  by?: string;
  evidence?: string;
}

interface Remediation {
  id: string;
  analysisId: string;
  findingKey: string;
  module: string;
  controlId: string;
  title: string;
  status: string;
  severity: string;
  priority: string;
  cause: string;
  owner: string | null;
  dueAt: string | null;
  steps: Step[];
  nextStep: string | null;
  verificationOutcome: string | null;
  verificationAnalysisId: string | null;
  createdAt: string;
  updatedAt: string;
  appliedAt: string | null;
  verifiedAt: string | null;
}

/** A control whose latest measurement is not good, whatever scan found it. */
interface OpenPoint {
  id: string;
  projectId: string;
  module: string;
  title: string;
  status: string;
  fingerprint: string | null;
  detectedAt: string;
}

interface PageBody<T> {
  items: T[];
  total: number;
}

const TONE: Record<string, string> = {
  proposed: "text-accent",
  approved: "text-accent",
  applied: "text-warning",
  verified: "text-success",
  failed: "text-danger",
  dismissed: "text-muted",
};

const STEP_LABEL: Record<string, { fr: string; en: string }> = {
  read_finding: { fr: "lire le constat", en: "read the finding" },
  verify_evidence: { fr: "vérifier la preuve", en: "verify the evidence" },
  gather_context: { fr: "rassembler le contexte", en: "gather context" },
  prepare_fix: { fr: "préparer la correction", en: "prepare the fix" },
  explain: { fr: "expliquer la correction", en: "explain the fix" },
  example: { fr: "montrer un exemple", en: "show an example" },
  preview: { fr: "prévisualiser l'effet", en: "preview the effect" },
  authorize: { fr: "autoriser l'application", en: "authorize the change" },
  apply: { fr: "appliquer", en: "apply" },
  rerun_control: { fr: "re-mesurer le contrôle", en: "re-run the control" },
};

function label(map: Record<string, { fr: string; en: string }>, key: string | null, fr: boolean) {
  if (!key) return null;
  return map[key]?.[fr ? "fr" : "en"] ?? key;
}

type Severity = "all" | "fail" | "warn";
const matches = (point: OpenPoint, severity: Severity) =>
  severity === "all" || (severity === "fail") === (point.status === "FAILED");

export function RemediationsPage() {
  const session = useSession();
  const { locale } = useI18n();
  const fr = locale === "fr";
  const controls = useControls(locale);
  const [points, setPoints] = useState<PageBody<OpenPoint>>({ items: [], total: 0 });
  const [sites, setSites] = useState<Record<string, { name: string; baseUrl: string }>>({});
  const [items, setItems] = useState<Remediation[] | null>(null);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState<ApiError | null>(null);
  const [filter, setFilter] = useState<string>("all");

  const load = useCallback(async () => {
    if (!session.workspaceId) return;
    setError(null);
    try {
      const workspace = encodeURIComponent(session.workspaceId);
      const [body, open, projects] = await Promise.all([
        apiFetch<{ remediations: PageBody<Remediation> }>(
          `/api/v1/remediations?workspaceId=${workspace}&limit=100`
        ),
        apiFetch<PageBody<OpenPoint>>(`/api/v1/findings?workspaceId=${workspace}&open=1&limit=100`),
        apiFetch<{ items: { id: string; name: string; baseUrl: string }[] }>(
          `/api/v1/projects?workspaceId=${workspace}`
        ),
      ]);
      setPoints(open);
      setSites(Object.fromEntries(projects.items.map((item) => [item.id, item])));
      setItems(body.remediations.items);
      setTotal(body.remediations.total);
    } catch (caught) {
      setError(caught as ApiError);
    }
  }, [session.workspaceId]);

  useAutoRefresh(load);

  useEffect(() => {
    void load();
  }, [load]);

  const [severity, setSeverity] = useState<Severity>("all");

  const counts = useMemo(() => {
    const map: Record<string, number> = {};
    for (const item of items ?? []) map[item.status] = (map[item.status] ?? 0) + 1;
    return map;
  }, [items]);

  const visible = useMemo(
    () => (items ?? []).filter((item) => filter === "all" || item.status === filter),
    [filter, items]
  );

  if (!session.workspaceId) {
    return (
      <Empty
        title={fr ? "Aucun espace de travail sélectionné" : "No workspace selected"}
        body={
          fr
            ? "Choisissez un espace de travail dans l'en-tête pour voir ses corrections."
            : "Pick a workspace in the header to see its remediations."
        }
      />
    );
  }

  return (
    <>
      <PageHeader
        title={fr ? "À corriger" : "To fix"}
        description={
          fr
            ? "Ce que le dernier scan de chaque site a trouvé. Corrigez chez vous, puis vérifiez d'un clic : un point disparaît quand un scan le confirme."
            : "What the latest scan of each site found. Fix it on your side, then check in one click: a point leaves once a scan confirms it."
        }
        actions={
          <button type="button" className="app-btn" onClick={() => void load()}>
            <RefreshCw size={14} />
            {fr ? "Rafraîchir" : "Refresh"}
          </button>
        }
      />

      {error ? (
        <ErrorState error={error} onRetry={() => void load()} />
      ) : !items ? (
        <Loading label={fr ? "Chargement des corrections…" : "Loading remediations…"} />
      ) : items.length === 0 && points.total === 0 ? (
        <Empty
          title={fr ? "Aucun point ouvert" : "No open point"}
          body={
            fr
              ? "Après un scan, les échecs et les alertes arrivent ici avec la marche à suivre."
              : "After a scan, failures and warnings arrive here with the steps to follow."
          }
          action={
            <Link to="/app/start" className="app-btn app-btn-primary">
              {fr ? "Lancer un scan" : "Run a scan"}
            </Link>
          }
        />
      ) : (
        <>
          {points.total > 0 ? (
            <section aria-label={fr ? "Points ouverts" : "Open points"}>
              <div className="ws-fixbar">
                <fieldset className="ws-segment">
                  <legend className="sr-only">{fr ? "Afficher" : "Show"}</legend>
                  {(
                    [
                      ["all", fr ? "Tout" : "All"],
                      ["fail", fr ? "Échecs" : "Failures"],
                      ["warn", fr ? "Alertes" : "Warnings"],
                    ] as const
                  ).map(([key, name]) => (
                    <button
                      key={key}
                      type="button"
                      aria-pressed={severity === key}
                      onClick={() => setSeverity(key)}
                    >
                      {name}
                      <b>{points.items.filter((point) => matches(point, key)).length}</b>
                    </button>
                  ))}
                </fieldset>
              </div>
              {ALL_MODULES.map((module) => {
                const group = points.items.filter(
                  (point) => point.module === module && matches(point, severity)
                );
                if (group.length === 0) return null;
                return (
                  <section key={module} className="ws-fixgroup" aria-labelledby={`fix-${module}`}>
                    <header>
                      <PaintedShape
                        module={module}
                        size={64}
                        pigment={group.some((point) => point.status === "FAILED") ? "red" : "paper"}
                      />
                      <h2 id={`fix-${module}`}>{MODULE_COPY[module].name[locale]}</h2>
                      <p>
                        {group.length} {group.length > 1 ? "points" : "point"}
                      </p>
                    </header>
                    <ul className="ws-findings ws-arrive">
                      {group.map((point) => {
                        const copy = point.fingerprint ? controls[point.fingerprint] : undefined;
                        const site = sites[point.projectId];
                        const verdict = point.status === "FAILED" ? "fail" : "warn";
                        const name = controlName(controls, point);
                        return (
                          <li key={point.id}>
                            <details>
                              <summary>
                                <StatusIcon verdict={verdict} size={18} />
                                <span className="ws-finding-name">
                                  {name}
                                  <small>
                                    {site?.name ?? ""}
                                    {site ? ", " : ""}
                                    {relativeTime(point.detectedAt)}
                                  </small>
                                </span>
                                <StatusMark verdict={verdict} locale={locale} />
                              </summary>
                              <div className="ws-finding-detail">
                                {copy ? (
                                  <dl>
                                    <div>
                                      <dt>{fr ? "Pourquoi c'est important" : "Why it matters"}</dt>
                                      <dd>
                                        <InlineCode text={copy.consequence} />
                                      </dd>
                                    </div>
                                    <div>
                                      <dt>{fr ? "Ce qu'il faut faire" : "What to do"}</dt>
                                      <dd>
                                        <InlineCode text={copy.fix} />
                                      </dd>
                                    </div>
                                  </dl>
                                ) : null}
                                <div className="ws-report-actions">
                                  {site && isModule(point.module) ? (
                                    <Link
                                      to={scanPath(site.baseUrl, [point.module])}
                                      state={{ run: true }}
                                      className="app-btn app-btn-sm"
                                    >
                                      <RotateCw size={15} aria-hidden="true" />
                                      {fr ? "J'ai corrigé, vérifier" : "I fixed it, check"}
                                    </Link>
                                  ) : null}
                                  <button
                                    type="button"
                                    className="app-btn app-btn-sm"
                                    onClick={() =>
                                      openAssistant({
                                        message: fr
                                          ? `Comment corriger « ${name} »${site ? ` sur ${site.name}` : ""} ?`
                                          : `How do I fix “${name}”${site ? ` on ${site.name}` : ""}?`,
                                        label: name,
                                      })
                                    }
                                  >
                                    <MessageSquareText size={15} aria-hidden="true" />
                                    {fr ? "Demander comment corriger" : "Ask how to fix it"}
                                  </button>
                                </div>
                              </div>
                            </details>
                          </li>
                        );
                      })}
                    </ul>
                  </section>
                );
              })}
              {points.total > points.items.length ? (
                <p className="ws-muted">
                  {fr
                    ? `${points.items.length} affichés sur ${points.total}.`
                    : `Showing ${points.items.length} of ${points.total}.`}
                </p>
              ) : null}
            </section>
          ) : null}

          {items.length > 0 ? (
            <section className="app-section">
              <h2 className="v2-heading">{fr ? "Corrections suivies" : "Tracked fixes"}</h2>
              <div className="mt-4 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  className={`app-btn app-btn-sm ${filter === "all" ? "app-btn-on" : ""}`}
                  onClick={() => setFilter("all")}
                  aria-pressed={filter === "all"}
                >
                  {fr ? "Toutes" : "All"} · {total}
                </button>
                {REMEDIATION_STATUS_ORDER.map((status) => {
                  const count = counts[status] ?? 0;
                  if (count === 0) return null;
                  return (
                    <button
                      key={status}
                      type="button"
                      className={`app-btn app-btn-sm ${filter === status ? "app-btn-on" : ""}`}
                      onClick={() => setFilter(status)}
                      aria-pressed={filter === status}
                    >
                      {label(REMEDIATION_STATUS_LABEL, status, fr)} · {count}
                    </button>
                  );
                })}
              </div>

              <div className="mt-4 app-card app-remediation-sheet overflow-hidden">
                <ul className="divide-y divide-line">
                  {visible.map((item) => {
                    const verified = item.verificationOutcome
                      ? label(REMEDIATION_OUTCOME_LABEL, item.verificationOutcome, fr)
                      : null;
                    return (
                      <li key={item.id} className="px-5 py-4">
                        <div className="flex flex-wrap items-baseline justify-between gap-2">
                          <div className="flex flex-wrap items-baseline gap-2">
                            <span
                              className={`text-[0.75rem] font-medium uppercase tracking-wide ${
                                TONE[item.status] ?? "text-muted"
                              }`}
                            >
                              {label(REMEDIATION_STATUS_LABEL, item.status, fr) ?? item.status}
                            </span>
                            <span className="text-[0.75rem] uppercase tracking-wide text-muted">
                              {isModule(item.module)
                                ? MODULE_COPY[item.module].name[locale]
                                : item.module}
                            </span>
                          </div>
                          <span className="text-[0.75rem] text-muted">
                            {fr ? "mise à jour" : "updated"} {relativeTime(item.updatedAt)}
                          </span>
                        </div>

                        <Link
                          to={`/app/analyses?analysis=${encodeURIComponent(item.analysisId)}`}
                          className="mt-1 inline-flex items-center gap-1 text-sm font-medium hover:underline"
                        >
                          {item.title}
                          <ArrowUpRight size={13} className="text-muted" />
                        </Link>

                        <p className="mt-1 text-xs text-muted">
                          {item.owner ? `${fr ? "responsable" : "owner"} ${item.owner}` : ""}
                          {item.dueAt
                            ? ` · ${fr ? "échéance" : "due"} ${formatDate(item.dueAt)}`
                            : ""}
                        </p>

                        {/* Dix encoches par feuille : la correction est un parcours
                        jalonné, pas un pourcentage. Toutes les dix = vérifiée,
                        et la feuille le montre. */}
                        <div className="app-remediation-steps">
                          <span
                            className="app-remediation-notches"
                            aria-hidden
                            data-complete={item.steps.length >= 10 ? "true" : "false"}
                          >
                            {Array.from({ length: 10 }, (_, index) => (
                              <span
                                key={index}
                                data-on={index < item.steps.length ? "true" : "false"}
                              />
                            ))}
                          </span>
                          <span className="app-remediation-step-text">
                            {item.steps.length}/10 {fr ? "étapes" : "steps"}
                            {item.nextStep
                              ? ` · ${fr ? "prochaine" : "next"}: ${label(STEP_LABEL, item.nextStep, fr)}`
                              : ""}
                            {verified ? ` · ${verified}` : ""}
                          </span>
                        </div>

                        {item.status === "verified" && item.verificationAnalysisId ? (
                          <Link
                            to={`/app/analyses?analysis=${encodeURIComponent(item.verificationAnalysisId)}`}
                            className="mt-1 inline-block text-[0.75rem] text-success hover:underline"
                          >
                            {fr
                              ? "voir l'analyse qui a vérifié"
                              : "see the analysis that verified it"}
                          </Link>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              </div>
            </section>
          ) : null}
        </>
      )}
    </>
  );
}
