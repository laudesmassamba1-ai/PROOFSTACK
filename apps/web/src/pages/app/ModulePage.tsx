import { ArrowRight, Check, Copy, MessageSquareText } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { Empty, ErrorState, Loading, StatusBadge } from "../../components/app/ui.js";
import { PaintedShape } from "../../components/brand/PaintedShape.js";
import { ScanField } from "../../components/v2/ScanField.js";
import { StatusMark, type Verdict } from "../../components/v2/StatusMark.js";
import { useI18n } from "../../i18n/index.js";
import { type ApiError, apiFetch } from "../../lib/api.js";
import { openAssistant } from "../../lib/assistant.js";
import { relativeTime } from "../../lib/format.js";
import { type AnyModule, isModule, MODULE_COPY, scanPath } from "../../lib/modules.js";
import { useAutoRefresh } from "../../lib/refresh.js";
import { useSession } from "../../lib/session.js";

interface ModuleRun {
  id: string;
  projectId: string;
  projectName: string;
  status: string;
  startedAt: string;
  totals: Record<
    string,
    { passed: number; failed: number; warnings: number; skipped: number; total: number }
  >;
}

interface Finding {
  id: string;
  title: string;
  status: string;
  fingerprint: string | null;
  detectedAt: string;
}

interface Control {
  id: string;
  module: string;
  title: string;
  objective: string;
}

/** One check: what it looks at, a field that runs it alone, and what it found so far. */
export function ModulePage() {
  const { module: raw } = useParams();
  const requested = (raw ?? "").toLowerCase();
  const { locale } = useI18n();
  const fr = locale === "fr";
  if (!isModule(requested)) {
    return (
      <Empty
        title={fr ? "Ce contrôle n'existe pas" : "This check does not exist"}
        body={
          fr
            ? "Choisissez un contrôle dans la liste pour voir ce qu'il regarde."
            : "Pick a check from the list to see what it looks at."
        }
        action={
          <Link to="/app/modules" className="app-btn app-btn-primary">
            {fr ? "Voir les contrôles" : "See the checks"}
          </Link>
        }
      />
    );
  }
  // Keyed: switching module starts clean instead of flashing the previous one's numbers.
  return <ModuleView key={requested} module={requested} />;
}

