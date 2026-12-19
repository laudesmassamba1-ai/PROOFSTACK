import "./github.css";
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router";
import { apiFetch } from "../../lib/api.js";
import { errorText } from "../../lib/errorText.js";
import { formatDay } from "../../lib/format.js";

interface Answer {
  repository: { owner: string; repo: string; defaultBranch: string; url: string } | null;
  changes: {
    branch: string;
    number: number;
    url: string;
    title: string;
    files: number;
    createdAt: string;
  }[];
}

/** The repository behind a project, and the pull requests the assistant opened on it. */
export function ProjectRepository({
  workspaceId,
  projectId,
  fr,
}: {
  workspaceId: string;
  projectId: string;
  fr: boolean;
}) {
  const path = `/api/v1/workspaces/${workspaceId}/projects/${projectId}/repository`;
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ text: string; code: string | null } | null>(null);

  const load = useCallback(async () => {
    try {
      setAnswer(await apiFetch<Answer>(path, { cache: "no-store" }));
    } catch (caught) {
      setError({ text: errorText(caught, fr), code: (caught as { code?: string }).code ?? null });
    }
  }, [path, fr]);

  useEffect(() => {
    void load();
  }, [load]);

  const save = async (method: "PUT" | "DELETE") => {
    setBusy(true);
    setError(null);
    try {
      await apiFetch(path, {
        method,
        ...(method === "PUT" ? { body: { url: url.trim() } } : {}),
        timeoutMs: 20_000,
      });
      setUrl("");
      await load();
    } catch (caught) {
      setError({ text: errorText(caught, fr), code: (caught as { code?: string }).code ?? null });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="app-workbench">
      <header className="app-workbench-head">
        <div>
          <h2 className="app-workbench-title">{fr ? "Dépôt GitHub" : "GitHub repository"}</h2>
          <p className="gh-sub">
            {answer?.repository
              ? fr
                ? "L'assistant lit ce dépôt et propose ses corrections en pull request sur une nouvelle branche. Vous relisez et fusionnez."
                : "The assistant reads this repository and proposes fixes as pull requests on a new branch. You review and merge."
              : fr
                ? "Reliez le dépôt du projet pour que l'assistant puisse corriger le code."
                : "Link the project's repository so the assistant can fix the code."}
          </p>
        </div>
        {answer?.repository ? (
          <button
            type="button"
            className="app-btn"
            disabled={busy}
            onClick={() => void save("DELETE")}
          >
            {fr ? "Délier" : "Unlink"}
          </button>
        ) : null}
      </header>
      {answer?.repository ? (
        <p className="gh-repo">
          <a href={answer.repository.url} target="_blank" rel="noreferrer noopener">
            {answer.repository.owner}/{answer.repository.repo}
          </a>
          <span>
            {fr ? "branche principale" : "default branch"} {answer.repository.defaultBranch}
          </span>
        </p>
      ) : answer ? (
        <form
          className="gh-connect"
          onSubmit={(event) => {
            event.preventDefault();
            if (url.trim()) void save("PUT");
          }}
        >
          <label className="gh-connect-field">
            <span>{fr ? "Adresse du dépôt" : "Repository address"}</span>
            <input
              className="app-input"
              value={url}
              onChange={(event) => setUrl(event.target.value)}
              placeholder="https://github.com/organisation/projet"
              spellCheck={false}
            />
          </label>
          <button type="submit" className="app-btn app-btn-primary" disabled={busy || !url.trim()}>
            {busy
              ? fr
                ? "Vérification…"
                : "Checking…"
              : fr
                ? "Relier le dépôt"
                : "Link repository"}
          </button>
        </form>
      ) : null}
      {error ? (
        <p className="gh-error" role="alert">
          {error.text}{" "}
          {error.code === "github_not_connected" ? (
            <Link to="/app/settings#github">{fr ? "Ouvrir les réglages" : "Open settings"}</Link>
          ) : null}
        </p>
      ) : null}
      {answer && answer.changes.length > 0 ? (
        <ul className="gh-changes">
          {answer.changes.map((change) => (
            <li key={change.url}>
              <a href={change.url} target="_blank" rel="noreferrer noopener">
                #{change.number} {change.title}
              </a>
              <small>
                {change.files} {fr ? "fichier(s)" : "file(s)"} ·{" "}
                {formatDay(change.createdAt, fr ? "fr" : "en")}
              </small>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
