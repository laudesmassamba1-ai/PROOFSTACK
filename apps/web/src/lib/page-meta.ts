import { useEffect } from "react";
import { localizedPath, withoutLocale } from "./site-locale.js";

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
export const BRAND = "PROOFCORE";

/** The same page in each language, for `hreflang`. A session page has no translation. */
export function alternatesOf(meta: PageMeta): { hreflang: string; url: string }[] {
  if (meta.noindex === true) return [];
  const en = resolveMeta(meta, "en").url;
  return [
    { hreflang: "en", url: en },
    { hreflang: "fr", url: resolveMeta(meta, "fr").url },
    { hreflang: "x-default", url: en },
  ];
}

export interface PageCopy {
  title: string;
  description: string;
  /** The queries this page answers, in the visitor's language. Rendered as page text. */
  keywords: readonly string[];
}

export interface PageMeta {
  /** Absolute path, always starting with `/`. Becomes the canonical URL. */
  path: string;
  en: PageCopy;
  fr: PageCopy;
  noindex?: boolean;
  /** The page's short name in the site's navigation, as an i18n key. */
  navKey?: string;
  /** Open Graph type; only article-like pages differ. */
  type?: "website" | "article";
}

/** The canonical and alternate URLs of one page. */
export interface ResolvedMeta {
  title: string;
  description: string;
  keywords: readonly string[];
  url: string;
  noindex: boolean;
}

export function resolveMeta(meta: PageMeta, locale: UiLocale): ResolvedMeta {
  const copy = meta[locale] ?? meta.en;
  const page = meta.path === "/" ? "/" : meta.path.replace(/\/+$/, "");
  // Only an indexable page has a French address; a session page keeps its only one.
  const path = meta.noindex === true ? page : localizedPath(page, locale);
  return {
    title: copy.title,
    description: copy.description,
    keywords: copy.keywords,
    url: `${SITE}${path}`,
    noindex: meta.noindex === true,
  };
}

/**
 * The site's stable facts, in the shape a search engine reads as entities rather than
 * text: who publishes the site, what the product is, where its pages sit, what it costs.
 * One graph, one `<script type="application/ld+json">`, replaced on every route change.
 */
export function structuredData(resolved: ResolvedMeta, locale: UiLocale, nav: NavEntry[]): object {
  const lang = locale === "fr" ? "fr-FR" : "en-US";
  const organization = `${SITE}/#organization`;
  const website = `${SITE}/#website`;
  const graph: object[] = [
    {
      "@type": "Organization",
      "@id": organization,
      name: BRAND,
      url: `${SITE}/`,
      logo: { "@type": "ImageObject", url: `${SITE}/icon-512.png`, width: 512, height: 512 },
      description: resolved.description,
    },
    {
      "@type": "WebSite",
      "@id": website,
      name: BRAND,
      url: `${SITE}/`,
      inLanguage: ["fr-FR", "en-US"],
      publisher: { "@id": organization },
      // The section outline, so a crawler sees the site's structure without crawling.
      hasPart: nav.map((entry) => ({
        "@type": "WebPage",
        name: entry.label,
        url: `${SITE}${localizedPath(entry.to, locale)}`,
      })),
    },
    {
      "@type": "SoftwareApplication",
      name: BRAND,
      applicationCategory: "DeveloperApplication",
      applicationSubCategory: "Software testing",
      operatingSystem: "Web, macOS, Linux, Windows",
      url: `${SITE}/`,
      description: resolved.description,
      keywords: resolved.keywords.join(", "),
      publisher: { "@id": organization },
      offers: { "@type": "Offer", price: "0", priceCurrency: "EUR" },
    },
    {
      "@type": "BreadcrumbList",
      itemListElement: breadcrumb(resolved, locale),
    },
    {
      "@type": "ItemList",
      name: "Sections",
      itemListElement: nav.map((entry, index) => ({
        "@type": "SiteNavigationElement",
        position: index + 1,
        name: entry.label,
        url: `${SITE}${localizedPath(entry.to, locale)}`,
      })),
    },
    {
      "@type": "WebPage",
      "@id": resolved.url,
      url: resolved.url,
      name: resolved.title,
      description: resolved.description,
      inLanguage: lang,
      isPartOf: { "@id": website },
      about: { "@id": organization },
      keywords: resolved.keywords.join(", "),
    },
  ];
  return { "@context": "https://schema.org", "@graph": graph };
}

/** Home → section, for every page below the root. */
function breadcrumb(resolved: ResolvedMeta, locale: UiLocale): object[] {
  const home = `${SITE}${localizedPath("/", locale)}`;
  const name = locale === "fr" ? "Accueil" : "Home";
  const items: object[] = [{ "@type": "ListItem", position: 1, name, item: home }];
  if (resolved.url !== home) {
    items.push({ "@type": "ListItem", position: 2, name: resolved.title, item: resolved.url });
  }
  return items;
}

