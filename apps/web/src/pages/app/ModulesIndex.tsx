import { ArrowRight } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router";
import { ErrorState } from "../../components/app/ui.js";
import { ModuleShape } from "../../components/brand/ModuleShape.js";
import { StatusMark, type Verdict } from "../../components/v2/StatusMark.js";
import { useI18n } from "../../i18n/index.js";
import { PageHeader } from "../../layouts/AppLayout.js";
import { type ApiError, apiFetch } from "../../lib/api.js";
import { ALL_MODULES, MODULE_COPY } from "../../lib/modules.js";
import { useAutoRefresh } from "../../lib/refresh.js";
import { useSession } from "../../lib/session.js";

interface ModuleRecord {
  module: string;
  passed: number;
  failed: number;
  warnings: number;
  errors: number;
  lastRunAt?: string;
  /** Run by a free analysis, which keeps its result for the full report. */
  withheld?: boolean;
}

/** The checks, each one startable on its own. */
export function ModulesIndexPage() {
  const { workspaceId } = useSession();
  const { locale } = useI18n();
  const fr = locale === "fr";
  const [records, setRecords] = useState<ModuleRecord[]>([]);
  const [error, setError] = useState<ApiError | Error | null>(null);

  const load = useCallback(async () => {
    if (!workspaceId) return;
    setError(null);
    try {
      const body = await apiFetch<{ modules: ModuleRecord[] }>(
        `/api/v1/overview?workspaceId=${workspaceId}`
      );
      setRecords(body.modules);
    } catch (caught) {
      setError(caught as ApiError);
    }
  }, [workspaceId]);

  useAutoRefresh(load);
  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="app-page">
      <PageHeader
        title={fr ? "Contrôles" : "Checks"}
        description={
          fr
            ? "Chaque contrôle répond à une question et se lance seul. Vous pouvez aussi tout lancer d'un coup."
            : "Each check answers one question and runs on its own. You can also run everything at once."
        }
        actions={
          <Link to="/app/start?modules=" className="app-btn app-btn-primary">
            {fr ? "Tout lancer" : "Run everything"}
          </Link>
        }
      />
      {error ? <ErrorState error={error} onRetry={() => void load()} /> : null}
      <ul className="ws-module-list">
        {ALL_MODULES.map((module) => {
          const record = records.find((item) => item.module === module);
          const verdict: Verdict = !record?.lastRunAt
            ? "untested"
            : record.failed > 0 || record.errors > 0
              ? "fail"
              : record.warnings > 0
                ? "warn"
                : "pass";
          const info = MODULE_COPY[module];
          return (
            <li key={module} className="ws-panel ws-module-item" data-verdict={verdict}>
              <ModuleShape module={module} size={64} outline={verdict === "untested"} />
              <div>
                <h2>
                  <Link to={`/app/modules/${module}`}>{info.name[locale]}</Link>{" "}
                  <span className="ws-code">{module.toUpperCase()}</span>
                </h2>
                <p className="ws-module-item-question">{info.question[locale]}</p>
                <p className="ws-muted">{info.body[locale]}</p>
              </div>
              <div className="ws-module-item-end">
                {verdict === "untested" && record?.withheld ? (
                  <Link to="/app/billing" className="ws-muted">
                    {fr ? "Testé : voir le rapport complet" : "Tested: see the full report"}
                  </Link>
                ) : (
                  <StatusMark verdict={verdict} locale={locale} />
                )}
                <Link
                  to={`/app/modules/${module}`}
                  className="app-btn"
                  aria-label={
                    fr ? `Lancer le contrôle ${info.name.fr}` : `Run the ${info.name.en} check`
                  }
                >
                  {fr ? "Lancer" : "Run"}
                  <ArrowRight size={16} aria-hidden="true" />
                </Link>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
