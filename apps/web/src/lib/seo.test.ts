import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { alternatesOf, resolveMeta, SITE } from "./page-meta.js";
import { INDEXABLE, PAGES } from "./pages.js";

/**
 * Indexation, held to what a search engine actually reads.
 *
 * The site answered on `proofcore.online` while every canonical URL, Open Graph image and
 * sitemap entry still named the historical Vercel host: the real domain was declared a
 * duplicate of another origin, and `robots.txt` sent crawlers to a sitemap of that other
 * host. These assertions are the guard against that returning, and against a sitemap that
 * disagrees with the pages.
 */

const publicFile = (name: string) =>
  readFileSync(fileURLToPath(new URL(`../../public/${name}`, import.meta.url)), "utf8");

const sitemap = publicFile("sitemap.xml");
const robots = publicFile("robots.txt");
const shell = readFileSync(fileURLToPath(new URL("../../index.html", import.meta.url)), "utf8");

const sitemapLocations = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1] ?? "");

describe("canonical origin", () => {
  it("is the domain the site actually answers on", () => {
    expect(SITE).toBe("https://proofcore.online");
  });

  it("is the only host named in robots.txt, the sitemap and the shell", () => {
    for (const [name, text] of [
      ["robots.txt", robots],
      ["sitemap.xml", sitemap],
      ["index.html", shell],
    ] as const) {
      expect(text).not.toMatch(/vercel\.app/);
      expect(text).not.toMatch(/pages\.dev/);
      if (name !== "index.html") {
        // The shell links to nothing external but the Open Graph image, which must be ours.
        expect(text).not.toMatch(/https:\/\/(?!proofcore\.online)[a-z0-9.-]+/i);
      }
    }
    expect(shell).toContain(`<link rel="canonical" href="${SITE}/" />`);
    expect(shell).toContain(`content="${SITE}/og/default-en.jpg"`);
  });
});

describe("robots.txt", () => {
  it("points at the sitemap of this domain, exactly once", () => {
    const entries = [...robots.matchAll(/^Sitemap:\s*(\S+)$/gim)].map((m) => m[1]);
    expect(entries).toEqual(["https://proofcore.online/sitemap.xml"]);
  });

  it("keeps crawlers out of the app and the API, and inside the marketing pages", () => {
    expect(robots).toMatch(/^User-agent: \*$/m);
    expect(robots).toMatch(/^Allow: \/$/m);
    for (const path of ["/app", "/signin", "/api/", "/v1/", "/health"]) {
      expect(robots).toContain(`Disallow: ${path}`);
    }
    // One group only: a second `User-agent: *` is ignored by most crawlers.
    expect(robots.match(/^User-agent:/gm)).toHaveLength(1);
  });
});

describe("sitemap.xml", () => {
  it("lists exactly the indexable pages, once per language", () => {
    const expected = INDEXABLE.flatMap((page) => [
      resolveMeta(page, "en").url,
      resolveMeta(page, "fr").url,
    ]);
    expect(new Set(sitemapLocations).size).toBe(sitemapLocations.length);
    expect(sitemapLocations).toEqual(expected);
  });

  it("ties the two languages of a page together, from both sides", () => {
    const entries = [...sitemap.matchAll(/<url>[\s\S]*?<\/url>/g)].map((m) => m[0]);
    for (const [index, page] of INDEXABLE.entries()) {
      const links = alternatesOf(page).map(
        ({ hreflang, url }) => `<xhtml:link rel="alternate" hreflang="${hreflang}" href="${url}"/>`
      );
      expect(new Set(links).size).toBe(3);
      for (const entry of entries.slice(index * 2, index * 2 + 2)) {
        for (const link of links) expect(entry).toContain(link);
      }
    }
  });

  it("is well formed", () => {
    expect(sitemap).toMatch(/^<\?xml version="1\.0" encoding="UTF-8"\?>/);
    expect(sitemap).toContain('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"');
    expect((sitemap.match(/<url>/g) ?? []).length).toBe(sitemapLocations.length);
  });
});

describe("page metadata", () => {
  it("gives every indexable page a distinct title and a real description", () => {
    const titles = new Set<string>();
    const descriptions = new Set<string>();
    for (const page of INDEXABLE) {
      for (const locale of ["en", "fr"] as const) {
        const copy = page[locale];
        expect(copy.title.length).toBeGreaterThan(15);
        expect(copy.title.length).toBeLessThanOrEqual(75);
        // A description too short is ignored by most engines; too long is cut.
        expect(copy.description.length).toBeGreaterThanOrEqual(70);
        expect(copy.description.length).toBeLessThanOrEqual(200);
        titles.add(copy.title);
        descriptions.add(copy.description);
      }
    }
    expect(titles.size).toBe(INDEXABLE.length * 2);
    expect(descriptions.size).toBe(INDEXABLE.length * 2);
  });

  it("gives the two languages their own copy", () => {
    for (const page of Object.values(PAGES)) {
      expect(page.fr.title).not.toBe(page.en.title);
      expect(page.fr.description).not.toBe(page.en.description);
    }
  });

  it("marks every identity and session page noindex", () => {
    for (const page of [
      PAGES.signin,
      PAGES.signup,
      PAGES.forgotPassword,
      PAGES.resetPassword,
      PAGES.verifyEmail,
      PAGES.device,
      PAGES.notFound,
    ]) {
      expect(resolveMeta(page, "en").noindex).toBe(true);
      expect(INDEXABLE).not.toContain(page);
    }
  });

  it("resolves to absolute URLs on the canonical origin", () => {
    expect(resolveMeta(PAGES.home, "en").url).toBe(`${SITE}/`);
    expect(resolveMeta(PAGES.home, "fr").url).toBe(`${SITE}/fr`);
    expect(resolveMeta(PAGES.world, "fr").url).toBe(`${SITE}/fr/world`);
    // A session screen has one address, whatever the language.
    expect(resolveMeta(PAGES.signin, "fr").url).toBe(`${SITE}/signin`);
    expect(resolveMeta(PAGES.terms, "en").url).toBe(`${SITE}/legal/terms`);
  });
});

