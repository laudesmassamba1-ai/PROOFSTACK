import { ONBOARDING_SURFACE_STEPS } from "@proofcore/contracts";
import type { Database } from "./db/types.js";
import { nullableStr, num, type Row, str } from "./db/types.js";
import { buildOnboardingFunnel } from "./onboarding-funnel.js";

/**
 * Analyses agrégées pour le hub KICHUB : des nombres, jamais une personne.
 *
 * L'argent encaissé en mode d'essai (`sandbox`) est compté à part. Le mélanger au vrai
 * revenu ferait prendre une décision sur de l'argent qui n'existe pas.
 */

const FENETRE_JOURS = 30;
const JOUR_MS = 86_400_000;

export interface JourHub {
  jour: string;
  inscriptions: number;
  executions: number;
  analyses: number;
  paiements: number;
}

function derniersJours(maintenant: Date): string[] {
  return Array.from({ length: FENETRE_JOURS }, (_, i) =>
    new Date(maintenant.getTime() - (FENETRE_JOURS - 1 - i) * JOUR_MS).toISOString().slice(0, 10)
  );
}

export async function analyserPourHub(db: Database, maintenant: Date) {
  const jours = derniersJours(maintenant);
  const debut = `${jours[0]}T00:00:00.000Z`;
  const tous = (sql: string, ...valeurs: unknown[]) =>
    db
      .prepare(sql)
      .bind(...valeurs)
      .all<Row>();
  const parJour = async (table: string, colonne: string, condition = "1 = 1") => {
    const lignes = await tous(
      `SELECT substr(${colonne}, 1, 10) AS jour, COUNT(*) AS n FROM ${table}
        WHERE ${colonne} >= ? AND ${condition} GROUP BY 1`,
      debut
    );
    return new Map(lignes.map((l) => [str(l, "jour"), num(l, "n")]));
  };

  const [
    inscriptions,
    executions,
    analyses,
    paiements,
    revenus,
    etats,
    forfaits,
    parcours,
    evenements,
    courrier,
    support,
    webhooks,
  ] = await Promise.all([
    parJour("users", "created_at"),
    parJour("test_runs", "started_at"),
    parJour("analyses", "created_at"),
    parJour("payment_intents", "created_at", "credited = 1 AND provider <> 'sandbox'"),
    tous(
      `SELECT currency, provider = 'sandbox' AS essai, COUNT(*) AS n,
              SUM(CAST(COALESCE(verified_amount_minor, amount_minor) AS INTEGER)) AS total,
              SUM(CASE WHEN created_at >= ?
                       THEN CAST(COALESCE(verified_amount_minor, amount_minor) AS INTEGER)
                       ELSE 0 END) AS recent
         FROM payment_intents WHERE credited = 1
        GROUP BY currency, essai ORDER BY currency`,
      debut
    ),
    tous(
      `SELECT state, COUNT(*) AS n FROM payment_intents
        WHERE provider <> 'sandbox' GROUP BY state ORDER BY n DESC`
    ),
    tous(
      `SELECT plan_key, state, COUNT(*) AS n FROM subscriptions
        WHERE state NOT IN ('CANCELLED', 'EXPIRED')
        GROUP BY plan_key, state ORDER BY n DESC, plan_key`
    ),
    // Chaque étape contient la suivante : un compte ne compte qu'une fois par étape.
    tous(
      `SELECT COUNT(*) AS inscrits,
              SUM(email_verified_at IS NOT NULL) AS confirmes,
              SUM(EXISTS (SELECT 1 FROM workspace_members m
                            JOIN projects p ON p.workspace_id = m.workspace_id
                           WHERE m.user_id = u.id)) AS avec_projet,
              SUM(EXISTS (SELECT 1 FROM workspace_members m
                           WHERE m.user_id = u.id
                             AND (EXISTS (SELECT 1 FROM test_runs r WHERE r.workspace_id = m.workspace_id)
                               OR EXISTS (SELECT 1 FROM analyses a WHERE a.workspace_id = m.workspace_id)
                               OR EXISTS (SELECT 1 FROM page_audits g WHERE g.workspace_id = m.workspace_id))
                          )) AS avec_controle,
              SUM(EXISTS (SELECT 1 FROM workspace_members m
                            JOIN payment_intents i ON i.workspace_id = m.workspace_id
                           WHERE m.user_id = u.id AND i.credited = 1
                             AND i.provider <> 'sandbox')) AS payants
         FROM users u`
    ),
    tous(
      `SELECT session_id, name, step, plan_key, recommended_key, surface, at
         FROM onboarding_events WHERE at >= ? ORDER BY at`,
      debut
    ),
    tous(
      `SELECT SUM(status = 'sent') AS envoyes,
              SUM(next_attempt_at IS NOT NULL OR status = 'sending') AS en_attente,
              SUM(status IN ('failed', 'unconfigured') AND next_attempt_at IS NULL) AS echecs,
              SUM(status IN ('failed', 'unconfigured') AND next_attempt_at IS NULL
                  AND created_at >= ?) AS echecs_7j
         FROM email_outbox`,
      new Date(maintenant.getTime() - 7 * JOUR_MS).toISOString()
    ),
    tous(
      `SELECT SUM(status = 'open') AS ouverts, SUM(status = 'in_progress') AS en_cours,
              MIN(CASE WHEN status = 'open' THEN created_at END) AS plus_ancien
         FROM support_messages`
    ),
    tous(
      `SELECT COUNT(*) AS recus,
              SUM(processing_state IN ('FAILED_RETRYABLE', 'REJECTED')) AS en_echec
         FROM webhook_events`
    ),
  ]);

  const argent = (essai: boolean) =>
    revenus
      .filter((l) => (num(l, "essai") === 1) === essai)
      .map((l) => ({
        devise: str(l, "currency"),
        paiements: num(l, "n"),
        total_mineur: String(num(l, "total")),
        trente_jours_mineur: String(num(l, "recent")),
      }));
  const nombre = (lignes: Row[], cle: string) => Number(lignes[0]?.[cle] ?? 0);
  const entonnoir = buildOnboardingFunnel(
    evenements.map((l) => ({
      sessionId: str(l, "session_id"),
      name: str(l, "name"),
      step: nullableStr(l, "step"),
      planKey: nullableStr(l, "plan_key"),
      recommendedKey: nullableStr(l, "recommended_key"),
      surface: nullableStr(l, "surface"),
      at: str(l, "at"),
    })),
    FENETRE_JOURS
  );

  return {
    fenetre_jours: FENETRE_JOURS,
    jours: jours.map(
      (jour): JourHub => ({
        jour,
        inscriptions: inscriptions.get(jour) ?? 0,
        executions: executions.get(jour) ?? 0,
        analyses: analyses.get(jour) ?? 0,
        paiements: paiements.get(jour) ?? 0,
      })
    ),
    revenus: argent(false),
    revenus_essai: argent(true),
    paiements_par_etat: etats.map((l) => ({ etat: str(l, "state"), n: num(l, "n") })),
    abonnements: forfaits.map((l) => ({
      forfait: str(l, "plan_key"),
      etat: str(l, "state"),
      n: num(l, "n"),
    })),
    parcours: {
      inscrits: nombre(parcours, "inscrits"),
      confirmes: nombre(parcours, "confirmes"),
      avec_projet: nombre(parcours, "avec_projet"),
      avec_controle: nombre(parcours, "avec_controle"),
      payants: nombre(parcours, "payants"),
    },
    accueil: {
      sessions: entonnoir.sessions,
      etapes: ONBOARDING_SURFACE_STEPS.map((etape) => {
        const e = entonnoir.screens.find((s) => s.step === etape);
        return { etape, vues: e?.viewed ?? 0, terminees: e?.completed ?? 0 };
      }),
      paywall_vu: entonnoir.paywall.shown,
      paywall_converti: entonnoir.paywall.converted,
    },
    emails: {
      envoyes: nombre(courrier, "envoyes"),
      en_attente: nombre(courrier, "en_attente"),
      echecs: nombre(courrier, "echecs"),
      echecs_7j: nombre(courrier, "echecs_7j"),
    },
    support: {
      ouverts: nombre(support, "ouverts"),
      en_cours: nombre(support, "en_cours"),
      plus_ancien_ouvert: support[0] ? nullableStr(support[0], "plus_ancien") : null,
    },
    webhooks: { recus: nombre(webhooks, "recus"), en_echec: nombre(webhooks, "en_echec") },
  };
}
