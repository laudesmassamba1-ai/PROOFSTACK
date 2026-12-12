import { createHmac, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Le nœud qui garde la porte des paiements.
 *
 * `automation/n8n/workflows/proofcore-payments.workflow.json` vérifie la signature des
 * événements avant de les transmettre. Ce code tourne dans le bac à sable de n8n, où
 * `require('crypto')` et `process` sont refusés : la version d'origine échouait donc sur
 * *chaque* paiement, et n8n répondait `200` avec un corps vide — un échec qui ressemble
 * à un succès. Le HMAC est maintenant écrit dans le nœud lui-même.
 *
 * D'où ce test : il exécute le code du nœud, tel quel, contre l'implémentation de
 * référence de Node. Une signature qui ne correspond pas ici ne correspondra pas en
 * production, et c'est le genre d'écart qu'aucun test d'API ne verrait.
 */

const workflow = JSON.parse(
  readFileSync(
    join(import.meta.dirname, "../../../automation/n8n/workflows/proofcore-payments.workflow.json"),
    "utf8"
  )
) as { nodes: { name: string; parameters: { jsCode?: string } }[] };
const nodeCode = workflow.nodes.find((node) => node.name === "Verify signature")?.parameters.jsCode;
if (!nodeCode) throw new Error("le nœud « Verify signature » a disparu du workflow");

const fixture = readFileSync(join(import.meta.dirname, "fixtures/n8n-verify-signature.js"), "utf8");
const slackCode = workflow.nodes.find((node) => node.name === "Notify Slack")?.parameters.jsCode;
if (!slackCode) throw new Error("le nœud « Notify Slack » a disparu du workflow");

/** Le contrat d'exécution d'un nœud Code n8n : une fonction asynchrone, `items` et `$env`. */
const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor as new (
  ...args: string[]
) => (items: unknown, env: Record<string, string>) => Promise<{ json: Record<string, unknown> }[]>;

const run = (payload: unknown, headers: Record<string, string>, secret: string) =>
  new AsyncFunction("items", "$env", nodeCode)([{ json: { body: payload, headers } }], {
    PROOFCORE_WEBHOOK_SECRET: secret,
  });

const sign = (secret: string, timestamp: string, body: string) =>
  `sha256=${createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex")}`;

const event = {
  event: "payment.webhook.processed",
  provider: "saspay",
  providerEventId: "evt_123",
  intentId: "pi_456",
  result: "paid",
  occurredAt: "2026-12-12T09:00:00.000Z",
};
const body = JSON.stringify(event);
const secret = "s".repeat(64);
const now = () => Math.floor(Date.now() / 1000).toString();

describe("n8n — vérification de la signature des paiements", () => {
  it("garde le code du dépôt et l'extrait testé identiques", () => {
    // L'extrait est ce que ce test exécute ; s'il diverge du workflow, le test ne
    // prouverait plus rien sur ce qui tourne réellement.
    expect(fixture).toContain(nodeCode);
  });

  it("accepte un événement correctement signé", async () => {
    const timestamp = now();
    const [item] = await run(
      body,
      {
        "x-proofcore-timestamp": timestamp,
        "x-proofcore-signature": sign(secret, timestamp, body),
      },
      secret
    );
    expect(item.json.verified).toBe(true);
    expect(item.json.event).toMatchObject({ provider: "saspay", result: "paid" });
  });

  it("accepte le corps tel que n8n le sérialise quand il n'est pas du texte", async () => {
    // `rawBody` donne parfois un Buffer sérialisé : la signature porte sur les octets,
    // pas sur la forme que n8n a choisie pour les transporter.
    const timestamp = now();
    const payload = { type: "Buffer", data: [...Buffer.from(body, "utf8")] };
    const [item] = await run(
      payload,
      {
        "x-proofcore-timestamp": timestamp,
        "x-proofcore-signature": sign(secret, timestamp, body),
      },
      secret
    );
    expect(item.json.verified).toBe(true);
  });

  it("refuse une signature absente, fausse ou calculée sur un autre corps", async () => {
    const timestamp = now();
    const cases = [
      {},
      { "x-proofcore-timestamp": timestamp },
      { "x-proofcore-timestamp": timestamp, "x-proofcore-signature": "sha256=deadbeef" },
      {
        "x-proofcore-timestamp": timestamp,
        "x-proofcore-signature": sign(secret, timestamp, "{}"),
      },
    ];
    // Une requête sans horodatage est périmée avant d'être mal signée : les deux refus
    // sont voulus, seul le cas « signé sur un autre corps » va jusqu'à la comparaison.
    for (const headers of cases) {
      await expect(run(body, headers, secret)).rejects.toThrow(/webhook/);
    }
  });

  it("refuse un horodatage périmé, même correctement signé", async () => {
    const timestamp = (Math.floor(Date.now() / 1000) - 4000).toString();
    await expect(
      run(
        body,
        {
          "x-proofcore-timestamp": timestamp,
          "x-proofcore-signature": sign(secret, timestamp, body),
        },
        secret
      )
    ).rejects.toThrow(/stale webhook timestamp/);
  });

  it("refuse un secret vide plutôt que de signer avec rien", async () => {
    const timestamp = now();
    await expect(
      run(
        body,
        { "x-proofcore-timestamp": timestamp, "x-proofcore-signature": sign("", timestamp, body) },
        ""
      )
    ).rejects.toThrow(/webhook secret not configured/);
  });

  it("refuse un événement d'un autre type", async () => {
    const timestamp = now();
    const other = JSON.stringify({ event: "subscription.created" });
    await expect(
      run(
        other,
        {
          "x-proofcore-timestamp": timestamp,
          "x-proofcore-signature": sign(secret, timestamp, other),
        },
        secret
      )
    ).rejects.toThrow(/unsupported event/);
  });

  it("produit le même HMAC que node:crypto à toutes les longueurs de bourrage", async () => {
    // Les bords du padding SHA-256 (55/56, 63/64, 119/120) sont exactement là où une
    // implémentation écrite à la main se trompe : un bloc de trop, un de moins. On les
    // traverse en faisant varier la longueur du corps signé, qui doit rester du JSON
    // valide puisque le nœud l'analyse après vérification.
    for (let padding = 0; padding < 200; padding += 1) {
      const timestamp = now();
      const payload = JSON.stringify({ ...event, pad: "x".repeat(padding) });
      const [item] = await run(
        payload,
        {
          "x-proofcore-timestamp": timestamp,
          "x-proofcore-signature": sign(secret, timestamp, payload),
        },
        secret
      );
      expect(item.json.verified, `corps de ${payload.length} octets`).toBe(true);
    }
    // Et sur des clés de toutes tailles : au-delà de 64 octets, HMAC hache la clé
    // avant de s'en servir, un cas que les tests précédents ne couvrent pas. Le corps
    // reste du JSON : une chaîne nue n'est pas un événement, et le refus viendrait de
    // `JSON.parse`, pas de la signature.
    for (let index = 0; index < 12; index += 1) {
      const timestamp = now();
      const payload = JSON.stringify({ ...event, note: randomBytes(index * 9).toString("base64") });
      const key = randomBytes(1 + index * 11).toString("hex");
      const [item] = await run(
        payload,
        {
          "x-proofcore-timestamp": timestamp,
          "x-proofcore-signature": sign(key, timestamp, payload),
        },
        key
      );
      expect(item.json.verified, `clé de ${key.length}`).toBe(true);
    }
  });
});

describe("n8n — notification Slack", () => {
  const call = async (env: Record<string, string>) => {
    const requests: unknown[] = [];
    const context = {
      helpers: { httpRequest: async (options: unknown) => (requests.push(options), {}) },
    };
    const run = new AsyncFunction("items", "$env", slackCode).bind(context);
    const [item] = await run([{ json: { event } }], env);
    return { item, requests };
  };

  it("se tait quand aucune URL Slack n'est configurée", async () => {
    const { item, requests } = await call({});
    expect(item.json.notification).toBe("skipped");
    expect(requests).toHaveLength(0);
  });

  it("poste le résumé par le client HTTP de n8n, pas par fetch", async () => {
    // `fetch` n'existe pas dans le bac à sable : la version précédente échouait ici,
    // transformant un paiement vérifié en erreur d'exécution.
    const { item, requests } = await call({ SLACK_WEBHOOK_URL: "https://hooks.slack.test/x" });
    expect(item.json.notification).toBe("sent");
    expect(requests[0]).toMatchObject({ method: "POST", url: "https://hooks.slack.test/x" });
    expect(JSON.stringify(requests[0])).toContain("saspay");
  });

  it("ne fait pas échouer le paiement si Slack est indisponible", async () => {
    const context = {
      helpers: {
        httpRequest: async () => {
          throw new Error("slack down");
        },
      },
    };
    const run = new AsyncFunction("items", "$env", slackCode).bind(context);
    const [item] = await run([{ json: { event } }], {
      SLACK_WEBHOOK_URL: "https://hooks.slack.test/x",
    });
    expect(item.json.notification).toBe("failed: slack down");
  });
});