export interface NavEntry {
  to: string;
  label: string;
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

function jsonLd(data: object) {
  upsert(
    'script[type="application/ld+json"][data-purpose="page"]',
    () => {
      const el = document.createElement("script");
      el.setAttribute("type", "application/ld+json");
      el.setAttribute("data-purpose", "page");
      return el;
    },
    (el) => {
      el.textContent = JSON.stringify(data);
    }
  );
}

/**
 * `<meta name="keywords">` is ignored by every engine that matters, but the Microdata
 * equivalent is read by schema parsers, and it costs one attribute to stay consistent.
 */
function keywordsMeta(keywords: readonly string[]) {
  upsert(
    'meta[itemprop="keywords"]',
    () => {
      const el = document.createElement("meta");
      el.setAttribute("itemprop", "keywords");
      return el;
    },
    (el) => el.setAttribute("content", keywords.join(", "))
  );
}

/** The picture a shared link shows. Two pages have their own; every other one shares the claim. */
export function shareImage(url: string, locale: UiLocale): { url: string; alt: string } {
  const lang = locale === "fr" ? "fr" : "en";
  const path = withoutLocale(url.replace(SITE, "").replace(/\/$/, ""));
  const name = path === "/product" ? "product" : path === "/pricing" ? "pricing" : "default";
  const alt = {
    default: { fr: "Il marche. Prouvez-le.", en: "It works. Prove it." },
    product: {
      fr: "Il visite votre site, vous voyez ce qui casse.",
      en: "It visits your site, you see what breaks.",
    },
    pricing: { fr: "Gratuit d’abord.", en: "Start free." },
  }[name][lang];
  return { url: `${SITE}/og/${name}-${lang}.jpg`, alt: `${BRAND}. ${alt}` };
}

/** Apply one page's metadata to the document. Idempotent, so a re-render is harmless. */
export function applyMeta(meta: PageMeta, locale: UiLocale, nav: NavEntry[] = []): void {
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
  if (resolved.noindex) keywordsMeta([]);
  else keywordsMeta(resolved.keywords);
  linkTag("canonical", resolved.url);
  // Declaring both addresses is what tells a crawler these are translations of one page
  // rather than two competing pages.
  for (const link of document.head.querySelectorAll('link[rel="alternate"][hreflang]')) {
    if (meta.noindex === true) link.remove();
  }
  for (const { hreflang, url } of alternatesOf(meta)) linkTag("alternate", url, hreflang);
  propertyTag("og:title", resolved.title);
  propertyTag("og:description", resolved.description);
  propertyTag("og:url", resolved.url);
  propertyTag("og:type", meta.type ?? "website");
  propertyTag("og:site_name", BRAND);
  propertyTag("og:locale", htmlLang === "fr" ? "fr_FR" : "en_US");
  propertyTag("og:locale:alternate", htmlLang === "fr" ? "en_US" : "fr_FR");
  const image = shareImage(resolved.url, locale);
  propertyTag("og:image", image.url);
  propertyTag("og:image:type", "image/jpeg");
  propertyTag("og:image:alt", image.alt);
  metaTag("twitter:image", image.url);
  propertyTag("og:image:width", "1200");
  propertyTag("og:image:height", "630");
  metaTag("twitter:title", resolved.title);
  metaTag("twitter:description", resolved.description);
  jsonLd(structuredData(resolved, locale, nav));
}

/**
 * Set the page's metadata while a route is mounted.
 *
 * On unmount nothing is reset: the next route sets its own copy a moment later, and a
 * flash of the site's default title would be read by a crawler as the page's title.
 */
export function usePageMeta(meta: PageMeta, locale: UiLocale, nav: NavEntry[] = []): void {
  useEffect(() => {
    applyMeta(meta, locale, nav);
  }, [meta, locale, nav]);
}

/**
 * The document title inside the authenticated workspace.
 *
 * The marketing routes have carried a real title per page for a while (`usePageMeta`),
 * but nothing under `/app` ever set one: every screen in the product announced itself as
 * "PROOFCORE — Make Software Work Everywhere". With eight tabs open — the normal way
 * someone works — the tab bar becomes eight identical labels, and a browser history
 * entry says nothing about where it leads.
 *
 * This sets the title and the document language, and deliberately nothing else. The
 * canonical link, the Open Graph tags and the JSON-LD block belong to pages meant to be
 * indexed and shared; an authenticated screen has no business claiming a canonical URL,
 * and marking it `noindex` is the honest thing to do.
 *
 * The title is `Screen · PROOFCORE`, screen first: a truncated tab keeps the part that
 * distinguishes it, and the brand is the part you can afford to lose.
 */
export function useAppTitle(screen: string | null | undefined, locale: UiLocale): void {
  useEffect(() => {
    if (typeof document === "undefined") return;
    const name = screen?.trim();
    document.title = name ? `${name} · ${BRAND}` : BRAND;
    document.documentElement.lang = locale === "fr" ? "fr" : "en";
    // A private screen must not be indexed, and the marketing route that set `index,
    // follow` before this one must not leave that instruction behind.
    metaTag("robots", "noindex, nofollow");
  }, [screen, locale]);
}
