import { describe, expect, it } from "vitest";
import { conversationTitle, hostOf, scanQuestion } from "./scanQuestion.js";

/**
 * The history listed the first user message as a title, and the web scan opens every
 * chat by pasting its report. Forty conversations were therefore named
 * "Here is the raw result of a PROOFCORE scan…" — a list nobody can tell apart.
 */

const REPORT = [
  "Scan de https://proofcore.online/ (HTTP 200, 12 kB, 240 ms).",
  "",
  "Constats :",
  "- [CLEAN][FAIL] html_lang: no lang attribute — Without it screen readers read wrong.",
].join("\n");

describe("conversation titles", () => {
  it("keeps the question and drops the pasted report", () => {
    const first = `Pourquoi ma page d'accueil est lente ?\n\n${REPORT}`;
    expect(conversationTitle(first, true)).toBe("Pourquoi ma page d'accueil est lente ?");
  });

  it("names the address when the message is only a report", () => {
    expect(conversationTitle(REPORT, true)).toBe("proofcore.online");
    expect(conversationTitle(`Here is the raw result of a PROOFCORE scan.\n\n${REPORT}`)).toBe(
      "proofcore.online"
    );
  });

  it("cuts a long question at the limit instead of overflowing the list", () => {
    const long = "a".repeat(120);
    expect(conversationTitle(long)).toHaveLength(60);
    expect(conversationTitle(long).endsWith("…")).toBe(true);
  });

  it("never leaves the list empty", () => {
    expect(conversationTitle("", false)).toBe("New conversation");
    expect(conversationTitle("   ", true)).toBe("Nouvelle conversation");
  });

  it("asks the scan question in the language of the screen", () => {
    expect(scanQuestion(true, "https://www.example.com/x")).toContain("example.com");
    expect(scanQuestion(false, "https://example.com").startsWith("Explain the scan of")).toBe(true);
    expect(hostOf("https://www.example.com")).toBe("example.com");
  });
});
