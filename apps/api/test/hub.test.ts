import { beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { migrate } from "../src/db/d1.js";
import { migrationFiles, NodeSqliteDatabase } from "../src/db/node-sqlite.js";

/**
 * Le hub lit PROOFCORE avec deux secrets. L'un ne donne que des nombres ; l'autre ouvre les
 * données des clients. Ces essais vérifient surtout que le premier n'ouvre pas la seconde.
 */
const STATS = "jeton-de-statistiques-pour-les-essais-0001";
const ADMIN = "jeton-d-administration-pour-les-essais-0002";
const ENV = {
  NODE_ENV: "test",
  WEB_ORIGIN: "http://localhost:5173",
  API_ORIGIN: "http://localhost:8787",
  PROOFCORE_HUB_TOKEN: STATS,
  PROOFCORE_ADMIN_TOKEN: ADMIN,
};

async function ouvrir(env: Record<string, string | undefined> = ENV) {
  const db = NodeSqliteDatabase.open(":memory:");
  const { app, services } = createApp({ db, env });
  await migrate(db, migrationFiles());
  const lire = (chemin: string, jeton?: string, init: RequestInit = {}) =>
    app.request(`/api/v1/hub${chemin}`, {
      ...init,
      headers: {
        "content-type": "application/json",
        ...(jeton ? { authorization: `Bearer ${jeton}` } : {}),
      },
    });
  const inscrire = async (email: string) => {
    const r = await app.request("/api/auth/sign-up/email", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        email,
        password: "correct horse battery",
        name: "Ada Lovelace",
        workspace: "Acme",
      }),
    });
    expect(r.status).toBe(201);
    return ((await r.json()) as { workspace: { id: string } }).workspace.id;
  };
  return { app, services, lire, inscrire };
}

const ADMINISTRATION: [string, string][] = [
  ["GET", "/admin/overview"],
  ["GET", "/admin/support"],
  ["GET", "/admin/emails"],
  ["GET", "/admin/emails/x"],
  ["POST", "/admin/emails/x/resend"],
  ["POST", "/admin/support/x/reply"],
];

describe("accès du hub", () => {
  let h: Awaited<ReturnType<typeof ouvrir>>;
  beforeEach(async () => {
    h = await ouvrir();
  });

  it.each(ADMINISTRATION)(
    "%s %s refuse l'absence de jeton et celui des statistiques",
    async (method, chemin) => {
      for (const jeton of [undefined, STATS, `${ADMIN}x`, ADMIN.slice(0, -1)]) {
        const r = await h.lire(chemin, jeton, { method });
        expect(r.status).toBe(401);
        expect(await r.json()).toMatchObject({ error: { code: "hub_unauthorized" } });
      }
    }
  );

  it("le jeton d'administration n'ouvre pas les statistiques", async () => {
    expect((await h.lire("/overview", ADMIN)).status).toBe(401);
    expect((await h.lire("/overview", STATS)).status).toBe(200);
  });

  it("n'ouvre rien d'autre dans l'application", async () => {
    for (const chemin of ["/api/v1/admin/overview", "/api/v1/projects", "/api/auth/session"]) {
      const r = await h.app.request(chemin, { headers: { authorization: `Bearer ${ADMIN}` } });
      const corps = await r.text();
      expect(r.status === 401 || corps.includes('"user":null') || corps === "null").toBe(true);
    }
  });

  it.each([
    ["absent", undefined],
    ["trop court", "court"],
    ["égal à celui des statistiques", STATS],
  ])("reste fermé quand le secret est %s", async (_nom, secret) => {
    const ferme = await ouvrir({ ...ENV, PROOFCORE_ADMIN_TOKEN: secret });
    const r = await ferme.lire("/admin/overview", secret ?? "x");
    expect(r.status).toBe(503);
  });
});

