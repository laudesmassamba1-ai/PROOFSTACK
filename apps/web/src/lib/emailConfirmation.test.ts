import { describe, expect, it } from "vitest";
import { answerState, confirmationText, refusalState } from "./emailConfirmation.js";

describe("confirmation link", () => {
  it("announces a link as sent only when the mail server took it", () => {
    expect(answerState({ alreadyVerified: false, delivered: true })).toBe("sent");
    expect(answerState({ alreadyVerified: false, delivered: false, willRetry: true })).toBe(
      "queued"
    );
    expect(answerState({ alreadyVerified: false, delivered: false, willRetry: false })).toBe(
      "failed"
    );
    // An API older than `willRetry` never lets the page promise a message.
    expect(answerState({ alreadyVerified: false, delivered: false })).toBe("failed");
    expect(answerState({ alreadyVerified: true, delivered: null })).toBe("confirmed");
  });

  it("tells a limit from a failure", () => {
    expect(refusalState({ code: "too_many_attempts" })).toBe("limited");
    expect(refusalState(new TypeError("fetch failed"))).toBe("failed");
    expect(refusalState(null)).toBe("failed");
  });

  it("names the address it wrote to, in both languages", () => {
    for (const state of ["sent", "queued"] as const) {
      expect(confirmationText(state, "awa@example.test", true)).toContain("awa@example.test");
      expect(confirmationText(state, "awa@example.test", false)).toContain("awa@example.test");
    }
  });
});
