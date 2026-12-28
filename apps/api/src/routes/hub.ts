import { API_VERSION } from "@proofcore/contracts";
import { Hono } from "hono";
import { HttpError } from "../http/errors.js";
import type { AppEnv, Services } from "../http/services.js";
import { analyserPourHub } from "../hub-analytics.js";
import { adminRoutes } from "./admin.js";

/**
 * Points d'accès du hub KICHUB, avec deux secrets séparés.
 *
 * - `GET /hub/overview`, jeton PROOFCORE_HUB_TOKEN : relevé toutes les heures. Seuls des
 *   compteurs agrégés sortent : aucun e-mail, aucun nom, aucun contenu de rapport.
 * - `/hub/admin/*`, jeton PROOFCORE_ADMIN_TOKEN : la console d'administration (clients,
 *   paiements, support, e-mails). Le hub vérifie qui demande et tient le journal ; ce
 *   secret ne quitte jamais son serveur.
 *
 * Sans secret configuré la route répond 503 ; sans le bon jeton, 401. Le jeton des
 * statistiques n'ouvre pas l'administration, même si quelqu'un met la même valeur aux deux.
 */

/** Ce jeton ouvre des données personnelles : une valeur courte ne protège rien. */
const LONGUEUR_MIN_ADMIN = 32;

/** Comparaison à durée constante, sans dépendance à node:crypto. */
function memeJeton(a: string, b: string): boolean {
  if (a.length !== b.length || a.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

const jetonRecu = (entete: string | undefined) => (entete ?? "").replace(/^Bearer\s+/i, "").trim();

export function hubRoutes(
  services: Services,
  options: { token?: string; adminToken?: string }
): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  app.route(
    "/hub/admin",
    adminRoutes(services, {
      viaHub: true,
      autoriser: async (c) => {
        const attendu = options.adminToken?.trim() ?? "";
        if (attendu.length < LONGUEUR_MIN_ADMIN || attendu === options.token?.trim()) {
          throw new HttpError(
            503,
            "hub_admin_not_configured",
            "PROOFCORE_ADMIN_TOKEN is missing, too short or equal to PROOFCORE_HUB_TOKEN."
          );
        }
        if (!memeJeton(jetonRecu(c.req.header("authorization")), attendu)) {
          throw new HttpError(401, "hub_unauthorized", "A valid hub token is required.");
        }
      },
    })
  );

  app.get("/hub/overview", async (c) => {
    const attendu = options.token?.trim() ?? "";
    if (!attendu) {
      throw new HttpError(
        503,
        "hub_not_configured",
        "PROOFCORE_HUB_TOKEN is not set on this deployment."
      );
    }
    if (!memeJeton(jetonRecu(c.req.header("authorization")), attendu)) {
      throw new HttpError(401, "hub_unauthorized", "A valid hub token is required.");
    }

    const maintenant = services.clock();
    const ilYa7Jours = new Date(maintenant.getTime() - 7 * 86_400_000).toISOString();
    const compter = async (sql: string, ...valeurs: unknown[]): Promise<number | null> => {
      try {
        const row = await services.db
          .prepare(sql)
          .bind(...valeurs)
          .first<{ n: number }>();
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
      analytique,
    ] = await Promise.all([
      compter("SELECT COUNT(*) AS n FROM users"),
      compter("SELECT COUNT(*) AS n FROM workspaces"),
      compter("SELECT COUNT(*) AS n FROM projects WHERE deleted_at IS NULL"),
      compter("SELECT COUNT(*) AS n FROM test_runs"),
      compter("SELECT COUNT(*) AS n FROM findings WHERE status IN ('FAILED', 'WARNING')"),
      compter("SELECT COUNT(*) AS n FROM findings WHERE status = 'FAILED'"),
      compter("SELECT COUNT(*) AS n FROM reports"),
      compter("SELECT COUNT(*) AS n FROM page_audits"),
      compter("SELECT COUNT(*) AS n FROM analyses"),
      compter("SELECT COUNT(*) AS n FROM test_runs WHERE started_at >= ?", ilYa7Jours),
      compter("SELECT COUNT(*) AS n FROM users WHERE created_at >= ?", ilYa7Jours),
      compter("SELECT COUNT(*) AS n FROM workspaces WHERE created_at >= ?", ilYa7Jours),
      analyserPourHub(services.db, maintenant),
    ]);

    return c.json({
      service: "proofcore-api",
      apiVersion: API_VERSION,
      generatedAt: maintenant.toISOString(),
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
      analytique,
    });
  });

  return app;
}
