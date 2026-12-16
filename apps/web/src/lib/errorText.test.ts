import { describe, expect, it } from "vitest";
import { errorText } from "./errorText.js";

/**
 * The French interface speaks to one person, as "tu".
 *
 * `errorText` is the last translation layer before a sentence reaches the screen, and it
 * had drifted: the session line said "Reconnecte-toi" and the role line said "Votre rôle"
 * in the same page. The voice is a product decision, not a per-case one — so it is pinned
 * here, for every code that carries a French sentence, once for all.
 */

/** Codes whose French text is produced here, not by the API. */
const FRENCH_CODES = [
  "rate_limited",
  "account_locked",
  "too_many_attempts",
  "not_authenticated",
  "invalid_session",
  "session_expired",
  "insufficient_role",
  "workspace_not_empty",
  "workspace_not_found",
  "project_not_found",
  "workspace_limit_reached",
  "ai_not_configured",
  "managed_ai_quota",
  "ai_rate_limited",
  "cross_origin_denied",
  "network_unreachable",
];

/** Every form of address that only belongs to "vous". */
const VOUS =
  /\b(vous|votre|vos|Vous|Votre|Vos)\b|-(?:vous)\b|Connectez|Reconnectez|Transférez|Réessayez|Ajoutez|Vérifiez/;

describe("errorText: the French voice is tutoiement", () => {
  it("never addresses the reader with 'vous'", () => {
    for (const code of FRENCH_CODES) {
      const text = errorText({ code, details: { managed: false, minutes: 5 } }, true);
      expect(text, `${code} still uses the "vous" voice: "${text}"`).not.toMatch(VOUS);
    }
  });

  it("leaves the English text untouched", () => {
    // The voice rule is French-only: "you" has no tutoiement.
    expect(errorText({ code: "insufficient_role" }, false)).not.toMatch(VOUS);
  });
});

/**
 * The assistant's two "no AI" situations must not be told as one.
 *
 * A deployment that never configured a provider is a product fact the user cannot fix
 * from the page; a missing personal key is something they can. Same HTTP code, opposite
 * advice — so the distinction is pinned here, in the language layer.
 */

describe("errorText: assistant availability", () => {
  it("says the deployment has no managed assistant, and what still works", () => {
    const text = errorText(
      { code: "ai_not_configured", details: { managed: false, personal: false } },
      true
    );
    expect(text).toContain("pas activé sur ce déploiement");
    expect(text).toContain("sans IA");
  });

  it("asks for a personal key when that is the only missing piece", () => {
    const text = errorText({ code: "ai_not_configured" }, true);
    expect(text).toContain("fournisseur d'IA");
    expect(text).not.toContain("déploiement");
  });

  it("states the managed quota, its size and its horizon", () => {
    const text = errorText(
      { code: "managed_ai_quota", details: { callsPerMonth: 300, retryAfterSeconds: 720 } },
      true
    );
    expect(text).toContain("(300 demandes)");
    expect(text).toContain("12 min");
    expect(text).toContain("ta propre clé");
  });

  it("falls back to the API message in English", () => {
    const text = errorText(
      { code: "managed_ai_quota", message: "Managed quota reached.", details: {} },
      false
    );
    expect(text).toBe("Managed quota reached.");
  });
});
