import { ArrowRight, FolderPlus, ScanLine, Terminal } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router";
import { StackedBars } from "../../components/app/charts.js";
import { ModulePassRates } from "../../components/app/Insights.js";
import { KpiCard } from "../../components/app/KpiCards.js";
import { Empty, ErrorState, Loading, StatusBadge } from "../../components/app/ui.js";
import { Mark } from "../../components/brand/Logo.js";
import { PaintedShape } from "../../components/brand/PaintedShape.js";
import { ScanField } from "../../components/v2/ScanField.js";
import { ScoreDisc } from "../../components/v2/ScoreDisc.js";
import { StatusIcon, StatusMark, type Verdict } from "../../components/v2/StatusMark.js";
import { useI18n } from "../../i18n/index.js";
import { type ApiError, apiFetch } from "../../lib/api.js";
import { planLabel, usageLabel } from "../../lib/appLabels.js";
import { duration, formatDate, relativeTime } from "../../lib/format.js";
import { isModule, LEAD_MODULES, MODULE_COPY, scanPath } from "../../lib/modules.js";
import { useAutoRefresh } from "../../lib/refresh.js";
import { useSession } from "../../lib/session.js";
import { controlName, useControls } from "../../lib/useControls.js";

interface Insights {
  runsPerDay: { day: string; total: number; passed: number; failed: number }[];
  severityCounts: { severity: string; count: number }[];
  moduleTotals: {
    module: string;
    passed: number;
    failed: number;
    warnings: number;
    total: number;
  }[];
}

interface Overview {
  workspace: { id: string; name: string; myRole: string };
  projects: { id: string; name: string; baseUrl: string; enabledModules: string[] }[];
  recentRuns: {
    id: string;
    projectId: string;
    projectName: string;
    status: string;
    startedAt: string;
    durationMs: number;
    findingCount: number;
    totals: Record<
      string,
      {
        passed: number;
        failed: number;
        warnings: number;
        errors: number;
        skipped: number;
        total: number;
      }
    >;
  }[];
  modules: {
    module: string;
    status: string;
    passed: number;
    failed: number;
    warnings: number;
    errors: number;
    lastRunAt?: string;
  }[];
  /** Every control whose latest measurement failed; the list below is only its start. */
  openFailures?: number;
  recentFailures: {
    id: string;
    title: string;
    module: string;
    fingerprint?: string | null;
    severity: string;
    detectedAt: string;
    projectId: string;
  }[];
  usage: {
    counters: { key: string; label: string; used: number; limit: number; counted: string }[];
  };
  subscription: {
    planKey: string;
    planName: string;
    entitled: boolean;
    state: string;
    reason: string | null;
    recurringSupported: boolean;
    renewalDueAt: string | null;
    currentPeriodEnd: string | null;
  };
}

/** The chart says fourteen days, so it shows fourteen: a day without a scan is an empty slot. */
function fourteenDays(recorded: Insights["runsPerDay"]): Insights["runsPerDay"] {
  const today = Date.now();
  return Array.from({ length: 14 }, (_, index) => {
    const day = new Date(today - (13 - index) * 86_400_000).toISOString().slice(0, 10);
    return recorded.find((entry) => entry.day === day) ?? { day, total: 0, passed: 0, failed: 0 };
  });
}

function dayLabel(day: string, locale: "fr" | "en"): string {
  return new Date(`${day}T12:00:00Z`).toLocaleDateString(locale, {
    day: "numeric",
    month: "short",
  });
}

/** The word a card carries, from what the last run recorded and nothing else. */
function moduleVerdict(record: Overview["modules"][number] | undefined): Verdict {
  if (!record?.lastRunAt) return "untested";
  if (record.failed > 0 || record.errors > 0) return "fail";
  return record.warnings > 0 ? "warn" : "pass";
}

