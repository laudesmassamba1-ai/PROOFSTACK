import { describe, expect, it } from "vitest";
import { isFrenchPath, localizedPath, withoutLocale } from "./site-locale.js";

describe("the address of a page in each language", () => {
  it("goes to French and back", () => {
    for (const path of ["/", "/world", "/legal/terms"]) {
      expect(withoutLocale(localizedPath(path, "fr"))).toBe(path);
      expect(localizedPath(path, "en")).toBe(path);
    }
    expect(localizedPath("/", "fr")).toBe("/fr");
  });

  it("does not take a word that starts with « fr » for French", () => {
    expect(isFrenchPath("/free")).toBe(false);
    expect(withoutLocale("/free")).toBe("/free");
    expect(isFrenchPath("/fr")).toBe(true);
  });
});
