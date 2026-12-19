import { decryptApiKey, encryptApiKey, hasEncryptionSecret } from "./ai-crypto.js";
import { HttpError } from "./http/errors.js";
import type { Services } from "./http/services.js";

/**
 * A workspace's GitHub account, on the server only.
 *
 * What the assistant may do with it is deliberately narrow: read the repository, and propose a
 * change as a new branch and a pull request. It never writes to an existing branch, never
 * merges, and never touches the workflows, which run with the repository's secrets.
 */

const API = "https://api.github.com";
const TIMEOUT_MS = 15_000;

export const LIMITS = {
  files: 30,
  fileBytes: 1_000_000,
  totalBytes: 3_000_000,
  treeEntries: 2_000,
  readBytes: 60_000,
} as const;

export interface RepositoryRef {
  owner: string;
  repo: string;
}

export interface Connection {
  login: string;
  method: "token" | "oauth";
  token: string;
}

export interface FileChange {
  path: string;
  /** The whole new content. Absent with `delete: true`. */
  content?: string;
  delete?: boolean;
}

type Fetch = typeof fetch;

export class GitHubError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string
  ) {
    super(message);
    this.name = "GitHubError";
  }
}

/** `https://github.com/owner/repo`, `owner/repo` or a clone address, and nothing else. */
export function parseRepository(raw: string): RepositoryRef | null {
  const value = raw.trim().replace(/\.git$/, "");
  const short = /^([A-Za-z0-9](?:[A-Za-z0-9-]{0,38}))\/([A-Za-z0-9._-]{1,100})$/.exec(value);
  if (short) return { owner: short[1] as string, repo: short[2] as string };
  const ssh = /^git@github\.com:([^/\s]+)\/([^/\s]+)$/.exec(value);
  if (ssh) return parseRepository(`${ssh[1]}/${ssh[2]}`);
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || !/^(www\.)?github\.com$/i.test(url.hostname)) return null;
    const [owner, repo] = url.pathname.split("/").filter(Boolean);
    return owner && repo ? parseRepository(`${owner}/${repo}`) : null;
  } catch {
    return null;
  }
}

