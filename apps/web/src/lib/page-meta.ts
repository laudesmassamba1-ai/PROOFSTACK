import { useEffect } from "react";

/** The app's two languages, spelled out so this module never loads a runtime package. */
type UiLocale = "en" | "fr";

/**
 * What a crawler reads about one page.
 *
 * The app is a single HTML document for every route: without this, `/world`, `/pricing`
 * and `/docs` all announce the home page's title and description, which is the definition
 * of duplicate content. Google also runs the JavaScript, so setting these at render time
 * is not decoration — it is the only place the title exists.
 *
 * `noindex` is explicit rather than implied by `robots.txt`: a page reachable from a link,
 * or indexed before the rule shipped, needs a directive in the page itself to leave an
 * index for good.
 */

export const SITE = "https://proofcore.online";

export interface PageMeta {
  /** Absolute path, always starting with `/`. Becomes the canonical URL. */
  path: string;
  en: { title: string; description: string };
  fr: { title: string; description: string };
  noindex?: boolean;
  /** Open Graph type; only article-like pages differ. */
  type?: "website" | "article";
}

/** The canonical and alternate URLs of one page. */
export interface ResolvedMeta {
  title: string;
  description: string;
  url: string;
  noindex: boolean;
}

export function resolveMeta(meta: PageMeta, locale: UiLocale): ResolvedMeta {
  const copy = meta[locale] ?? meta.en;
  const path = meta.path === "/" ? "/" : meta.path.replace(/\/+$/, "");
  return {
    title: copy.title,
    description: copy.description,
    url: `${SITE}${path}`,
    noindex: meta.noindex === true,
  };
}

function upsert(selector: string, create: () => HTMLElement, apply: (el: HTMLElement) => void) {
  let element = document.head.querySelector<HTMLElement>(selector);
  if (!element) {
    element = create();
    document.head.appendChild(element);
  }
  apply(element);
}

function metaTag(name: string, content: string) {
  upsert(
    `meta[name="${name}"]`,
    () => {
      const el = document.createElement("meta");
      el.setAttribute("name", name);
      return el;
    },
    (el) => el.setAttribute("content", content)
  );
}

function propertyTag(prop: string, content: string) {
  upsert(
    `meta[property="${prop}"]`,
    () => {
      const el = document.createElement("meta");
      el.setAttribute("property", prop);
      return el;
    },
    (el) => el.setAttribute("content", content)
  );
}

function linkTag(rel: string, href: string, hreflang?: string) {
  const selector = hreflang ? `link[rel="${rel}"][hreflang="${hreflang}"]` : `link[rel="${rel}"]`;
  upsert(
    selector,
    () => {
      const el = document.createElement("link");
      el.setAttribute("rel", rel);
      if (hreflang) el.setAttribute("hreflang", hreflang);
      return el;
    },
    (el) => el.setAttribute("href", href)
  );
}

/** Apply one page's metadata to the document. Idempotent, so a re-render is harmless. */
export function applyMeta(meta: PageMeta, locale: UiLocale): void {
  if (typeof document === "undefined") return;
  const resolved = resolveMeta(meta, locale);
  const htmlLang: UiLocale = locale === "fr" ? "fr" : "en";

  document.title = resolved.title;
  document.documentElement.lang = htmlLang;
  metaTag("description", resolved.description);
  metaTag(
    "robots",
    resolved.noindex ? "noindex, nofollow" : "index, follow, max-image-preview:large"
  );
  linkTag("canonical", resolved.url);
  // The app serves both languages from the same address; declaring both is what tells a
  // crawler these are translations of one page rather than two competing pages.
  linkTag("alternate", resolved.url, "en");
  linkTag("alternate", resolved.url, "fr");
  linkTag("alternate", resolved.url, "x-default");
  propertyTag("og:title", resolved.title);
  propertyTag("og:description", resolved.description);
  propertyTag("og:url", resolved.url);
  propertyTag("og:type", meta.type ?? "website");
  propertyTag("og:locale", htmlLang === "fr" ? "fr_FR" : "en_US");
  propertyTag("og:locale:alternate", htmlLang === "fr" ? "en_US" : "fr_FR");
  metaTag("twitter:title", resolved.title);
  metaTag("twitter:description", resolved.description);
}

/**
 * Set the page's metadata while a route is mounted.
 *
 * On unmount nothing is reset: the next route sets its own copy a moment later, and a
 * flash of the site's default title would be read by a crawler as the page's title.
 */
export function usePageMeta(meta: PageMeta, locale: UiLocale): void {
  useEffect(() => {
    applyMeta(meta, locale);
  }, [meta, locale]);
}
