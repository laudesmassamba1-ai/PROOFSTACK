import { Hono } from "hono";
import { z } from "zod";
import {
  asHttpError,
  connectionStatus,
  githubClient,
  loadConnection,
  parseRepository,
  projectRepository,
  saveConnection,
} from "../github.js";
import { HttpError } from "../http/errors.js";
import { readBody, requireUser, requireWorkspace } from "../http/guards.js";
import type { AppEnv, Services } from "../http/services.js";
import { oauthCredentials } from "../oauth.js";

const MANAGERS = ["owner", "admin"] as const;
const EDITORS = ["owner", "admin", "member"] as const;

const tokenSchema = z.object({ token: z.string().trim().min(20).max(400) }).strict();
const repositorySchema = z.object({ url: z.string().trim().min(3).max(300) }).strict();

/**
 * GitHub for a workspace: one account, and the repository behind each project.
 *
 * The token comes in once and never goes out again. Only owners and admins connect or
 * disconnect it; members link a project to a repository the account can write to.
 */
export function githubRoutes(
  services: Services,
  env: Record<string, string | undefined>,
  fetchImpl: typeof fetch = fetch
) {
  const app = new Hono<AppEnv>();
  app.use("*", async (c, next) => {
    await requireUser(c, services);
    await next();
  });

  const guarded = async <T>(work: () => Promise<T>): Promise<T> => {
    try {
      return await work();
    } catch (error) {
      throw asHttpError(error);
    }
  };

  app.get("/workspaces/:workspaceId/github", async (c) => {
    const { workspace } = await requireWorkspace(c, services, c.req.param("workspaceId"));
    const row = await connectionStatus(services, workspace.id);
    return c.json({
      connected: row !== null,
      login: row?.login ?? null,
      method: row?.method ?? null,
      connectedAt: row?.created_at ?? null,
      // Connecting through GitHub's own page needs the server's OAuth application.
      oauthAvailable: oauthCredentials(env, "github") !== null,
    });
  });

  app.put("/workspaces/:workspaceId/github", async (c) => {
    const { workspace } = await requireWorkspace(c, services, c.req.param("workspaceId"), MANAGERS);
    const { token } = await readBody(c, tokenSchema);
    const { login } = await guarded(() => githubClient(token, fetchImpl).whoami());
    const user = c.get("user");
    await saveConnection(services, {
      workspaceId: workspace.id,
      userId: user.id,
      login,
      method: "token",
      token,
    });
    await services.store.appendAudit({
      workspaceId: workspace.id,
      actor: user.id,
      action: "github.connected",
      detail: { login },
    });
    return c.json({ connected: true, login, method: "token" });
  });

  app.delete("/workspaces/:workspaceId/github", async (c) => {
    const { workspace } = await requireWorkspace(c, services, c.req.param("workspaceId"), MANAGERS);
    await services.db
      .prepare("DELETE FROM github_connections WHERE workspace_id = ?")
      .bind(workspace.id)
      .run();
    await services.store.appendAudit({
      workspaceId: workspace.id,
      actor: c.get("user").id,
      action: "github.disconnected",
      detail: {},
    });
    return c.json({ connected: false });
  });

  const projectOf = async (workspaceId: string, projectId: string) => {
    const project = await services.store.getProject(workspaceId, projectId);
    if (!project) throw new HttpError(404, "project_not_found", "No project with this id here.");
    return project;
  };

  app.get("/workspaces/:workspaceId/projects/:projectId/repository", async (c) => {
    const { workspace } = await requireWorkspace(c, services, c.req.param("workspaceId"));
    const project = await projectOf(workspace.id, c.req.param("projectId"));
    const linked = await projectRepository(services, workspace.id, project.id);
    const changes = await services.db
      .prepare(
        `SELECT branch, pull_number, pull_url, title, files, created_at FROM repository_changes
         WHERE workspace_id = ? AND project_id = ? ORDER BY created_at DESC LIMIT 20`
      )
      .bind(workspace.id, project.id)
      .all<{
        branch: string;
        pull_number: number;
        pull_url: string;
        title: string;
        files: number;
        created_at: string;
      }>();
    return c.json({
      repository: linked
        ? {
            owner: linked.owner,
            repo: linked.repo,
            defaultBranch: linked.default_branch,
            url: `https://github.com/${linked.owner}/${linked.repo}`,
          }
        : null,
      changes: changes.map((row) => ({
        branch: row.branch,
        number: row.pull_number,
        url: row.pull_url,
        title: row.title,
        files: row.files,
        createdAt: row.created_at,
      })),
    });
  });

  app.put("/workspaces/:workspaceId/projects/:projectId/repository", async (c) => {
    const { workspace } = await requireWorkspace(c, services, c.req.param("workspaceId"), EDITORS);
    const project = await projectOf(workspace.id, c.req.param("projectId"));
    const { url } = await readBody(c, repositorySchema);
    const ref = parseRepository(url);
    if (!ref) {
      throw new HttpError(
        400,
        "repository_invalid",
        "Give a GitHub address: github.com/owner/repo."
      );
    }
    const connection = await loadConnection(services, workspace.id);
    if (!connection) {
      throw new HttpError(
        409,
        "github_not_connected",
        "Connect GitHub to this workspace first, in the settings."
      );
    }
    const info = await guarded(() => githubClient(connection.token, fetchImpl).repository(ref));
    if (!info.canPush) {
      throw new HttpError(
        403,
        "repository_read_only",
        `The account ${connection.login} cannot write to ${info.fullName}.`
      );
    }
    await services.db
      .prepare(
        `INSERT INTO project_repositories (project_id, workspace_id, owner, repo, default_branch, created_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(project_id) DO UPDATE SET owner = excluded.owner, repo = excluded.repo,
           default_branch = excluded.default_branch, created_at = excluded.created_at`
      )
      .bind(
        project.id,
        workspace.id,
        ref.owner,
        ref.repo,
        info.defaultBranch,
        services.clock().toISOString()
      )
      .run();
    return c.json({
      repository: {
        owner: ref.owner,
        repo: ref.repo,
        defaultBranch: info.defaultBranch,
        url: `https://github.com/${ref.owner}/${ref.repo}`,
      },
    });
  });

  app.delete("/workspaces/:workspaceId/projects/:projectId/repository", async (c) => {
    const { workspace } = await requireWorkspace(c, services, c.req.param("workspaceId"), EDITORS);
    const project = await projectOf(workspace.id, c.req.param("projectId"));
    await services.db
      .prepare("DELETE FROM project_repositories WHERE workspace_id = ? AND project_id = ?")
      .bind(workspace.id, project.id)
      .run();
    return c.json({ repository: null });
  });

  return app;
}