describe("administration depuis le hub", () => {
  it("lit les clients sans aucun secret de compte", async () => {
    const h = await ouvrir();
    await h.inscrire("ada@example.com");
    const r = await h.lire("/admin/overview?limit=200", ADMIN);
    expect(r.status).toBe(200);
    expect(r.headers.get("cache-control")).toBe("no-store");
    const texte = await r.text();
    expect(JSON.parse(texte)).toMatchObject({
      admin: { email: null },
      totals: { users: 1 },
      users: [{ email: "ada@example.com" }],
    });
    expect(texte).not.toMatch(/password|token_hash|scrypt|argon/i);
  });

  it("répond à un message du support", async () => {
    const h = await ouvrir();
    await h.services.db
      .prepare(
        "INSERT INTO support_messages (id, from_address, subject, body, status, created_at) VALUES (?,?,?,?,?,?)"
      )
      .bind(
        "SUP-1",
        "client@example.com",
        "Bonjour",
        "Une question",
        "open",
        "2026-12-01T00:00:00.000Z"
      )
      .run();
    const r = await h.lire("/admin/support/SUP-1/reply", ADMIN, {
      method: "POST",
      body: JSON.stringify({ reply: "Voici la réponse", status: "resolved" }),
    });
    expect(r.status).toBe(200);
    const liste = (await (await h.lire("/admin/support", ADMIN)).json()) as { items: unknown[] };
    expect(liste.items[0]).toMatchObject({ status: "resolved", reply: "Voici la réponse" });
  });

  it("ne lit jamais le contenu d'un e-mail, qui peut porter un lien de mot de passe", async () => {
    const h = await ouvrir();
    await h.inscrire("ada@example.com");
    await h.app.request("/api/account/forgot-password", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "ada@example.com" }),
    });
    const liste = await (await h.lire("/admin/emails", ADMIN)).text();
    const id = JSON.parse(liste).items[0].id as string;
    expect(liste).not.toMatch(/token=/);
    expect((await h.lire(`/admin/emails/${id}`, ADMIN)).status).toBe(404);
  });

  it("n'a pas l'essai d'envoi : il n'y a personne à qui l'adresser", async () => {
    const h = await ouvrir();
    expect((await h.lire("/admin/emails/test", ADMIN, { method: "POST" })).status).toBe(404);
  });
});

describe("statistiques du hub", () => {
  it("compte les vrais états et sépare l'argent d'essai du vrai", async () => {
    const h = await ouvrir();
    const espace = await h.inscrire("ada@example.com");
    const db = h.services.db;
    const quand = new Date().toISOString();
    await db.prepare("PRAGMA foreign_keys = OFF").run();
    const payer = (id: string, provider: string, montant: string, credited: number) =>
      db
        .prepare(
          `INSERT INTO payment_intents (id, workspace_id, subscription_id, plan_key, price_id, period, currency,
             amount_minor, provider, idempotency_key, purpose, state, credited, created_at, updated_at)
           VALUES (?, ?, 's', 'starter', 'p', 'monthly', 'USD', ?, ?, ?, 'x', ?, ?, ?, ?)`
        )
        .bind(
          id,
          espace,
          montant,
          provider,
          id,
          credited ? "SUCCEEDED" : "FAILED",
          credited,
          quand,
          quand
        )
        .run();
    await payer("essai", "sandbox", "9900", 1);
    await payer("vrai", "saspay", "1900", 1);
    await payer("rate", "saspay", "1900", 0);
    for (const [id, status] of [
      ["f1", "FAILED"],
      ["f2", "WARNING"],
      ["f3", "PASSED"],
    ]) {
      await db
        .prepare(
          `INSERT INTO findings (id, report_id, workspace_id, project_id, module, title, severity, status, detected_at)
           VALUES (?, 'r', ?, 'p', 'world', 't', 'high', ?, ?)`
        )
        .bind(id, espace, status, quand)
        .run();
    }
    const r = await h.lire("/overview", STATS);
    const texte = await r.text();
    const j = JSON.parse(texte);
    expect(j.totaux).toMatchObject({ utilisateurs: 1, constats: 2, constats_ouverts: 1 });
    expect(j.sept_derniers_jours).toMatchObject({ nouveaux_utilisateurs: 1 });
    expect(j.analytique.revenus).toEqual([
      { devise: "USD", paiements: 1, total_mineur: "1900", trente_jours_mineur: "1900" },
    ]);
    expect(j.analytique.revenus_essai).toMatchObject([{ paiements: 1, total_mineur: "9900" }]);
    expect(j.analytique.paiements_par_etat).toEqual(
      expect.arrayContaining([
        { etat: "FAILED", n: 1 },
        { etat: "SUCCEEDED", n: 1 },
      ])
    );
    expect(j.analytique.parcours).toMatchObject({ inscrits: 1, confirmes: 0, payants: 1 });
    expect(j.analytique.jours).toHaveLength(30);
    expect(j.analytique.jours.at(-1)).toMatchObject({ inscriptions: 1, paiements: 1 });
    // Le hub garde au plus 20 000 caractères par relevé, et aucune personne n'y figure.
    expect(texte.length).toBeLessThan(15_000);
    expect(texte).not.toContain("ada@example.com");
  });
});
