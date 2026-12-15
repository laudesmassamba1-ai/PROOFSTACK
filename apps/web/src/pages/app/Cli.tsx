import { ArrowRight, Check, Copy, SquareTerminal, Terminal } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router";
import { ErrorState, Loading, StatusBadge } from "../../components/app/ui.js";
import { useI18n } from "../../i18n/index.js";
import { PageHeader } from "../../layouts/AppLayout.js";
import { type ApiError, apiFetch } from "../../lib/api.js";
import { relativeTime } from "../../lib/format.js";
import { useSession } from "../../lib/session.js";

interface Project {
  id: string;
  name: string;
  baseUrl: string;
  environment: string;
  lastRunAt?: string;
  lastRunStatus?: string;
}

type CopyText = { fr: string; en: string };

const STEPS: { title: CopyText; body: CopyText; command: string }[] = [
  {
    title: { fr: "Installer", en: "Install" },
    body: {
      fr: "Il faut Node. Sans Node, la page de téléchargement propose un installateur.",
      en: "You need Node. Without it, the download page has an installer.",
    },
    command: "npm i -g proofcore\nproofcore --version",
  },
  {
    title: { fr: "Configurer", en: "Configure" },
    body: {
      fr: "Dans le dossier de votre application. Visez localhost ou la préproduction.",
      en: "In your application's folder. Aim at localhost or staging.",
    },
    command: "proofcore init\nproofcore doctor\nproofcore validate",
  },
  {
    title: { fr: "Vérifier, puis envoyer", en: "Check, then send" },
    body: {
      fr: "Les contrôles tournent chez vous. Seule la seconde commande envoie le résultat ici.",
      en: "The checks run on your side. Only the second command sends the result here.",
    },
    command: "proofcore test --module world,flow,exit\nproofcore sync",
  },
];

const CLI_FACTS: CopyText[] = [
  {
    fr: "Il tourne sur votre machine ou dans votre CI, jamais dans ce navigateur.",
    en: "It runs on your machine or in your CI, never in this browser.",
  },
  {
    fr: "Rien n'est envoyé sans la commande sync.",
    en: "Nothing is sent without the sync command.",
  },
  {
    fr: "Chaque échec donne la commande qui le reproduit.",
    en: "Each failure comes with the command that reproduces it.",
  },
];

