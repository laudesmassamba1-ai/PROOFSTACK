import {
  ArrowRight,
  BadgeCheck,
  Download,
  Globe2,
  MessageSquare,
  MessagesSquare,
  PackageOpen,
  Radar,
  Route as RouteIcon,
  ScanLine,
  ShieldAlert,
  Terminal,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router";
import { Empty, ErrorState, Loading, StatusBadge } from "../../components/app/ui.js";
import { ModuleGlyph } from "../../components/brand/GlyphArt.js";
import { useI18n } from "../../i18n/index.js";
import { type ApiError, apiFetch } from "../../lib/api.js";
import { duration, relativeTime } from "../../lib/format.js";
import { useSession } from "../../lib/session.js";
import { useTheme } from "../../lib/theme.js";

/**
 * A module workbench.
 *
 * The object is bound to the latest run that contains this module. No locale profile,
 * transaction stage or export format is invented: the API does not supply those here.
 */
const MODULES = {
  world: {
    name: "WORLD",
    icon: Globe2,
    summary: "ws.module.world.summary",
    body: "ws.module.world.body",
    command: "proofcore test --module world",
  },
  flow: {
    name: "FLOW",
    icon: RouteIcon,
    summary: "ws.module.flow.summary",
    body: "ws.module.flow.body",
    command: "proofcore test --module flow",
  },
  exit: {
    name: "EXIT",
    icon: PackageOpen,
    summary: "ws.module.exit.summary",
    body: "ws.module.exit.body",
    command: "proofcore test --module exit",
  },
  fail: {
    name: "FAIL",
    icon: ShieldAlert,
    summary: "ws.module.fail.summary",
    body: "ws.module.fail.body",
    command: "proofcore audit fail <url>",
  },
  clean: {
    name: "CLEAN",
    icon: BadgeCheck,
    summary: "ws.module.clean.summary",
    body: "ws.module.clean.body",
    command: "proofcore audit clean <url>",
  },
  offense: {
    name: "OFFENSE",
    icon: Radar,
    summary: "ws.module.offense.summary",
    body: "ws.module.offense.body",
    command: "proofcore scan <url>",
  },
} as const;

type ModuleId = keyof typeof MODULES;

interface ModuleRun {
  id: string;
  reportId?: string;
  projectId: string;
  projectName: string;
  status: string;
  startedAt: string;
  durationMs: number;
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
}

interface Finding {
  id: string;
  title: string;
  projectId: string;
  severity: string;
  code: string | null;
  detectedAt: string;
}

const ZERO = { passed: 0, failed: 0, warnings: 0, errors: 0, skipped: 0, total: 0 };

export function ModulePage() {
  const { module: raw } = useParams();
  const requested = (raw ?? "").toLowerCase();
  const module = (
    requested === "world" ||
    requested === "flow" ||
    requested === "exit" ||
    requested === "fail" ||
    requested === "clean" ||
    requested === "offense"
      ? requested
      : null
  ) as ModuleId | null;
  const { workspaceId } = useSession();
  const { locale, t } = useI18n();
  const fr = locale === "fr";
  const { theme } = useTheme();
  const [runs, setRuns] = useState<ModuleRun[] | null>(null);
  const [findings, setFindings] = useState<Finding[]>([]);
  const [error, setError] = useState<ApiError | Error | null>(null);

  const load = useCallback(async () => {
    if (!workspaceId || !module) return;
    setError(null);
    try {
      const [runBody, findingBody] = await Promise.all([
        apiFetch<{ items: ModuleRun[] }>(`/api/v1/runs?workspaceId=${workspaceId}&limit=50`),
        apiFetch<{ items: Finding[] }>(
          `/api/v1/findings?workspaceId=${workspaceId}&module=${module}`
        ),
      ]);
      setRuns(runBody.items.filter((run) => run.totals[module] !== undefined));
      setFindings(findingBody.items);
    } catch (caught) {
      setError(caught as ApiError);
    }
  }, [module, workspaceId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!module) {
    return (
      <Empty
        title={fr ? "Module inconnu" : "Unknown module"}
        body={
          fr
            ? "PROOFCORE a six modules : WORLD, FLOW, EXIT, FAIL, CLEAN et OFFENSE."
            : "PROOFCORE has six modules: WORLD, FLOW, EXIT, FAIL, CLEAN and OFFENSE."
        }
        tester="lost"
      />
    );
  }

  const meta = MODULES[module];
  const Icon = meta.icon;

  if (error) return <ErrorState error={error} onRetry={() => void load()} />;
  // No workspace selected means the fetch never started. Saying "loading" forever is a
  // lie the user cannot act on; name the real state instead.
  if (!workspaceId) {
    return (
      <Empty title={t("ws.noWorkspace.title")} body={t("ws.noWorkspace.body")} tester="empty" />
    );
  }
  if (!runs)
    return (
      <Loading
        label={fr ? `Chargement de l'activité ${meta.name}…` : `Loading ${meta.name} activity…`}
      />
    );

  const latest = runs[0];
  const latestTotals = latest?.totals[module] ?? ZERO;
  const hasRun = Boolean(latest);

  return (
    <div className={`app-page app-module-page module-${module}`}>
      <section className="app-module-hero">
        <div className="app-module-hero-copy">
          <p className="app-eyebrow">
            {t("ws.module.eyebrow")} / 0{Object.keys(MODULES).indexOf(module) + 1}
          </p>
          <h1 className="app-display app-module-title">{meta.name}</h1>
          <p className="app-support">{t(meta.summary)}</p>
          <p className="app-module-state">
            {hasRun && latest
              ? t("ws.module.state.latest", {
                  module: meta.name,
                  status: latest.status.toLowerCase(),
                  time: relativeTime(latest.startedAt),
                })
              : t("ws.module.state.empty", { module: meta.name })}
          </p>
        </div>
        <div className="app-module-object-stage">
          <ModuleGlyph
            kind={module as "world" | "flow" | "exit" | "fail" | "clean"}
            tone={theme === "dark" ? "dark" : "ink"}
          />
        </div>
        {/* La fiche de contrôle. Sans exécution, elle n'affiche pas 0 : un zéro
            se lit comme une mesure (« tout est passé »), alors que rien n'a été
            mesuré. Elle affiche un tiret et le dit. */}
        <div className="app-module-figures" data-measured={hasRun ? "true" : "false"}>
          <p className="app-module-figures-head app-eyebrow">
            {hasRun ? t("ws.module.cases") : t("ws.module.latestNone")}
          </p>
          {(
            [
              { key: "passed", value: latestTotals.passed, tone: "pass" },
              { key: "failed", value: latestTotals.failed, tone: "fail" },
              { key: "skipped", value: latestTotals.skipped, tone: "skip" },
              { key: "warnings", value: latestTotals.warnings, tone: "warn" },
            ] as const
          ).map((fact) => (
            <div key={fact.key} className="app-fact" data-tone={fact.tone}>
              <span className="app-fact-label app-eyebrow">{t(`ws.module.${fact.key}`)}</span>
              <span className="app-fact-value">{hasRun ? fact.value : "—"}</span>
            </div>
          ))}
          {hasRun && latestTotals.total > 0 ? (
            <div
              className="app-module-record"
              aria-hidden
              title={t("ws.module.latestSummary", {
                passed: latestTotals.passed,
                failed: latestTotals.failed,
                skipped: latestTotals.skipped,
                warnings: latestTotals.warnings,
              })}
            >
              {(
                [
                  { tone: "pass", n: latestTotals.passed },
                  { tone: "fail", n: latestTotals.failed },
                  { tone: "skip", n: latestTotals.skipped },
                  { tone: "warn", n: latestTotals.warnings },
                ] as const
              ).map((seg) =>
                seg.n > 0 ? (
                  <span
                    key={seg.tone}
                    data-tone={seg.tone}
                    style={{ flexGrow: seg.n }}
                  />
                ) : null
              )}
            </div>
          ) : null}
        </div>
      </section>

      <section className="app-module-intro">
        <div>
          <p className="app-eyebrow">{t("ws.module.what")}</p>
          <p className="app-module-body">{t(meta.body)}</p>
        </div>
        <div className="app-module-run-state">
          <Icon size={16} aria-hidden />
          <span>
            {hasRun && latest
              ? t("ws.module.latestSummary", {
                  passed: latestTotals.passed,
                  failed: latestTotals.failed,
                  skipped: latestTotals.skipped,
                  warnings: latestTotals.warnings,
                })
              : t("ws.module.latestNone")}
          </span>
          {latest ? <StatusBadge status={latest.status} /> : null}
        </div>
      </section>

      {module === "flow" ? (
        <section className="mt-4 flex flex-wrap items-center gap-3 rounded-[var(--radius)] border border-black/10 px-4 py-3 app-module-ai-call">
          <RouteIcon size={18} className="shrink-0 text-primary" aria-hidden />
          <div className="min-w-0 flex-1 break-words">
            <p className="text-sm font-medium break-words">
              {fr
                ? "Construire le parcours, pas seulement le lire"
                : "Build the journey, not just read it"}
            </p>
            <p className="mt-0.5 text-xs leading-relaxed text-muted break-words">
              {fr
                ? "FLOW Studio enregistre les étapes, les revalide et les exécute dans un vrai navigateur quand ce déploiement en a un."
                : "FLOW Studio saves the steps, re-validates them and runs them in a real browser when this deployment has one."}
            </p>
          </div>
          <Link to="/app/flow" className="app-btn app-btn-primary app-btn-sm">
            <RouteIcon size={13} />
            {fr ? "Ouvrir FLOW Studio" : "Open FLOW Studio"}
            <ArrowRight size={13} />
          </Link>
        </section>
      ) : null}

      {/* The module says what was measured. The AI reads the code and says where and how
          to change it. That link is the difference between a dashboard and a fix. */}
      <section className="mt-4 flex flex-wrap items-center gap-3 rounded-[var(--radius)] border border-black/10 px-4 py-3 app-module-ai-call">
        <MessagesSquare size={18} className="shrink-0 text-primary" aria-hidden />
        <div className="min-w-0 flex-1 break-words">
          <p className="text-sm font-medium break-words">
            {fr ? "Passer du verdict à la correction" : "From verdict to correction"}
          </p>
          <p className="mt-0.5 text-xs leading-relaxed text-muted break-words">
            {fr
              ? `L'IA lit les fichiers du projet, cite la ligne et propose le changement. Le résultat ${meta.name} reste la mesure de référence.`
              : `AI reads the project files, names the line and proposes the change. The ${meta.name} result stays the measurement of record.`}
          </p>
        </div>
        <Link
          to={`/app/ai?context=module&module=${module}&label=${encodeURIComponent(meta.name)}`}
          className="app-btn app-btn-sm"
        >
          <MessageSquare size={13} />
          {fr ? "Questionner ce module" : "Ask about this module"}
        </Link>
        <Link
          to={latest?.projectId ? `/app/projects/${latest.projectId}?tab=ai` : "/app/projects"}
          className="app-btn app-btn-primary app-btn-sm"
        >
          <MessagesSquare size={13} />
          {fr ? "Auditer le code avec l'IA" : "Audit the code with AI"}
          <ArrowRight size={13} />
        </Link>
      </section>

      <div className="app-module-body-grid">
        <section className="app-workbench" aria-labelledby="module-runs-title">
          <header className="app-workbench-head">
            <div>
              <p className="app-eyebrow">02 / {t("ws.module.runs")}</p>
              <h2 id="module-runs-title" className="app-workbench-title">
                {t("ws.module.runs")}
              </h2>
              <p>{t("ws.module.runs.body")}</p>
            </div>
            <span className="app-count-mark">{runs.length}</span>
          </header>
          {runs.length === 0 ? (
            <Empty
              title={`${meta.name} has not run yet`}
              body={t(meta.body)}
              tester="working"
              action={
                // Two ways in, and the one that needs no install comes first: a module that
                // cannot be started from the browser reads as documentation, not as a tool.
                <div className="flex flex-wrap gap-2">
                  <Link to="/app/scan" className="app-btn app-btn-primary">
                    <ScanLine size={13} /> {t("ws.module.runNow")}
                  </Link>
                  <Link to="/app/projects" className="app-btn">
                    {t("ws.module.configure")} <ArrowRight size={13} />
                  </Link>
                </div>
              }
            />
          ) : (
            <div className="app-table-wrap">
              <table className="app-table">
                <thead>
                  <tr>
                    <th>{t("ws.module.project")}</th>
                    <th>{t("ws.module.status")}</th>
                    <th>{t("ws.module.started")}</th>
                    <th>{t("ws.module.duration")}</th>
                    <th>{t("ws.module.passFail")}</th>
                    <th>{fr ? "Rapport" : "Report"}</th>
                  </tr>
                </thead>
                <tbody>
                  {runs.map((run) => {
                    const totals = run.totals[module] ?? ZERO;
                    return (
                      <tr key={run.id}>
                        <td className="font-medium">{run.projectName}</td>
                        <td>
                          <StatusBadge status={run.status} />
                        </td>
                        <td className="text-muted">{relativeTime(run.startedAt)}</td>
                        <td className="text-muted">{duration(run.durationMs)}</td>
                        <td className="tabular-nums">
                          {totals.passed} / {totals.failed}
                        </td>
                        <td>
                          {run.reportId ? (
                            <a
                              className="inline-flex items-center gap-1 text-primary hover:underline"
                              href={`/api/v1/reports/${run.reportId}?workspaceId=${workspaceId}&format=download`}
                              download
                            >
                              <Download size={13} />
                              {fr ? "rapport" : "report"}
                            </a>
                          ) : (
                            <span className="text-muted">—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <aside className="app-module-side">
          <section className="app-command-sheet">
            <p className="app-eyebrow">03 / {t("ws.module.command")}</p>
            <h2>{t("ws.module.command")}</h2>
            <pre>
              <code>{meta.command}</code>
            </pre>
            <p>{t("ws.module.command.body")}</p>
            <Link to="/app/projects" className="app-btn">
              <Terminal size={14} /> {t("ws.module.projects")}
            </Link>
          </section>

          <section
            className="app-workbench app-findings-workbench"
            aria-labelledby="module-findings-title"
          >
            <header className="app-workbench-head">
              <div>
                <p className="app-eyebrow">04 / {t("ws.module.findings")}</p>
                <h2 id="module-findings-title" className="app-workbench-title">
                  {t("ws.module.findings")}
                </h2>
              </div>
              <span className="app-count-mark">{findings.length}</span>
            </header>
            {findings.length === 0 ? (
              <Empty
                title={t("ws.module.findings.none")}
                body={t("ws.module.findings.empty")}
                tester={false}
              />
            ) : (
              <ul className="app-failure-list">
                {findings.slice(0, 8).map((finding) => (
                  <li key={finding.id}>
                    <div className="app-finding-static">
                      <span className="app-failure-glyph" aria-hidden>
                        ×
                      </span>
                      <span className="min-w-0">
                        <span className="app-failure-title">{finding.title}</span>
                        <span className="app-failure-meta">
                          <span className="app-mono">{finding.code ?? "—"}</span> ·{" "}
                          {relativeTime(finding.detectedAt)}
                        </span>
                      </span>
                      <span className="app-badge app-badge-danger">
                        {finding.severity.toLowerCase()}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
            {/* Le bloc « avant / après » a été retiré : un commentaire CSS
                avait remplacé le commentaire JSX et s'affichait en clair, et
                ses promesses (« jusqu'à 10x », « 100 % des modules ») ne sont
                adossées à aucune mesure. */}
          </section>
        </aside>
      </div>
    </div>
  );
}
