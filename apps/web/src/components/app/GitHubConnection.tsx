import "./github.css";
import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "../../lib/api.js";
import { errorText } from "../../lib/errorText.js";

interface Status {
  connected: boolean;
  login: string | null;
  method: "token" | "oauth" | null;
  connectedAt: string | null;
}

/** The page where GitHub makes a fine-grained token: the person picks the repositories. */
const NEW_TOKEN = "https://github.com/settings/personal-access-tokens/new";

/**
 * One GitHub account per workspace. The token is sent once and never shown again: the page
 * only ever knows the account's name.
 */
export function GitHubConnection({
  workspaceId,
  canManage,
  fr,
}: {
  workspaceId: string;
  canManage: boolean;
  fr: boolean;
}) {
  const [status, setStatus] = useState<Status | null>(null);
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setStatus(
        await apiFetch<Status>(`/api/v1/workspaces/${workspaceId}/github`, { cache: "no-store" })
      );
    } catch (caught) {
      setError(errorText(caught, fr));
    }
  }, [workspaceId, fr]);

  useEffect(() => {
    void load();
  }, [load]);

  const connect = async () => {
    setBusy(true);
    setError(null);
    try {
      await apiFetch(`/api/v1/workspaces/${workspaceId}/github`, {
        method: "PUT",
        body: { token: token.trim() },
        timeoutMs: 20_000,
      });
      setToken("");
      await load();
    } catch (caught) {
      setError(errorText(caught, fr));
    } finally {
      setBusy(false);
    }
  };

  const disconnect = async () => {
    setBusy(true);
    setError(null);
    try {
      await apiFetch(`/api/v1/workspaces/${workspaceId}/github`, { method: "DELETE" });
      await load();
    } catch (caught) {
      setError(errorText(caught, fr));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="ws-panel scr-flush">
      <div className="scr-line">
        <div>
          <p>GitHub</p>
          <small>
            {status?.connected
              ? fr
                ? `Relié au compte ${status.login}. L'assistant peut lire le code des projets reliés à un dépôt et proposer des corrections en pull request ; il ne fusionne jamais.`
                : `Connected as ${status.login}. The assistant can read the code of linked projects and propose fixes as pull requests; it never merges.`
              : fr
                ? "Reliez GitHub pour que l'assistant lise le code de vos projets et propose ses corrections en pull request, sur une nouvelle branche."
                : "Connect GitHub so the assistant can read your projects' code and propose its fixes as pull requests, on a new branch."}
          </small>
        </div>
        {status?.connected && canManage ? (
          <button type="button" className="app-btn" disabled={busy} onClick={disconnect}>
            {fr ? "Déconnecter" : "Disconnect"}
          </button>
        ) : null}
      </div>
      {status && !status.connected && canManage ? (
        <form
          className="scr-line gh-connect"
          onSubmit={(event) => {
            event.preventDefault();
            if (token.trim().length >= 20) void connect();
          }}
        >
          <label className="gh-connect-field">
            <span>{fr ? "Jeton GitHub (accès limité)" : "GitHub token (fine-grained)"}</span>
            <input
              className="app-input"
              type="password"
              autoComplete="off"
              spellCheck={false}
              value={token}
              onChange={(event) => setToken(event.target.value)}
              placeholder="github_pat_…"
            />
            <small>
              {fr ? "Créez-le sur " : "Create it on "}
              <a href={NEW_TOKEN} target="_blank" rel="noreferrer noopener">
                {fr ? "cette page GitHub" : "this GitHub page"}
              </a>
              {fr
                ? " : choisissez les dépôts, avec « Contents » et « Pull requests » en lecture et écriture. Il ne s'affichera plus ici."
                : ": choose the repositories, with “Contents” and “Pull requests” set to read and write. It will not be shown here again."}
            </small>
          </label>
          <button
            type="submit"
            className="app-btn app-btn-primary"
            disabled={busy || token.trim().length < 20}
          >
            {busy ? (fr ? "Vérification…" : "Checking…") : fr ? "Relier GitHub" : "Connect GitHub"}
          </button>
        </form>
      ) : null}
      {error ? (
        <p className="gh-error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
