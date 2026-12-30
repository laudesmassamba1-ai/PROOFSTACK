import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join, posix, relative } from "node:path";
import { serveStatic } from "@hono/node-server/serve-static";
import type { Env, Hono } from "hono";

/**
 * Routes the SPA owns but a crawler must never index.
 *
 * `robots.txt` asks crawlers not to fetch them, but a disallowed URL can still be
 * indexed from an external link: the exclusion has to travel with the response.
 */
const PRIVATE_PREFIXES = [
  "/app",
  "/admin",
  "/onboarding",
  "/signin",
  "/signup",
  "/forgot-password",
  "/reset-password",
  "/verify-email",
  "/device",
] as const;

export function isPrivatePath(pathname: string): boolean {
  return PRIVATE_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  );
}

export type StaticDecision =
  | { kind: "redirect"; location: string; permanent: boolean }
  | { kind: "private-shell" }
  | { kind: "page" }
  | { kind: "not-found" };

/** Short addresses the browser app also understands, once it runs. */
const ALIASES: Record<string, string> = {
  "/legal": "/legal/terms",
  "/fr/legal": "/fr/legal/terms",
  "/login": "/signin",
  "/register": "/signup",
};

/**
 * Decide what the address of a page means. `pathname` is decoded and normalised: a doubled
 * slash would otherwise turn a redirect into a link to another site.
 *
 * It is one of: another spelling of a page (redirect to the one that is indexed), a screen
 * that needs a session (the bare shell, never indexed), a page written by the build, or an
 * unknown address (a real 404, never the home page with a 200).
 */
export function decideStatic(pathname: string, staticRoot: string): StaticDecision {
  const plain = pathname.replace(/(?:\/index\.html)?\/*$/, "") || "/";
  const alias = ALIASES[plain];
  if (alias) return { kind: "redirect", location: alias, permanent: true };
  // French is an address for the public pages only; elsewhere it is a preference.
  if (plain.startsWith("/fr/") && isPrivatePath(plain.slice(3))) {
    return { kind: "redirect", location: plain.slice(3), permanent: false };
  }
  if (plain === "/404" || plain === "/fr/404") return { kind: "not-found" };
  const known = plain === "/" || existsSync(join(staticRoot, plain, "index.html"));
  if (plain !== pathname && (known || isPrivatePath(plain))) {
    return { kind: "redirect", location: plain, permanent: true };
  }
  if (known) return { kind: "page" };
  if (isPrivatePath(plain)) return { kind: "private-shell" };
  return { kind: "not-found" };
}

/**
 * The policy the pages are served under.
 *
 * `app.ts` scopes its `default-src 'none'` to `/api/*` because that one is for JSON. A
 * page needs more: its own bundle, its inline styles, its fonts and images. Kept identical
 * to the edge (nginx, `vercel.json`) so no layer disagrees with another.
 */
const WEB_CSP = [
  "default-src 'self'",
  // Paddle.js v2 Checkout and live Retain (Retain is not loaded on sandbox accounts).
  "script-src 'self' https://cdn.paddle.com https://public.profitwell.com",
  "style-src 'self' 'unsafe-inline' https://cdn.paddle.com",
  "img-src 'self' data: blob: https://cdn.paddle.com https://app.agentaos.ai",
  "font-src 'self' data:",
  "connect-src 'self' https://api.paddle.com https://checkout-service.paddle.com https://www2.profitwell.com https://retain-api.profitwell.com https://api.profitwell-events.com https://retain-widgets-api.paddle.com",
  "frame-src 'self' https://buy.paddle.com https://checkout.paddle.com https://retain-widgets.paddle.com",
  "frame-ancestors 'self'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join("; ");

const PAGE_HEADERS = {
  "content-type": "text/html; charset=utf-8",
  "cache-control": "no-cache",
  "content-security-policy": WEB_CSP,
  "x-content-type-options": "nosniff",
  "x-frame-options": "SAMEORIGIN",
  "referrer-policy": "strict-origin-when-cross-origin",
};

/**
 * Files that must never be served, even if a build copy stray into dist.
 * Defence in depth: `.env*` and key material are rejected by name.
 */
const FORBIDDEN = ["/.env", "/.git", "/id_rsa", ".pem", "credentials"];

/** Extension-only request = asset. A missing asset is a 404, not a page. */
const ASSET_PATTERN = /\.(js|css|json|svg|png|jpg|jpeg|webp|ico|woff|woff2|txt|webmanifest|map)$/i;

/** Serve the built website after every API route: its files, then its pages. */
export function mountStaticSite<E extends Env>(app: Hono<E>, staticRoot: string): void {
  // The pages are part of the image: each is read once, then served from memory. Signed-in
  // visitors bypass nginx's cache, so each of their pages reached the disk.
  const pages = new Map<string, Uint8Array<ArrayBuffer>>();
  const read = async (...names: string[]) => {
    for (const name of names) {
      const file = join(staticRoot, name);
      const held = pages.get(file);
      if (held) return held;
      if (!existsSync(file)) continue;
      const html = new Uint8Array(await readFile(file));
      pages.set(file, html);
      return html;
    }
    return null;
  };

  // Hashed assets are immutable; a page is revalidated so a new deploy is picked up on the
  // next visit.
  app.use("/assets/*", async (c, next) => {
    c.header("Cache-Control", "public, max-age=31536000, immutable");
    await next();
  });
  // Files only: a folder is a page, and the pages have rules of their own below.
  const files = serveStatic({
    root: relative(process.cwd(), staticRoot) || ".",
    index: ".no-folder-index",
  });
  app.use("*", (c, next) => (c.req.path.endsWith(".html") ? next() : files(c, next)));

  app.get("*", async (c) => {
    const url = new URL(c.req.url);
    let pathname: string;
    try {
      pathname = posix.normalize(decodeURIComponent(url.pathname));
    } catch {
      return c.text("Adresse illisible.", 400);
    }
    if (FORBIDDEN.some((needle) => pathname.includes(needle))) {
      return c.text("Interdit.", 403);
    }
    if (pathname.startsWith("/api/")) {
      return c.json({ error: { code: "not_found", message: "Route inconnue." } }, 404);
    }
    // A hashed asset that missed is a broken reference: say so instead of serving a page
    // (a JS file served as HTML fails in confusing ways).
    if (ASSET_PATTERN.test(pathname)) {
      return c.text("Ressource introuvable.", 404);
    }

    const decision = decideStatic(pathname, staticRoot);
    if (decision.kind === "redirect") {
      const location = `${encodeURI(decision.location)}${url.search}`;
      return c.redirect(location, decision.permanent ? 301 : 302);
    }
    const missing = "Interface absente — build du web manquant.";
    if (decision.kind === "page") {
      const html = await read(join(pathname, "index.html"));
      if (!html) return c.text(missing, 503);
      const hidden: Record<string, string> = isPrivatePath(pathname)
        ? { "x-robots-tag": "noindex, nofollow" }
        : {};
      return c.body(html, 200, { ...PAGE_HEADERS, ...hidden });
    }
    const french = pathname === "/fr" || pathname.startsWith("/fr/");
    const html =
      decision.kind === "private-shell"
        ? await read("shell.html", "index.html")
        : await read(french ? "fr/404/index.html" : "404/index.html", "index.html");
    if (!html) return c.text(missing, 503);
    return c.body(html, decision.kind === "not-found" ? 404 : 200, {
      ...PAGE_HEADERS,
      "x-robots-tag": "noindex, nofollow",
    });
  });
}
