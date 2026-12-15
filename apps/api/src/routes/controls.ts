import type { ScanModule } from "@proofcore/core";
import { allControls } from "@proofcore/core";
import { Hono } from "hono";
import type { AppEnv } from "../http/services.js";

/**
 * The control registry, readable by anyone.
 *
 * This is deliberately public: it says what the product can check and how each check can
 * be fixed, which is the same information a visitor needs before paying. It carries no
 * customer data, no scan result and no secret — only the catalogue.
 *
 * It is also what makes the explanations deterministic: the web app and the CLI render
 * these entries instead of asking a model to describe a finding.
 */
/**
 * One serialised answer per (locale, module), built once per process.
 *
 * The catalogue is code: it only changes with a deploy, and a deploy starts a new
 * process. Rebuilding and re-serialising every entry on each request was pure CPU, and
 * every page that names a control asks for it. The ETag lets a browser that already holds
 * the catalogue revalidate with a 304 and an empty body.
 */
interface CachedCatalogue {
  body: string;
  etag: string;
}
const catalogueCache = new Map<string, CachedCatalogue>();

async function buildCatalogue(locale: "fr" | "en", module: ScanModule | undefined) {
  const items = allControls()
    .filter((control) => (module ? control.module === module : true))
    .map((control) => {
      const copy = locale === "en" ? control.en : control.fr;
      return {
        id: control.id,
        module: control.module,
        title: copy.title,
        objective: copy.objective,
        consequence: copy.consequence,
        fix: copy.fix,
        verify: copy.verify,
        fixes: control.fixes,
        complexity: control.complexity,
        risk: control.risk,
        method: control.method,
        result: control.result,
        ...(control.aliasOf === undefined ? {} : { aliasOf: control.aliasOf }),
      };
    });
  const body = JSON.stringify({ locale, count: items.length, items });
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(body));
  const hex = [...new Uint8Array(digest)]
    .slice(0, 12)
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
  return { body, etag: `"${hex}"` };
}

/** True when an `If-None-Match` header names this tag (weak comparison, RFC 9110). */
function matchesEtag(header: string | undefined, etag: string): boolean {
  if (!header) return false;
  if (header.trim() === "*") return true;
  return header
    .split(",")
    .map((tag) => tag.trim().replace(/^W\//, ""))
    .includes(etag);
}

export function controlRoutes(): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  app.get("/controls", async (c) => {
    const locale = c.req.query("locale") === "en" ? "en" : "fr";
    const requested = c.req.query("module");
    const modules: ScanModule[] = ["fail", "clean", "flow", "world", "exit", "offense"];
    const module = modules.find((item) => item === requested);

    const key = `${locale}|${module ?? "*"}`;
    // The value is cached, never the pending promise: a Worker may not await in one
    // request a promise another request started.
    const cached = catalogueCache.get(key) ?? (await buildCatalogue(locale, module));
    catalogueCache.set(key, cached);
    const { body, etag } = cached;

    // The catalogue changes when the product ships — and a deploy must not leave the app
    // quoting yesterday's control text in a PDF. So the browser revalidates every time
    // (`no-cache`), and the ETag makes that revalidation a 304 with no body.
    c.header("Cache-Control", "no-cache");
    c.header("ETag", etag);
    if (matchesEtag(c.req.header("if-none-match"), etag)) {
      return c.body(null, 304);
    }
    c.header("Content-Type", "application/json");
    return c.body(body, 200);
  });

  return app;
}