export function Cli() {
  const { workspaceId } = useSession();
  const { locale, t } = useI18n();
  const fr = locale === "fr";
  const pick = (copy: CopyText) => (fr ? copy.fr : copy.en);
  const [projects, setProjects] = useState<Project[] | null>(null);
  const [error, setError] = useState<ApiError | Error | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!workspaceId) return;
    setError(null);
    try {
      const body = await apiFetch<{ items: Project[] }>(
        `/api/v1/projects?workspaceId=${workspaceId}`
      );
      setProjects(body.items);
    } catch (caught) {
      setError(caught as ApiError);
    }
  }, [workspaceId]);

  useEffect(() => {
    void load();
  }, [load]);

  const copy = async (value: string): Promise<void> => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(value);
      window.setTimeout(() => setCopied(null), 1600);
    } catch {
      setCopied(null);
    }
  };

  if (error) return <ErrorState error={error} onRetry={() => void load()} />;
  if (!projects) return <Loading label={t("ws.cli.checking")} />;

  const latest = [...projects]
    .filter((project) => project.lastRunAt)
    .sort((a, b) => (a.lastRunAt ?? "").localeCompare(b.lastRunAt ?? ""))
    .at(-1);

  return (
    <div className="scr ws-enter">
      <PageHeader
        title="CLI"
        description={
          fr
            ? "Les mêmes contrôles, lancés depuis votre machine ou votre CI. Les résultats n'arrivent ici que si vous les envoyez."
            : "The same checks, run from your machine or your CI. Results only reach this page when you send them."
        }
        actions={
          <>
            {window.proofcoreDesktop ? (
              <Link to="/app/ai/local" className="app-btn">
                <SquareTerminal size={16} /> {t("ws.cli.docs.agent")}
              </Link>
            ) : null}
            <Link to="/app/cli/docs" className="app-btn">
              <Terminal size={16} /> {t("ws.cli.docs")}
            </Link>
          </>
        }
      />

      <section className="ws-panel scr-flush" aria-label={t("ws.cli.connection")}>
        {projects.length === 0 ? (
          <div className="scr-line">
            <div>
              <p>{t("ws.cli.noProject")}</p>
              <small>{t("ws.cli.noProject.body")}</small>
            </div>
            <Link to="/app/projects" className="app-btn app-btn-primary">
              {t("ws.cli.create")} <ArrowRight size={16} />
            </Link>
          </div>
        ) : (
          <>
            <div className="scr-line">
              <div>
                <p>
                  {latest ? t("ws.cli.lastUpload", { project: latest.name }) : t("ws.cli.noRun")}
                </p>
                <small>
                  {latest?.lastRunAt
                    ? t("ws.cli.lastUpload.body", { time: relativeTime(latest.lastRunAt) })
                    : fr
                      ? "Créez un jeton, lancez les contrôles, puis synchronisez."
                      : "Create a token, run the checks, then sync."}
                </small>
              </div>
              {latest?.lastRunStatus ? <StatusBadge status={latest.lastRunStatus} /> : null}
            </div>
            <div className="scr-line">
              <div>
                <p>{t("ws.cli.token")}</p>
                <small>
                  {fr
                    ? "Un par projet, affiché une seule fois. Rangez-le dans les secrets de votre CI."
                    : "One per project, shown once. Keep it in your CI secrets."}
                </small>
              </div>
              <Link
                to={latest ? `/app/projects/${latest.id}?tab=runs` : "/app/projects"}
                className="app-btn"
              >
                {fr ? "Créer un jeton" : "Create a token"}
              </Link>
            </div>
          </>
        )}
      </section>

      <section className="scr-section" aria-labelledby="cli-steps-title">
        <header className="scr-head">
          <h2 id="cli-steps-title">{fr ? "Trois étapes" : "Three steps"}</h2>
        </header>
        <ol className="scr-rail">
          {STEPS.map((step, index) => (
            <li key={step.command}>
              <span className="flow-node" aria-hidden>
                {index + 1}
              </span>
              <div>
                <h3>{pick(step.title)}</h3>
                <p>{pick(step.body)}</p>
              </div>
              <div className="scr-code">
                <pre>{step.command}</pre>
                <button
                  type="button"
                  className="ws-icon"
                  onClick={() => void copy(step.command)}
                  aria-label={t("ws.cli.copy", { title: pick(step.title) })}
                >
                  {copied === step.command ? <Check size={18} /> : <Copy size={18} />}
                </button>
              </div>
            </li>
          ))}
        </ol>
        <p className="sr-only" role="status">
          {copied ? t("ws.cli.copied") : ""}
        </p>
      </section>

      <div className="scr-pair">
        <section className="scr-section" aria-labelledby="cli-what-title">
          <header className="scr-head">
            <h2 id="cli-what-title">{t("ws.cli.what")}</h2>
          </header>
          <ul className="scr-limits">
            {CLI_FACTS.map((fact) => (
              <li key={fact.en}>{pick(fact)}</li>
            ))}
          </ul>
        </section>

        <section className="scr-section" aria-labelledby="cli-trouble-title">
          <header className="scr-head">
            <h2 id="cli-trouble-title">{fr ? "Si ça bloque" : "If it gets stuck"}</h2>
          </header>
          <dl className="scr-answers">
            <div>
              <dt>{t("ws.cli.trouble.command.title")}</dt>
              <dd>
                {fr
                  ? "Le dossier des paquets globaux de npm manque dans votre PATH. Ajoutez celui que donne"
                  : "npm's global folder is missing from your PATH. Add the one printed by"}{" "}
                <code>npm config get prefix</code>.
              </dd>
            </div>
            <div>
              <dt>{t("ws.cli.trouble.sync.title")}</dt>
              <dd>
                {t("ws.cli.trouble.sync.body")} <code>PROOFCORE_PROJECT_TOKEN</code>.
              </dd>
            </div>
            <div>
              <dt>{t("ws.cli.trouble.api.title")}</dt>
              <dd>
                {t("ws.cli.trouble.api.body")} <code>VITE_API_URL</code>{" "}
                {t("ws.cli.trouble.api.body2")} <code>PROOFCORE_API_URL</code>{" "}
                {t("ws.cli.trouble.api.body3")}
              </dd>
            </div>
            <div>
              <dt>{t("ws.cli.trouble.upload.title")}</dt>
              <dd>
                <code>test</code> {t("ws.cli.trouble.upload.body")} <code>sync</code>{" "}
                {t("ws.cli.trouble.upload.body2")}
              </dd>
            </div>
          </dl>
        </section>
      </div>

      {projects.length > 0 ? (
        <section className="scr-section" aria-labelledby="cli-projects-title">
          <header className="scr-head">
            <h2 id="cli-projects-title">{fr ? "Projets" : "Projects"}</h2>
          </header>
          <div className="scr-actions">
            {projects.map((project) => (
              <Link
                key={project.id}
                to={`/app/projects/${project.id}`}
                className="app-btn app-btn-sm scr-wrap"
              >
                {project.name}
              </Link>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}
