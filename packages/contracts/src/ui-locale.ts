/** PROOFCORE's own UI languages. Kept separate from WORLD test profiles. */
export const UI_LOCALES = ["en", "fr"] as const;
export type UiLocale = (typeof UI_LOCALES)[number];

export const DEFAULT_UI_LOCALE: UiLocale = "en";

export function normalizeUiLocale(input: string | undefined | null): UiLocale {
  if (!input) return DEFAULT_UI_LOCALE;
  const base = input.toLowerCase().split("-")[0];
  return UI_LOCALES.includes(base as UiLocale) ? (base as UiLocale) : DEFAULT_UI_LOCALE;
}