/** A path inside the repository that the assistant may write. */
export function writablePath(path: string): string | null {
  const clean = path.trim().replace(/^\.\//, "");
  if (!clean || clean.length > 400 || clean.startsWith("/") || clean.includes("\\")) return null;
  const parts = clean.split("/");
  if (parts.some((part) => part === "" || part === "." || part === "..")) return null;
  if (parts[0] === ".git") return null;
  // Workflows run with the repository's secrets: a change there is a person's decision.
  if (/^\.github\/workflows\//i.test(clean)) return null;
  return clean;
}

export function githubClient(token: string, fetchImpl: Fetch = fetch) {
  const call = async <T>(path: string, init: RequestInit = {}): Promise<T> => {
    let response: Response;
    try {
      response = await fetchImpl(`${API}${path}`, {
        ...init,
        headers: {
          accept: "application/vnd.github+json",
          authorization: `Bearer ${token}`,
          "x-github-api-version": "2022-11-28",
          "user-agent": "PROOFCORE",
          ...(init.body ? { "content-type": "application/json" } : {}),
        },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      throw new GitHubError(502, "github_unreachable", "GitHub did not answer.");
    }
    if (response.ok) return (await response.json().catch(() => ({}))) as T;
    const body = (await response.json().catch(() => ({}))) as { message?: string };
    const said = typeof body.message === "string" ? body.message.slice(0, 200) : "";
    if (response.status === 401) {
      throw new GitHubError(401, "github_token_invalid", "GitHub refused the token.");
    }
    if (response.status === 403 || response.status === 429) {
      const limited = response.headers.get("x-ratelimit-remaining") === "0";
      throw new GitHubError(
        response.status,
        limited ? "github_rate_limited" : "github_forbidden",
        limited ? "GitHub's rate limit is reached for now." : `GitHub refused: ${said}`
      );
    }
    if (response.status === 404) {
      throw new GitHubError(404, "github_not_found", "Not found, or this token cannot see it.");
    }
    throw new GitHubError(response.status, "github_refused", `GitHub refused: ${said}`);
  };

  const at = ({ owner, repo }: RepositoryRef) =>
    `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;

  return {
    async whoami(): Promise<{ login: string }> {
      const user = await call<{ login?: string }>("/user");
      if (!user.login) throw new GitHubError(401, "github_token_invalid", "No account behind it.");
      return { login: user.login };
    },

    async repository(ref: RepositoryRef) {
      const info = await call<{
        full_name?: string;
        default_branch?: string;
        private?: boolean;
        permissions?: { push?: boolean };
      }>(at(ref));
      return {
        fullName: info.full_name ?? `${ref.owner}/${ref.repo}`,
        defaultBranch: info.default_branch ?? "main",
        private: info.private === true,
        canPush: info.permissions?.push === true,
      };
    },

    async tree(ref: RepositoryRef, branch: string) {
      const tree = await call<{
        tree?: { path: string; type: string; size?: number }[];
        truncated?: boolean;
      }>(`${at(ref)}/git/trees/${encodeURIComponent(branch)}?recursive=1`);
      const files = (tree.tree ?? []).filter((entry) => entry.type === "blob");
      return {
        files: files.slice(0, LIMITS.treeEntries).map((entry) => ({
          path: entry.path,
          bytes: entry.size ?? 0,
        })),
        truncated: tree.truncated === true || files.length > LIMITS.treeEntries,
      };
    },

    async file(ref: RepositoryRef, path: string, branch: string) {
      const encoded = path.split("/").map(encodeURIComponent).join("/");
      const file = await call<{
        content?: string;
        encoding?: string;
        size?: number;
        type?: string;
      }>(`${at(ref)}/contents/${encoded}?ref=${encodeURIComponent(branch)}`);
      if (file.type !== "file") {
        throw new GitHubError(422, "github_not_a_file", `${path} is not a file.`);
      }
      const text =
        file.encoding === "base64" && file.content
          ? Buffer.from(file.content, "base64").toString("utf8")
          : "";
      return {
        path,
        bytes: file.size ?? text.length,
        truncated: text.length > LIMITS.readBytes,
        content: text.slice(0, LIMITS.readBytes),
      };
    },

    /**
     * One commit on a new branch from the tip of `base`, then a pull request into `base`.
     * Nothing else is written: if the branch cannot be created, no pull request exists.
     */
    async propose(
      ref: RepositoryRef,
      input: { base: string; branch: string; message: string; title: string; body: string },
      files: FileChange[]
    ) {
      const head = await call<{ object?: { sha?: string } }>(
        `${at(ref)}/git/ref/heads/${encodeURIComponent(input.base)}`
      );
      const parent = head.object?.sha;
      if (!parent) throw new GitHubError(404, "github_not_found", `No branch ${input.base}.`);
      const commit = await call<{ tree?: { sha?: string } }>(`${at(ref)}/git/commits/${parent}`);
      const tree = await call<{ sha?: string }>(`${at(ref)}/git/trees`, {
        method: "POST",
        body: JSON.stringify({
          base_tree: commit.tree?.sha,
          tree: files.map((file) =>
            file.delete
              ? { path: file.path, mode: "100644", type: "blob", sha: null }
              : { path: file.path, mode: "100644", type: "blob", content: file.content ?? "" }
          ),
        }),
      });
      const created = await call<{ sha?: string }>(`${at(ref)}/git/commits`, {
        method: "POST",
        body: JSON.stringify({ message: input.message, tree: tree.sha, parents: [parent] }),
      });
      await call(`${at(ref)}/git/refs`, {
        method: "POST",
        body: JSON.stringify({ ref: `refs/heads/${input.branch}`, sha: created.sha }),
      });
      const pull = await call<{ number?: number; html_url?: string }>(`${at(ref)}/pulls`, {
        method: "POST",
        body: JSON.stringify({
          title: input.title,
          head: input.branch,
          base: input.base,
          body: input.body,
          maintainer_can_modify: true,
        }),
      });
      return { number: pull.number ?? 0, url: pull.html_url ?? "", commit: created.sha ?? "" };
    },
  };
}

/** The checks a change passes before anything is sent to GitHub. */
export function checkChanges(files: unknown): FileChange[] {
  if (!Array.isArray(files) || files.length === 0) {
    throw new HttpError(400, "no_changes", "Give at least one file to change.");
  }
  if (files.length > LIMITS.files) {
    throw new HttpError(400, "too_many_files", `At most ${LIMITS.files} files in one change.`);
  }
  let total = 0;
  const seen = new Set<string>();
  return files.map((raw) => {
    const item = (raw ?? {}) as Record<string, unknown>;
    const path = writablePath(String(item.path ?? ""));
    if (!path) {
      throw new HttpError(
        400,
        "path_refused",
        `"${String(item.path ?? "")}" cannot be written: outside the repository, in .git, or a workflow.`
      );
    }
    if (seen.has(path)) throw new HttpError(400, "path_twice", `${path} is given twice.`);
    seen.add(path);
    if (item.delete === true) return { path, delete: true };
    if (typeof item.content !== "string") {
      throw new HttpError(400, "content_required", `${path} needs its whole new content.`);
    }
    const bytes = Buffer.byteLength(item.content, "utf8");
    total += bytes;
    if (bytes > LIMITS.fileBytes || total > LIMITS.totalBytes) {
      throw new HttpError(400, "change_too_large", "This change is too large for one proposal.");
    }
    return { path, content: item.content };
  });
}

// ------------------------------------------------------------------ storage

export async function saveConnection(
  services: Services,
  input: {
    workspaceId: string;
    userId: string;
    login: string;
    method: "token" | "oauth";
    token: string;
  }
): Promise<void> {
  if (!hasEncryptionSecret(services.config)) {
    throw new HttpError(
      503,
      "encryption_not_configured",
      "This server cannot store a token safely yet."
    );
  }
  const cipher = await encryptApiKey(services.config, input.token);
  await services.db
    .prepare(
      `INSERT INTO github_connections (workspace_id, connected_by, login, method, token_cipher, created_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(workspace_id) DO UPDATE SET connected_by = excluded.connected_by,
         login = excluded.login, method = excluded.method, token_cipher = excluded.token_cipher,
         created_at = excluded.created_at`
    )
    .bind(
      input.workspaceId,
      input.userId,
      input.login,
      input.method,
      cipher,
      services.clock().toISOString()
    )
    .run();
}

export async function connectionStatus(services: Services, workspaceId: string) {
  return services.db
    .prepare("SELECT login, method, created_at FROM github_connections WHERE workspace_id = ?")
    .bind(workspaceId)
    .first<{ login: string; method: "token" | "oauth"; created_at: string }>();
}

export async function loadConnection(
  services: Services,
  workspaceId: string
): Promise<Connection | null> {
  const row = await services.db
    .prepare("SELECT login, method, token_cipher FROM github_connections WHERE workspace_id = ?")
    .bind(workspaceId)
    .first<{ login: string; method: "token" | "oauth"; token_cipher: string }>();
  if (!row) return null;
  return {
    login: row.login,
    method: row.method,
    token: await decryptApiKey(services.config, row.token_cipher),
  };
}

export async function projectRepository(
  services: Services,
  workspaceId: string,
  projectId: string
) {
  return services.db
    .prepare(
      `SELECT owner, repo, default_branch FROM project_repositories
       WHERE workspace_id = ? AND project_id = ?`
    )
    .bind(workspaceId, projectId)
    .first<{ owner: string; repo: string; default_branch: string }>();
}

/** What the assistant needs to touch a project's code, or why it cannot. */
export async function projectCode(
  services: Services,
  workspaceId: string,
  projectId: string,
  fetchImpl: Fetch = fetch
) {
  const repository = await projectRepository(services, workspaceId, projectId);
  if (!repository) {
    throw new HttpError(
      409,
      "repository_not_linked",
      "This project has no GitHub repository yet: add it on the project page."
    );
  }
  const connection = await loadConnection(services, workspaceId);
  if (!connection) {
    throw new HttpError(
      409,
      "github_not_connected",
      "GitHub is not connected to this workspace: connect it in the settings."
    );
  }
  return {
    ref: { owner: repository.owner, repo: repository.repo },
    defaultBranch: repository.default_branch,
    client: githubClient(connection.token, fetchImpl),
  };
}

export function branchName(title: string, random: () => string = randomSuffix): string {
  const slug = title
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return `proofcore/${slug || "fix"}-${random()}`;
}

function randomSuffix(): string {
  return [...globalThis.crypto.getRandomValues(new Uint8Array(3))]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

/** GitHub's own refusals, said as an HTTP answer the interface knows how to show. */
export function asHttpError(error: unknown): unknown {
  if (!(error instanceof GitHubError)) return error;
  const status = error.status === 401 ? 409 : error.status >= 500 ? 502 : error.status;
  return new HttpError(status, error.code, error.message);
}
