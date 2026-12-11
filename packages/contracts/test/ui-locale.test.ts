import { describe, expect, it } from "vitest";
import { DEFAULT_UI_LOCALE, normalizeUiLocale, UI_LOCALES } from "../src/ui-locale.js";

describe("UI locale normalisation", () => {
  it("keeps the supported base language and drops the region", () => {
    expect(normalizeUiLocale("fr-FR")).toBe("fr");
    expect(normalizeUiLocale("EN-us")).toBe("en");
  });

  it("falls back to English for an unsupported or missing locale", () => {
    expect(normalizeUiLocale("es-ES")).toBe(DEFAULT_UI_LOCALE);
    expect(normalizeUiLocale(undefined)).toBe("en");
    expect(normalizeUiLocale(null)).toBe("en");
    expect(normalizeUiLocale("")).toBe("en");
  });

  it("only advertises languages the web dictionaries actually contain", () => {
    expect([...UI_LOCALES]).toEqual(["en", "fr"]);
  });
});
