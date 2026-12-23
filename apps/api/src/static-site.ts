import { existsSync } from "node:fs";
import { join } from "node:path";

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
  | { kind: "redirect"; location: string }
  | { kind: "private-shell" }
  | { kind: "shell" }
  | { kind: "not-found" };

/**
 * Decide what a non-API request means once the static file server has declined it.
 *
 * Prerendered pages already exist on disk and are served before this runs. What is left
 * is: a directory URL with a slash (redirect to the canonical form), an authenticated
 * route (serve the shell but mark it noindex), an unknown address (a real 404, never the
 * home page with a 200), or the home page itself.
 */
export function decideStatic(pathname: string, staticRoot: string): StaticDecision {
  if (pathname === "/404" || pathname.startsWith("/404/")) {
    return { kind: "not-found" };
  }
  if (pathname !== "/" && pathname.endsWith("/")) {
    return { kind: "redirect", location: pathname.replace(/\/+$/, "") };
  }
  if (isPrivatePath(pathname)) return { kind: "private-shell" };
  if (pathname === "/" || existsSync(join(staticRoot, pathname, "index.html"))) {
    return { kind: "shell" };
  }
  return { kind: "not-found" };
}