function ModuleView({ module }: { module: AnyModule }) {
  const { workspaceId } = useSession();
  const { locale, t } = useI18n();
  const fr = locale === "fr";
  const navigate = useNavigate();
  const info = MODULE_COPY[module];
  const [runs, setRuns] = useState<ModuleRun[] | null>(null);
  const [findings, setFindings] = useState<{ items: Finding[]; total: number }>({
    items: [],
    total: 0,
  });
  const [controls, setControls] = useState<Control[]>([]);
  const [error, setError] = useState<ApiError | Error | null>(null);
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    if (!workspaceId) return;
    setError(null);
    try {
      const [runBody, findingBody] = await Promise.all([
        apiFetch<{ items: ModuleRun[] }>(`/api/v1/runs?workspaceId=${workspaceId}&limit=50`),
        apiFetch<{ items: Finding[]; total: number }>(
          `/api/v1/findings?workspaceId=${workspaceId}&module=${module}&open=1&limit=8`
        ),
      ]);
      setRuns(runBody.items.filter((run) => run.totals[module] !== undefined));
      setFindings(findingBody);
    } catch (caught) {
      setError(caught as ApiError);
    }
  }, [module, workspaceId]);

  useAutoRefresh(load);
  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => {
    let alive = true;
    void apiFetch<{ items: Control[] }>(`/api/v1/controls?locale=${locale}`)
      .then((body) => alive && setControls(body.items.filter((item) => item.module === module)))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [locale, module]);

  if (!workspaceId)
    return <Empty title={t("ws.noWorkspace.title")} body={t("ws.noWorkspace.body")} />;

  const latest = runs?.[0];
  const totals = latest?.totals[module];
  const verdict: Verdict =
    !totals || totals.passed + totals.failed + totals.warnings === 0
      ? "untested"
      : totals.failed > 0
        ? "fail"
        : totals.warnings > 0
          ? "warn"
          : "pass";

  return (
    <div className="app-page ws-module ws-enter" data-verdict={verdict}>
      <section className="ws-module-hero">
        <div>
          <h1 className="app-page-title">
            {info.name[locale]} <span className="ws-code">{module.toUpperCase()}</span>
          </h1>
          <p className="ws-module-question">{info.question[locale]}</p>
          <p className="ws-muted">{info.body[locale]}</p>
          <ScanField
            label={fr ? "Lancer ce contrôle seul" : "Run this check on its own"}
            note={
              fr
                ? "Seul ce contrôle tourne. Les autres ne sont ni lancés ni comptés."
                : "Only this check runs. The others are neither run nor counted."
            }
            onScan={(url) => navigate(scanPath(url, [module]), { state: { run: true } })}
          />
        </div>
        <div className="ws-module-stage" aria-hidden="true">
          <PaintedShape
            key={`${module}-${verdict}`}
            module={module}
            size={320}
            share={verdict === "untested" ? 0 : 1}
            pigment={verdict === "fail" || verdict === "untested" ? "red" : "paper"}
            className="paint-in"
          />
        </div>
      </section>

      {error ? <ErrorState error={error} onRetry={() => void load()} /> : null}

      <div className="ws-module-grid">
        <div className="ws-stack">
          <section className="ws-panel" aria-labelledby="module-last">
            <header className="ws-panel-head">
              <h2 id="module-last">{fr ? "Dernier résultat" : "Latest result"}</h2>
              <StatusMark verdict={verdict} locale={locale} />
            </header>
            {!runs && !error ? (
              <Loading label={fr ? "Lecture des résultats" : "Reading the results"} />
            ) : latest && totals ? (
              <>
                <dl className="ws-figures">
                  {(
                    [
                      ["fail", totals.failed, fr ? "Échecs" : "Failed"],
                      ["warn", totals.warnings, fr ? "Alertes" : "Warnings"],
                      ["pass", totals.passed, fr ? "Réussis" : "Passed"],
                      ["untested", totals.skipped, fr ? "Non testés" : "Not tested"],
                    ] as const
                  ).map(([tone, value, name]) => (
                    <div key={tone} data-verdict={value > 0 ? tone : undefined}>
                      <dt>{name}</dt>
                      <dd>{value}</dd>
                    </div>
                  ))}
                </dl>
                <p className="ws-muted">
                  {latest.projectName}, {relativeTime(latest.startedAt)}
                </p>
              </>
            ) : (
              <p className="ws-panel-empty">
                {fr
                  ? "Ce contrôle n'a jamais tourné dans cet espace. Donnez une adresse ci-dessus pour obtenir un premier résultat."
                  : "This check has never run in this workspace. Give an address above to get a first result."}
              </p>
            )}
          </section>

          {findings.total > 0 ? (
            <section className="ws-panel" aria-labelledby="module-open">
              <header className="ws-panel-head">
                <h2 id="module-open">{fr ? "Points ouverts" : "Open points"}</h2>
                <span className="ws-count">{findings.total}</span>
              </header>
              <ul className="ws-rows ws-arrive">
                {findings.items.map((finding) => (
                  <li key={finding.id}>
                    <Link to="/app/remediations">
                      <span>
                        {controls.find(
                          (item) => `${item.module}:${item.id}` === finding.fingerprint
                        )?.title ?? finding.title}
                        <small>{relativeTime(finding.detectedAt)}</small>
                      </span>
                      <StatusMark
                        verdict={finding.status === "FAILED" ? "fail" : "warn"}
                        locale={locale}
                      />
                      <ArrowRight size={16} aria-hidden="true" />
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {runs && runs.length > 1 ? (
            <section className="ws-panel" aria-labelledby="module-history">
              <header className="ws-panel-head">
                <h2 id="module-history">{fr ? "Historique" : "History"}</h2>
              </header>
              <div className="app-table-wrap">
                <table className="app-table">
                  <thead>
                    <tr>
                      <th>{fr ? "Site" : "Site"}</th>
                      <th>{fr ? "Résultat" : "Result"}</th>
                      <th>{fr ? "Échecs" : "Failed"}</th>
                      <th>{fr ? "Quand" : "When"}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {runs.slice(0, 12).map((run) => (
                      <tr key={run.id}>
                        <td>
                          <Link to={`/app/projects/${run.projectId}`} className="app-row-link">
                            {run.projectName}
                          </Link>
                        </td>
                        <td>
                          <StatusBadge status={run.status} />
                        </td>
                        <td className="tabular-nums">{run.totals[module]?.failed ?? 0}</td>
                        <td className="text-muted">{relativeTime(run.startedAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          ) : null}
        </div>

        <aside className="ws-stack">
          <section className="ws-panel" aria-labelledby="module-what">
            <header className="ws-panel-head">
              <h2 id="module-what">{fr ? "Ce qui est contrôlé" : "What is checked"}</h2>
              {controls.length > 0 ? <span className="ws-count">{controls.length}</span> : null}
            </header>
            <ul className="ws-controls">
              {controls.map((control) => (
                <li key={control.id}>
                  <details>
                    <summary>{control.title}</summary>
                    <p>{control.objective}</p>
                  </details>
                </li>
              ))}
            </ul>
          </section>

          <section className="ws-panel" aria-labelledby="module-deeper">
            <h2 id="module-deeper">{fr ? "Aller plus loin" : "Go further"}</h2>
            <p className="ws-muted">{info.deeper[locale]}</p>
            {module === "flow" ? (
              <Link to="/app/flow" className="app-btn">
                {fr ? "Ouvrir l'éditeur de parcours" : "Open the journey editor"}
              </Link>
            ) : null}
            <div className="ws-command">
              <code>{info.command}</code>
              <button
                type="button"
                className="ws-icon"
                aria-label={fr ? "Copier la commande" : "Copy the command"}
                onClick={() => {
                  void navigator.clipboard?.writeText(info.command).then(() => {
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
            <button
              type="button"
              className="app-btn"
              onClick={() =>
                openAssistant({
                  message: fr
                    ? `Que vérifie le contrôle ${info.name.fr} et que dois-je corriger en premier ?`
                    : `What does the ${info.name.en} check look at, and what should I fix first?`,
                  context: { kind: "module", module },
                  label: info.name[locale],
                })
              }
            >
              <MessageSquareText size={16} aria-hidden="true" />
              {fr ? "Demander à l'assistant" : "Ask the assistant"}
            </button>
          </section>
        </aside>
      </div>
    </div>
  );
}
