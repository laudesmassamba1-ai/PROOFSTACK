/**
 * The address of a page in each language: English at `/world`, French at `/fr/world`.
 *
 * A search engine files one language per address. While both answered at the same one, only
 * the English pages could be found. Kept free of imports: the build, the server's tests and
 * the browser all read it.
 */
export const FRENCH_BASE = "/fr";

export function isFrenchPath(pathname: string): boolean {
  return pathname === FRENCH_BASE || pathname.startsWith(`${FRENCH_BASE}/`);
}

/** The language-neutral address, which is what the routes and `PAGES` declare. */
export function withoutLocale(pathname: string): string {
  if (!isFrenchPath(pathname)) return pathname;
  return pathname.slice(FRENCH_BASE.length) || "/";
}

export function localizedPath(path: string, locale: "en" | "fr"): string {
  if (locale !== "fr") return path;
  return path === "/" ? FRENCH_BASE : `${FRENCH_BASE}${path}`;
}
