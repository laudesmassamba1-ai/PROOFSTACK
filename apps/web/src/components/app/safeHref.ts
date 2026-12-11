/**
 * Which link an assistant's answer is allowed to render.
 *
 * The answers are model output, and the draft is fed by data a project owner supplied:
 * a crawled page, an imported file, a run report. A `[label](javascript:…)` in any of
 * those, rendered as `href`, is script in this origin — with the visitor's session.
 * React would block the most obvious `javascript:` form, but not every spelling of it,
 * and `data:`/`vbscript:`/protocol-relative links reach other places by accident.
 *
 * The rule: only `http:` and `https:`. A relative link is resolved against the site; a
 * relative link is not a hazard by itself, but in a chat "see [here](/app/x)" is more
 * often a broken absolute URL, so anything else keeps its text and loses its target.
 */

const ALLOWED_PROTOCOLS = new Set(["http:", "https:", "mailto:"]);

/** The URL to put in `href`, or `null` when the text must render as plain text. */
export function safeHref(raw: string, base: string | undefined): string | null {
  const value = raw.trim();
  if (value.length === 0) return null;
  // Protocol-relative (`//host`) inherits the scheme, so it is a real destination.
  if (value.startsWith("//")) return `https:${value}`;
  // A fragment or a path on this site: no scheme to abuse.
  if (value.startsWith("#") || value.startsWith("/")) {
    try {
      const url = new URL(value, base ?? "https://invalid.invalid");
      return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : null;
    } catch {
      return null;
    }
  }
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    // No scheme at all ("example.com/a"): treat it as a site path, never as a script.
    try {
      const url = new URL(`https://${value}`);
      return ALLOWED_PROTOCOLS.has(url.protocol) ? url.toString() : null;
    } catch {
      return null;
    }
  }
  if (!ALLOWED_PROTOCOLS.has(url.protocol)) return null;
  return url.toString();
}

/** True when a rendered link leaves the site and must carry `rel="noreferrer"`. */
export function isExternalHref(href: string, base: string | undefined): boolean {
  try {
    // `href` may still be relative here (a route, a fragment): resolve it first.
    const origin = new URL(base ?? "https://invalid.invalid").origin;
    return new URL(href, base ?? "https://invalid.invalid").origin !== origin;
  } catch {
    return true;
  }
}
