import { API_VERSION } from "@proofcore/contracts";
import { Hono } from "hono";
import { HttpError } from "../http/errors.js";
import type { AppEnv, Services } from "../http/services.js";

/**
 * Point d'accès du hub KICHUB (lecture seule).
 *
 * Le hub interroge ce point d'accès toutes les quinze minutes avec
 * `Authorization: Bearer <PROOFCORE_HUB_TOKEN>`. Sans secret configuré sur le Worker,
 * la route répond 503 ; sans le bon jeton, 401. Seuls des compteurs agrégés sortent :
 * aucun e-mail, aucun nom, aucun contenu de rapport.
 */

/** Comparaison à durée constante, sans dépendance à node:crypto. */
function memeJeton(a: string, b: string): boolean {
  if (a.length !== b.length || a.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export function hubRoutes(services: Services, options: { token?: string }): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  app.get("/hub/overview", async (c) => {
    const attendu = options.token?.trim() ?? "";
    if (!attendu) {
      throw new HttpError(
        503,
        "hub_not_configured",
        "PROOFCORE_HUB_TOKEN is not set on this deployment."
      );
    }
    const recu = (c.req.header("authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
    if (!memeJeton(recu, attendu)) {
      throw new HttpError(401, "hub_unauthorized", "A valid hub token is required.");
    }

    const compter = async (sql: string): Promise<number | null> => {
      try {
        const row = await services.db.prepare(sql).first<{ n: number }>();
        return row ? Number(row.n) : 0;
      } catch {
        return null;
      }
    };

    const [
      users,
      workspaces,
      projects,
      runs,
      findings,
      findingsOpen,
      reports,
      pageAudits,
      analyses,
      runs7d,
      users7d,
      workspaces7d,
    ] = await Promise.all([
      compter("SELECT COUNT(*) AS n FROM users"),
      compter("SELECT COUNT(*) AS n FROM workspaces"),
      compter("SELECT COUNT(*) AS n FROM projects WHERE deleted_at IS NULL"),
      compter("SELECT COUNT(*) AS n FROM test_runs"),
      compter("SELECT COUNT(*) AS n FROM findings"),
      compter("SELECT COUNT(*) AS n FROM findings WHERE status IN ('open', 'new', 'triaged')"),
      compter("SELECT COUNT(*) AS n FROM reports"),
      compter("SELECT COUNT(*) AS n FROM page_audits"),
      compter("SELECT COUNT(*) AS n FROM analyses"),
      compter("SELECT COUNT(*) AS n FROM test_runs WHERE created_at >= datetime('now', '-7 days')"),
      compter("SELECT COUNT(*) AS n FROM users WHERE created_at >= datetime('now', '-7 days')"),
      compter(
        "SELECT COUNT(*) AS n FROM workspaces WHERE created_at >= datetime('now', '-7 days')"
      ),
    ]);

    return c.json({
      service: "proofcore-api",
      apiVersion: API_VERSION,
      generatedAt: new Date(services.clock()).toISOString(),
      totaux: {
        utilisateurs: users,
        espaces: workspaces,
        projets: projects,
        executions: runs,
        rapports: reports,
        constats: findings,
        constats_ouverts: findingsOpen,
        audits_pages: pageAudits,
        analyses: analyses,
      },
      sept_derniers_jours: {
        executions: runs7d,
        nouveaux_utilisateurs: users7d,
        nouveaux_espaces: workspaces7d,
      },
    });
  });

  return app;
}
