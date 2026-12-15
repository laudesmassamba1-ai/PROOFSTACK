import { describe, expect, it } from "vitest";
import { addressIn, fold } from "./commandQuery.js";

describe("what was typed in the search field", () => {
  it("completes an address and leaves a full one alone", () => {
    expect(addressIn(" votresite.com ")).toBe("https://votresite.com");
    expect(addressIn("http://votresite.com/prix?a=1")).toBe("http://votresite.com/prix?a=1");
    expect(addressIn("localhost:3000")).toBe("http://localhost:3000");
  });
  it("does not take a question or another scheme for an address", () => {
    for (const text of [
      "que corriger ?",
      "rapports",
      "javascript:alert(1)",
      "voir a.com",
      "1.5",
      "",
    ])
      expect(addressIn(text)).toBeNull();
  });
  it("ignores accents and case", () => {
    expect(fold("Réglages")).toBe("reglages");
  });
});
