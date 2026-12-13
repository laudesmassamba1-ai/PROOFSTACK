import { describe, expect, it } from "vitest";
import { repairableTitle, titleFromFirstMessage } from "../src/routes/ai.js";

/**
 * The assistant's history is a list of conversations, and a list is only usable if each
 * line says something different. The web scan used to open a chat by pasting its report,
 * so the first 60 characters of that report became the title of every scan conversation.
 */

const REPORT = [
  "Scan de https://proofcore.online/ (HTTP 200, 12 kB, 240 ms).",
  "",
  "Résumé par famille :",
  "- CLEAN: FAIL — 4 pass, 0 warn, 1 fail (score 82/100)",
].join("\n");

describe("conversation titles", () => {
  it("names an ordinary question by the question", () => {
    expect(titleFromFirstMessage("Pourquoi mon panier est vide ?")).toBe(
      "Pourquoi mon panier est vide ?"
    );
  });

  it("drops a pasted report and keeps the question", () => {
    expect(titleFromFirstMessage(`Pourquoi ma page est lente ?\n\n${REPORT}`)).toBe(
      "Pourquoi ma page est lente ?"
    );
  });

  it("names the address when the message is only a report", () => {
    expect(titleFromFirstMessage(`Voici le résultat brut d'un scan PROOFCORE.\n\n${REPORT}`)).toBe(
      "proofcore.online"
    );
  });

  it("does not keep a phrase that stops before its object", () => {
    expect(titleFromFirstMessage(`Explique-moi le scan de\n\n${REPORT}`)).toBe("proofcore.online");
    // The same phrase with its object is already a title.
    expect(titleFromFirstMessage("Explique-moi le scan de proofcore.online")).toBe(
      "Explique-moi le scan de proofcore.online"
    );
  });

  it("bounds the title, and never leaves it empty", () => {
    expect(titleFromFirstMessage("a".repeat(200))).toHaveLength(60);
    expect(titleFromFirstMessage("")).toBe("New conversation");
  });

  it("repairs a stored title that a pasted report polluted", () => {
    // The row as the old flow wrote it: sixty characters of the pasted report.
    const stored = "Voici le résultat brut d'un scan PROOFCORE. Explique-le : h";
    const messages = [
      {
        role: "user",
        content: `Voici le résultat brut d'un scan PROOFCORE. Explique-le :\n${REPORT}`,
      },
      { role: "assistant", content: "## Ce que le scan montre" },
    ];
    expect(repairableTitle(stored, messages)).toBe("proofcore.online");
  });

  it("leaves a title that is already right", () => {
    const messages = [{ role: "user", content: "Pourquoi mon panier est vide ?" }];
    expect(repairableTitle("Pourquoi mon panier est vide ?", messages)).toBeNull();
  });
});
