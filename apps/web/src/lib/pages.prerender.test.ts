import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { alternatesOf, resolveMeta, SITE } from "./page-meta.js";
import { INDEXABLE, PAGES } from "./pages.js";

/**
 * The shell a crawler receives.
 *
 * Every route of this app answers one document: without a build-time prerender, `/world`
 * and `/pricing` announce the home page's title and canonical, which is duplicate
 * content — the exact state a "no JavaScript" crawler found in production. These tests
 * pin the generated files against the catalogue, so a page added to `PAGES` without its
 * own static file (or a stray file nobody declares) fails here rather than in a search
 * console three weeks later.
 *
 * The script is imported with a guard (`PRERENDER_LIBRARY`) so importing it does not
 * write into `dist`: a test must not depend on the order of its own build.
 */

process.env.PRERENDER_LIBRARY = "1";
const { prerender, verify } = await import("../../scripts/prerender.js");

const dist = mkdtempSync(join(tmpdir(), "proofcore-prerender-"));
afterAll(() => rmSync(dist, { recursive: true, force: true }));

/** Left by the build: the bare shell, the list of chunks and the page renderer. */
const RENDERER = join(import.meta.dirname, "../../node_modules/.prerender");
const hasBuild = existsSync(join(RENDERER, "shell.html"));

const page = (path: string) => readFileSync(join(dist, path, "index.html"), "utf8");
const textOf = (html: string) =>
  html
    .slice(html.indexOf('<div id="root">'))
    .replace(/<svg\b[\s\S]*?<\/svg>/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ");

describe.skipIf(!hasBuild)("prerendered pages", () => {
  beforeAll(async () => {
    await prerender({ dist });
  }, 60_000);

  it("writes every public page in both languages, and nothing undeclared", () => {
    expect(verify({ dist })).toEqual([]);
    const files = readdirSync(dist, { recursive: true })
      .map(String)
      .filter((path) => path.endsWith("index.html"));
    const screens = Object.values(PAGES).filter((meta) => meta.noindex === true).length;
    // The « not found » page is not indexed, but a visitor reads it in either language.
    expect(files).toHaveLength(INDEXABLE.length * 2 + screens + 1);
  });

  it("gives each language its own title, canonical, alternates and structured data", () => {
    for (const meta of INDEXABLE) {
      for (const locale of ["en", "fr"] as const) {
        const { title, url } = resolveMeta(meta, locale);
        const html = page(url.replace(SITE, ""));
        expect(html).toContain(`<html lang="${locale}"`);
        expect(html, url).toContain(`<title>${title}</title>`);
        expect(html).toContain(`<link rel="canonical" href="${url}" />`);
        for (const alternate of alternatesOf(meta)) {
          expect(html).toContain(`hreflang="${alternate.hreflang}" href="${alternate.url}"`);
        }
        const blocks = [
          ...html.matchAll(/<script type="application\/ld\+json"[^>]*>(.*?)<\/script>/gs),
        ];
        expect(blocks, url).toHaveLength(1);
        const graph = JSON.parse(blocks[0]?.[1] ?? "{}")["@graph"] as {
          "@type": string;
          url?: string;
        }[];
        expect(graph.find((node) => node["@type"] === "WebPage")?.url).toBe(url);
        for (const type of ["Organization", "WebSite", "SoftwareApplication", "BreadcrumbList"]) {
          expect(
            graph.some((node) => node["@type"] === type),
            `${url}: no ${type}`
          ).toBe(true);
        }
      }
    }
  });

  it("carries the text of the page itself, not a list of search terms", () => {
    for (const meta of INDEXABLE) {
      for (const locale of ["en", "fr"] as const) {
        const { url } = resolveMeta(meta, locale);
        const html = page(url.replace(SITE, ""));
        expect(html.match(/<h1[\s>]/g), url).toHaveLength(1);
        const text = textOf(html);
        expect(text.split(" ").length, url).toBeGreaterThan(100);
        // Every page used to end with the same strip of forty queries.
        expect(text).not.toContain("ethical hacking · penetration testing");
      }
    }
    expect(textOf(page("/fr/pricing"))).toContain("Quatre offres, un seul moteur");
    expect(textOf(page("/pricing"))).toContain("Four plans, one engine");
  });

  it("links the pages of one language together", () => {
    for (const path of ["/pricing", "/docs", "/security"]) {
      expect(page("/")).toContain(`href="${path}"`);
      expect(page("/fr")).toContain(`href="/fr${path}"`);
    }
  });

  it("keeps the unpublished screens out of the index", () => {
    for (const meta of Object.values(PAGES).filter((entry) => entry.noindex === true)) {
      expect(page(meta.path)).toContain('<meta name="robots" content="noindex, nofollow" />');
    }
    const shell = readFileSync(join(dist, "shell.html"), "utf8");
    expect(shell).toContain('<meta name="robots" content="noindex, nofollow" />');
    expect(shell).toContain('<div id="root"></div>');
  });
});

describe.skipIf(hasBuild)("prerendered pages (no build)", () => {
  it("needs a build to run against", () => {
    expect(existsSync(join(RENDERER, "shell.html"))).toBe(false);
  });
});