export function Overview() {
  const { workspaceId } = useSession();
  const { locale, t } = useI18n();
  const fr = locale === "fr";
  const controls = useControls(locale);

  const navigate = useNavigate();
  const [data, setData] = useState<Overview | null>(null);
  const [insights, setInsights] = useState<Insights | null>(null);
  const [error, setError] = useState<ApiError | Error | null>(null);
  const [onboarded, setOnboarded] = useState<boolean | null>(null);

  const load = useCallback(async () => {
    if (!workspaceId) return;
    setError(null);
    try {
      setData(await apiFetch<Overview>(`/api/v1/overview?workspaceId=${workspaceId}`));
      setInsights(await apiFetch<Insights>(`/api/v1/insights?workspaceId=${workspaceId}&days=14`));
      // The onboarding nudge is a claim about this workspace, so it is read from the API
      // rather than guessed from a local flag.
      const state = await apiFetch<{ onboarding: { completed: boolean } }>(
        `/api/v1/onboarding?workspaceId=${workspaceId}`
      );
      setOnboarded(state.onboarding.completed);
    } catch (caught) {
      setError(caught as ApiError);
    }
  }, [workspaceId]);

  useAutoRefresh(load);

  useEffect(() => {
    void load();
  }, [load]);

  if (!workspaceId) {
    return (
      <Empty
        title={fr ? "Aucun espace de travail" : "No workspace yet"}
        body={fr ? "Créez un espace de travail pour commencer." : "Create a workspace to begin."}
        action={
          <Link to="/app/workspace" className="app-btn">
            {t("ws.overview.noWorkspace.action")}
          </Link>
        }
        tester={false}
      />
    );
  }
  if (error) return <ErrorState error={error} onRetry={() => void load()} />;
  if (!data)
    return <Loading label={fr ? "Chargement de la situation…" : "Loading the situation…"} />;

  const latest = data.recentRuns[0];
  const failures = data.openFailures ?? data.recentFailures.length;
  const hasProjects = data.projects.length > 0;
  const hasRuns = data.recentRuns.length > 0;

  const headline = !hasProjects
    ? t("ws.overview.noProject")
    : !hasRuns
      ? t("ws.overview.noRun")
      : failures > 0
        ? failures === 1
          ? t("ws.overview.failure.one")
          : t("ws.overview.failures", { count: failures })
        : t("ws.overview.anomaly");

  const support = !hasProjects
    ? t("ws.overview.noProject.body")
    : !latest
      ? t("ws.overview.noRun.body", { project: data.projects[0]?.name ?? "The project" })
      : failures > 0
        ? t("ws.overview.failures.body", {
            project: latest.projectName,
            time: relativeTime(latest.startedAt),
          })
        : t("ws.overview.anomaly.body", { count: data.recentRuns.length });

  const firstFailure = data.recentFailures[0];
  /* Le sceau lit les quatorze derniers jours réels : le taux vient des cases
     passées et échouées, jamais d'une estimation. Sans exécution, il reste sec. */
  const fourteen = insights?.runsPerDay.reduce(
    (sum, entry) => ({ passed: sum.passed + entry.passed, failed: sum.failed + entry.failed }),
    { passed: 0, failed: 0 }
  );
  const sealRate =
    fourteen && fourteen.passed + fourteen.failed > 0
      ? Math.round((fourteen.passed / (fourteen.passed + fourteen.failed)) * 100)
      : null;

  const runsCounter = data.usage.counters.find((counter) => counter.key === "monthly_test_runs");
  const quota = runsCounter?.limit ?? 0;
  const used = runsCounter?.used ?? 0;
  const percent = quota > 0 ? Math.min(100, Math.round((used / quota) * 100)) : 0;

  const scans = insights?.runsPerDay.reduce((total, day) => total + day.total, 0) ?? 0;
  const kpiCards = [
    <KpiCard
      key="failures"
      label={fr ? "Points à corriger" : "Points to fix"}
      value={failures}
      tone={failures > 0 ? "danger" : "neutral"}
      note={
        firstFailure
          ? fr
            ? `Le dernier vu ${relativeTime(firstFailure.detectedAt)}`
            : `Last seen ${relativeTime(firstFailure.detectedAt)}`
          : fr
            ? "Rien d'ouvert"
            : "Nothing open"
      }
    />,
    <KpiCard
      key="checks"
      label={fr ? "Scans sur 14 jours" : "Scans over 14 days"}
      value={scans}
      tone="neutral"
      spark={
        scans > 1
          ? insights
            ? fourteenDays(insights.runsPerDay).map((day) => day.total)
            : undefined
          : undefined
      }
      note={
        latest
          ? fr
            ? `Le dernier ${relativeTime(latest.startedAt)}`
            : `Last one ${relativeTime(latest.startedAt)}`
          : fr
            ? "Aucun scan"
            : "No scan yet"
      }
    />,
    <KpiCard
      key="projects"
      label={fr ? "Sites suivis" : "Sites tracked"}
      value={data.projects.length}
      tone="neutral"
      note={latest?.projectName ?? (fr ? "Aucun site" : "No site yet")}
    />,
    <KpiCard
      key="quota"
      label={fr ? "Scans ce mois-ci" : "Scans this month"}
      value={used}
      suffix={quota === -1 ? undefined : ` / ${quota}`}
      tone="neutral"
      meter={quota === -1 ? undefined : percent}
      note={
        quota === -1
          ? fr
            ? "Sans limite"
            : "No limit"
          : planLabel(data.subscription.planKey, data.subscription.planName, fr)
      }
    />,
  ];

  const firstSteps = [
    {
      to: "/app/start",
      icon: ScanLine,
      title: fr ? "Lancer un premier scan" : "Run a first scan",
      body: fr ? "Un premier rapport, sans rien installer." : "A first report, nothing to install.",
    },
    {
      to: "/app/projects",
      icon: FolderPlus,
      title: fr ? "Créer un projet" : "Create a project",
      body: fr
        ? "L'historique et les corrections restent attachés au site."
        : "History and fixes stay attached to the site.",
    },
    {
      to: "/app/cli",
      icon: Terminal,
      title: fr ? "Brancher la CLI" : "Connect the CLI",
      body: fr
        ? "Les mêmes contrôles sur votre machine ou en intégration continue."
        : "The same checks on your machine or in continuous integration.",
    },
  ];

  return (
    <div className="app-page app-overview ws-enter">
      <section className="situation">
        <div className="situation-copy">
          <h1 className="app-situation-headline v2-title">{headline}</h1>
          <p className="situation-support">{support}</p>
          <ScanField
            label={fr ? "Scanner une adresse" : "Scan an address"}
            note={
              fr
                ? "Une page publique suffit. Le rapport reste dans cet espace."
                : "One public page is enough. The report stays in this workspace."
            }
            onScan={(url) => navigate(scanPath(url), { state: { run: true } })}
          />
        </div>
        {hasRuns ? (
          <ScoreDisc
            rate={sealRate}
            label={fr ? "réussis, hors alertes" : "passed, warnings aside"}
            empty={fr ? "Non testé" : "Not tested"}
          />
        ) : (
          <div className="situation-mark" aria-hidden="true">
            <Mark size={250} animate />
          </div>
        )}
      </section>

      <div className="kpi-grid app-kpi-grid">{kpiCards}</div>

      {!hasRuns || !hasProjects ? (
        <section className="app-section" aria-labelledby="start-choices-title">
          <h2 id="start-choices-title" className="v2-heading">
            {fr ? "Par où commencer" : "Where to start"}
          </h2>
          <ol className="first-steps">
            {firstSteps.map((step) => (
              <li key={step.to}>
                <Link to={step.to}>
                  <step.icon size={22} strokeWidth={1.6} aria-hidden="true" />
                  <span>
                    <strong>{step.title}</strong>
                    {step.body}
                  </span>
                  <ArrowRight size={18} aria-hidden="true" />
                </Link>
              </li>
            ))}
          </ol>
          {onboarded === false ? (
            <Link to="/app/onboarding" className="ws-link">
              {fr ? "Découvrir PROOFCORE en une minute" : "Discover PROOFCORE in one minute"}
            </Link>
          ) : null}
        </section>
      ) : null}

      <section className="app-section" aria-labelledby="module-objects-title">
        <div className="section-line">
          <h2 id="module-objects-title" className="v2-heading">
            {fr ? "Vos contrôles" : "Your checks"}
          </h2>
          <ul className="status-legend" aria-label={fr ? "Légende des statuts" : "Status legend"}>
            {(["pass", "warn", "fail", "untested"] as Verdict[]).map((verdict) => (
              <li key={verdict}>
                <StatusMark verdict={verdict} locale={locale} />
              </li>
            ))}
          </ul>
        </div>
        <div className="app-module-list module-row">
          {LEAD_MODULES.map((module) => {
            const record = data.modules.find((item) => item.module === module);
            const verdict = moduleVerdict(record);
            return (
              <Link
                key={module}
                to={`/app/modules/${module}`}
                className="app-object-card module-card"
                data-verdict={verdict}
              >
                <PaintedShape
                  module={module}
                  size={84}
                  share={verdict === "untested" ? 0 : 1}
                  pigment={verdict === "fail" ? "red" : "paper"}
                />
                <h3>
                  {MODULE_COPY[module].name[locale]}
                  <span className="sr-only"> {module.toUpperCase()}</span>
                </h3>
                <p>{MODULE_COPY[module].question[locale]}</p>
                <StatusMark verdict={verdict} locale={locale} />
                <p className="module-counts">
                  {record?.lastRunAt
                    ? fr
                      ? `${record.failed} échec${record.failed > 1 ? "s" : ""}, ${record.passed} réussi${record.passed > 1 ? "s" : ""}`
                      : `${record.failed} failed, ${record.passed} passed`
                    : fr
                      ? "Aucun scan"
                      : "No scan yet"}
                </p>
              </Link>
            );
          })}
        </div>
      </section>

      {hasRuns && insights ? (
        <section className="ws-trends" aria-label={fr ? "Les 14 derniers jours" : "Last 14 days"}>
          <div className="ws-panel">
            <header className="ws-panel-head">
              <h2>{fr ? "Résultats par jour" : "Results per day"}</h2>
              <p className="ws-legend">
                <span data-tone="pass">{fr ? "Réussis" : "Passed"}</span>
                <span data-tone="fail">{fr ? "Échecs" : "Failed"}</span>
              </p>
            </header>
            <StackedBars
              points={fourteenDays(insights.runsPerDay).map((entry) => ({
                label: dayLabel(entry.day, locale),
                primary: entry.passed,
                secondary: entry.failed,
              }))}
              fr={fr}
              height={190}
              label={fr ? "Résultats par jour" : "Results per day"}
            />
          </div>
          <div className="ws-panel">
            <header className="ws-panel-head">
              <h2>{fr ? "Réussite par contrôle" : "Pass rate per check"}</h2>
            </header>
            <ModulePassRates
              modules={LEAD_MODULES.flatMap(
                (module) => insights.moduleTotals.find((item) => item.module === module) ?? []
              )}
              locale={locale}
            />
          </div>
        </section>
      ) : null}

      <div className="app-overview-body" hidden={!hasRuns}>
        <section className="app-workbench" aria-labelledby="recent-runs-title">
          <header className="app-workbench-head">
            <div>
              <h2 id="recent-runs-title" className="app-workbench-title">
                {t("ws.overview.runs")}
              </h2>
              <p>{t("ws.overview.runs.body")}</p>
            </div>
            <Link to="/app/projects" className="app-text-link">
              {t("ws.overview.allProjects")} <ArrowRight size={13} />
            </Link>
          </header>
          {!hasRuns ? (
            <Empty
              title={t("ws.overview.runs")}
              body={t("ws.overview.runs.empty")}
              tester="working"
              action={
                <Link to="/app/start" className="app-btn">
                  <Terminal size={14} /> {t("ws.overview.next.scan")}
                </Link>
              }
            />
          ) : (
            <div className="app-table-wrap">
              <table className="app-table app-runs-table">
                <thead>
                  <tr>
                    <th>{t("ws.module.project")}</th>
                    <th>{t("ws.module.status")}</th>
                    <th>{t("ws.module.started")}</th>
                    <th>{t("ws.module.duration")}</th>
                    <th>{fr ? "Constats" : "Findings"}</th>
                  </tr>
                </thead>
                <tbody className="ws-arrive">
                  {data.recentRuns.map((run) => (
                    <tr key={run.id}>
                      <td>
                        <Link to={`/app/projects/${run.projectId}`} className="app-row-link">
                          {run.projectName}
                        </Link>
                      </td>
                      <td>
                        <StatusBadge status={run.status} />
                      </td>
                      <td className="text-muted">{formatDate(run.startedAt)}</td>
                      <td className="text-muted">{duration(run.durationMs)}</td>
                      <td className="tabular-nums">{run.findingCount}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <aside className="app-overview-side">
          <section className="app-workbench app-failures-panel" aria-labelledby="failures-title">
            <header className="app-workbench-head">
              <div>
                <h2 id="failures-title" className="app-workbench-title">
                  {t("ws.overview.failures.title")}
                </h2>
              </div>
              <span className="ws-count">{failures}</span>
            </header>
            {failures === 0 ? (
              /* The panel already carries its title; repeating it inside the empty state
                 made the panel say its own name twice. */
              <Empty title={null} body={t("ws.overview.failures.empty")} />
            ) : (
              <ul className="app-failure-list ws-arrive">
                {data.recentFailures.slice(0, 5).map((finding, findingIndex) => (
                  <li key={finding.id} style={{ "--i": findingIndex } as React.CSSProperties}>
                    <Link to="/app/remediations" className="app-failure-row">
                      <StatusIcon verdict="fail" size={18} />
                      <span className="min-w-0">
                        <span className="app-failure-title">{controlName(controls, finding)}</span>
                        <span className="app-failure-meta">
                          {isModule(finding.module)
                            ? MODULE_COPY[finding.module].name[locale]
                            : finding.module}
                          {", "}
                          {relativeTime(finding.detectedAt)}
                        </span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="app-workbench app-usage-panel" aria-labelledby="usage-title">
            <header className="app-workbench-head">
              <div>
                <h2 id="usage-title" className="app-workbench-title">
                  {planLabel(data.subscription.planKey, data.subscription.planName, fr)}
                </h2>
              </div>
              <span className="app-badge">
                {data.subscription.entitled ? t("ws.overview.plan") : t("ws.overview.free")}
              </span>
            </header>
            <div className="app-usage-body">
              <div className="app-usage-row">
                <span>
                  {runsCounter
                    ? usageLabel(runsCounter.key, runsCounter.label, fr)
                    : t("ws.overview.runs.count")}
                </span>
                <strong>{quota === -1 ? `${used}` : `${used} / ${quota}`}</strong>
              </div>
              <div className="ws-meter" aria-hidden="true">
                <span style={{ transform: `scaleX(${quota === -1 ? 0 : percent / 100})` }} />
              </div>
              <p>
                {quota === -1
                  ? t("ws.overview.usage.unlimited")
                  : t("ws.overview.usage.left").replace("{n}", String(Math.max(0, quota - used)))}
              </p>
              {!data.subscription.entitled ? (
                <p className="app-usage-note">
                  {data.subscription.reason === "period_ended_awaiting_renewal"
                    ? t("ws.overview.usage.periodEnded").replace(
                        "{date}",
                        formatDate(data.subscription.currentPeriodEnd)
                      )
                    : t("ws.overview.usage.noSub")}{" "}
                  {t("ws.overview.usage.noSubNote")}
                </p>
              ) : null}
              <Link to="/app/billing" className="app-text-link">
                {data.subscription.entitled
                  ? t("ws.overview.usage.manage")
                  : t("ws.overview.usage.viewPlans")}{" "}
                <ArrowRight size={13} />
              </Link>
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
}