/**
 * The terms a visitor types to find this product.
 *
 * A word that only the home page carries leaves the other sixteen pages invisible for it,
 * so both languages must cover the brand and the queries that bring someone here, and every
 * indexable page must answer at least a few queries of its own.
 */
const BRAND_QUERIES_EN = ["PROOFCORE", "ProofCore"];
const BRAND_QUERIES_FR = ["PROOFCORE", "ProofCore", "testeur app", "failles", "bugs", "IA"];

describe("search terms", () => {
  it("names the brand on every indexable page, in both languages", () => {
    for (const page of INDEXABLE) {
      for (const term of BRAND_QUERIES_EN) expect(page.en.keywords).toContain(term);
      for (const term of BRAND_QUERIES_FR) expect(page.fr.keywords).toContain(term);
    }
  });

  it("covers the queries the product exists for, in both languages", () => {
    const fr = new Set(INDEXABLE.flatMap((page) => page.fr.keywords));
    const en = new Set(INDEXABLE.flatMap((page) => page.en.keywords));
    for (const term of ["testeur app", "hack éthique", "failles de sécurité", "bug web", "Claude"])
      expect(fr).toContain(term);
    for (const term of [
      "QA tester tool",
      "find bugs",
      "security flaws",
      "vibe coding",
      "Claude",
      "before production",
    ])
      expect(en).toContain(term);
  });

  it("gives every indexable page terms of its own, without duplicates inside a list", () => {
    const seen = new Map<string, string>();
    for (const page of INDEXABLE) {
      expect(page.en.keywords.length).toBeGreaterThan(25);
      expect(page.fr.keywords.length).toBeGreaterThan(25);
      expect(new Set(page.en.keywords).size).toBe(page.en.keywords.length);
      expect(new Set(page.fr.keywords).size).toBe(page.fr.keywords.length);
      // A specific term belongs to one page only; the shared base is shared on purpose,
      // and the home page is that base.
      if (page === PAGES.home) continue;
      const shared = new Set([...PAGES.home.en.keywords, ...PAGES.home.fr.keywords]);
      const specific = page.en.keywords.filter((term) => !shared.has(term));
      expect(specific.length).toBeGreaterThan(0);
      // A word may appear in both languages of one page ("go live", "HSTS"): that is
      // one page owning it. What is forbidden is two pages answering the same query.
      for (const term of specific) {
        expect(seen.get(term) ?? page.path).toBe(page.path);
        seen.set(term, page.path);
      }
    }
  });

  it("gives every indexed page a short name for the site's navigation", () => {
    for (const page of INDEXABLE) expect(page.navKey).toMatch(/^nav\.[a-z]+$/);
    expect(new Set(INDEXABLE.map((page) => page.navKey)).size).toBe(INDEXABLE.length);
  });

  it("leaves the session pages out of the index, hence out of the keyword sets", () => {
    expect(PAGES.signin.en.keywords).toEqual(["sign in", "login"]);
    expect(PAGES.notFound.fr.keywords).toEqual([]);
  });
});

describe("the shell a crawler receives", () => {
  it("declares icons that exist in the build", () => {
    for (const icon of [
      "/favicon.svg",
      "/icon-32.png",
      "/apple-touch-icon.png",
      "/site.webmanifest",
    ]) {
      expect(shell).toContain(icon);
    }
    // Every file the shell promises must be part of the deployed public directory.
    for (const file of [
      "favicon.svg",
      "icon-32.png",
      "icon-192.png",
      "icon-512.png",
      "apple-touch-icon.png",
      "site.webmanifest",
      "browserconfig.xml",
      "og.png", // links shared before the new pictures still point here
      ...["default", "product", "pricing"].flatMap((name) =>
        ["en", "fr"].map((lang) => `og/${name}-${lang}.jpg`)
      ),
      "robots.txt",
      "sitemap.xml",
    ]) {
      expect(publicFile(file).length).toBeGreaterThan(0);
    }
  });

  it("declares a manifest whose icons are the ones that ship", () => {
    const manifest = JSON.parse(publicFile("site.webmanifest")) as {
      name: string;
      start_url: string;
      icons: { src: string; sizes: string }[];
    };
    expect(manifest.name).toBe("PROOFCORE");
    expect(manifest.start_url.startsWith("/")).toBe(true);
    expect(manifest.icons.some((i) => i.sizes === "192x192")).toBe(true);
    expect(manifest.icons.some((i) => i.sizes === "512x512")).toBe(true);
    for (const icon of manifest.icons)
      expect(publicFile(icon.src.replace(/^\//, "")).length).toBeGreaterThan(0);
  });
});
