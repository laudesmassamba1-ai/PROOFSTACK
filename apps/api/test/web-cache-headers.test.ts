import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * The cache policy of the static site, as Cloudflare Pages will apply it.
 *
 * Pages applies `_headers` rules in file order. A request inherits every matching rule; a
 * header set twice is joined with ", ", and `! Name` removes what earlier rules set
 * (developers.cloudflare.com/pages/configuration/headers). This test evaluates the file
 * with exactly those rules, so a rule moved above `/*` — which would join two
 * `Cache-Control` values into a contradictory one — fails here rather than in production.
 */

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const headersFile = readFileSync(join(root, "apps/web/public/_headers"), "utf8");

interface Rule {
  pattern: string;
  lines: string[];
}

function parse(source: string): Rule[] {
  const rules: Rule[] = [];
  for (const raw of source.split("\n")) {
    if (raw.trim() === "" || raw.trimStart().startsWith("#")) continue;
    if (/^\s/.test(raw)) {
      const current = rules.at(-1);
      if (!current) throw new Error(`Header line outside a rule: ${raw}`);
      current.lines.push(raw.trim());
    } else {
      rules.push({ pattern: raw.trim(), lines: [] });
    }
  }
  return rules;
}

function matches(pattern: string, path: string): boolean {
  const regex = new RegExp(
    `^${pattern
      .split("*")
      .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
      .join(".*")}$`
  );
  return regex.test(path);
}

function headersFor(path: string): Map<string, string> {
  const result = new Map<string, string>();
  for (const rule of parse(headersFile)) {
    if (!matches(rule.pattern, path)) continue;
    for (const line of rule.lines) {
      if (line.startsWith("!")) {
        result.delete(line.slice(1).trim().toLowerCase());
        continue;
      }
      const at = line.indexOf(":");
      const name = line.slice(0, at).trim().toLowerCase();
      const value = line.slice(at + 1).trim();
      const previous = result.get(name);
      result.set(name, previous === undefined ? value : `${previous}, ${value}`);
    }
  }
  return result;
}

const CSP =
  "default-src 'self'; script-src 'self' https://cdn.paddle.com https://public.profitwell.com; style-src 'self' 'unsafe-inline' https://cdn.paddle.com; img-src 'self' data: blob: https://cdn.paddle.com https://app.agentaos.ai; font-src 'self' data:; connect-src 'self' https://proofcore-api.laudesmassamba1.workers.dev https://api.paddle.com https://checkout-service.paddle.com https://www2.profitwell.com https://retain-api.profitwell.com https://api.profitwell-events.com https://retain-widgets-api.paddle.com; frame-src 'self' https://buy.paddle.com https://checkout.paddle.com https://retain-widgets.paddle.com; frame-ancestors 'self'; base-uri 'self'; form-action 'self'; object-src 'none'";

describe("static site cache headers (_headers)", () => {
  it("revalidates every page, including client-side routes and prerendered pages", () => {
    for (const path of ["/", "/index.html", "/pricing", "/app/overview", "/changelog/"]) {
      expect(headersFor(path).get("cache-control"), path).toBe("no-cache");
    }
  });

  it("caches hashed build assets and hashed fonts for a year, with one value only", () => {
    for (const path of [
      "/assets/Account-Dhd__w9Z.js",
      "/assets/AiChat-DL_yh-VE.css",
      "/fonts/archivo-latin-d63de74ee5ad.woff2",
    ]) {
      expect(headersFor(path).get("cache-control"), path).toBe(
        "public, max-age=31536000, immutable"
      );
    }
  });

  it("gives media with stable names a day, never `immutable`", () => {
    for (const path of ["/film/visite.mp4", "/og/default-fr.jpg", "/hero/nature-wave.webp"]) {
      const value = headersFor(path).get("cache-control") ?? "";
      expect(value, path).toBe("public, max-age=86400, stale-while-revalidate=604800");
      expect(value).not.toContain("immutable");
    }
  });

  it("only names a font file immutable when its name carries a content hash", () => {
    const fontsDir = join(root, "apps/web/public/fonts");
    for (const name of readdirSync(fontsDir)) {
      expect(name, "an unhashed file under /fonts would be cached a year").toMatch(
        /-[0-9a-f]{12}\.woff2$/
      );
    }
  });

  it("keeps the security policy unchanged on every path", () => {
    for (const path of ["/", "/pricing", "/assets/a.js", "/fonts/x.woff2", "/film/visite.mp4"]) {
      const headers = headersFor(path);
      expect(headers.get("content-security-policy"), path).toBe(CSP);
      expect(headers.get("x-frame-options")).toBe("SAMEORIGIN");
      expect(headers.get("strict-transport-security")).toBe(
        "max-age=63072000; includeSubDomains; preload"
      );
    }
  });
});
