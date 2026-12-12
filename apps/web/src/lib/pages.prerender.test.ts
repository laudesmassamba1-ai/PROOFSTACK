import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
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

/** The built shell, copied next to the generated pages: the script rewrites `dist`. */
const DIST_DIR = join(import.meta.dirname, "../../dist");
const hasBuild = existsSync(join(DIST_DIR, "index.html"));
if (hasBuild) copyFileSync(join(DIST_DIR, "index.html"), join(dist, "index.html"));

describe.skipIf(!hasBuild)("prerendered pages", () => {
  it("writes one file per declared page and none it does not declare", () => {
    const written = prerender({ dist });
    expect(written).toHaveLength(Object.keys(PAGES).length);
    expect(verify({ dist })).toEqual([]);
    const files = readdirSync(dist, { recursive: true })
      .map(String)
      .filter((path) => path.endsWith("index.html"));
    expect(files).toHaveLength(Object.keys(PAGES).length);
  });

  it("gives every indexable page its own title, canonical and structured data", () => {
    prerender({ dist });
    for (const meta of INDEXABLE) {
      const file =
        meta.path === "/" ? join(dist, "index.html") : join(dist, meta.path, "index.html");
      const html = readFileSync(file, "utf8");
      expect(html, `${meta.path} keeps the shell title`).toContain(
        `<title>${meta.en.title}</title>`
      );
      expect(html).toContain(
        `<link rel="canonical" href="https://proofcore.online${meta.path === "/" ? "/" : meta.path}" />`
      );
      // The built shell may already carry its own JSON-LD block; the page one is the
      // block this script writes, and it is the one that must name this URL.
      const blocks = [
        ...html.matchAll(/<script type="application\/ld\+json"[^>]*>(.*?)<\/script>/gs),
      ];
      expect(blocks.length, `${meta.path} has no structured data`).toBeGreaterThan(0);
      const graph = blocks.flatMap((block) => {
        try {
          return (JSON.parse(block[1] ?? "{}")["@graph"] ?? []) as {
            "@type": string;
            url?: string;
          }[];
        } catch {
          return [];
        }
      });
      const webpage = graph.find((node) => node["@type"] === "WebPage");
      expect(webpage?.url).toBe(`https://proofcore.online${meta.path === "/" ? "/" : meta.path}`);
      for (const type of ["Organization", "WebSite", "SoftwareApplication", "BreadcrumbList"]) {
        expect(
          graph.some((node) => node["@type"] === type),
          `${meta.path}: no ${type}`
        ).toBe(true);
      }
    }
  });

  it("keeps the unpublished screens out of the index", () => {
    prerender({ dist });
    const noindex = Object.values(PAGES).filter((meta) => meta.noindex === true);
    expect(noindex.length).toBeGreaterThan(0);
    for (const meta of noindex) {
      const html = readFileSync(join(dist, meta.path, "index.html"), "utf8");
      expect(html).toContain('<meta name="robots" content="noindex, nofollow" />');
    }
  });

  it("leaves a body a reader without JavaScript can use, with one heading level", () => {
    prerender({ dist });
    const html = readFileSync(join(dist, "world", "index.html"), "utf8");
    // The fallback must not add a heading: the app renders the page's one <h1>, and a
    // second one in the static body would be a structure no reader should meet.
    expect(html.match(/<h1/g) ?? []).toHaveLength(0);
    expect(html).toContain('id="root"');
    expect(html).toContain("global compatibility");
    // Every section of the site is reachable from the fallback: a crawler that cannot run
    // the bundle still discovers the pages instead of relying on the sitemap alone.
    for (const path of ["/pricing", "/docs", "/security"]) expect(html).toContain(`href="${path}"`);
  });
});

describe.skipIf(hasBuild)("prerendered pages (no build)", () => {
  it("needs a build to run against", () => {
    mkdirSync(dist, { recursive: true });
    expect(existsSync(join(DIST_DIR, "index.html"))).toBe(false);
  });
});
