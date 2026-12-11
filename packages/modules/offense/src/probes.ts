/**
 * OFFENSE — the part of the audit that reads a site the way an attacker does, without
 * attacking it.
 *
 * Three things separate this from the passive FAIL module:
 *
 *   1. **It reads the JavaScript.** A modern app ships its API surface in the bundle: every
 *      `fetch("/api/...")`, every route string, every endpoint literal. That is public
 *      information — the browser downloads it — and it is exactly what a person maps first.
 *      Reading it reveals endpoints the HTML never mentions.
 *   2. **It reasons about consistency.** A 401 on one admin route and a 200 on another is a
 *      finding nobody sees by looking at a single page. Comparing what the app *claims*
 *      (routes it links) with what it *serves* (statuses it returns) is the coherence check.
 *   3. **It looks at operations.** Source maps, build metadata, debug flags, exposed
 *      directories: the DevOps surface that tells an attacker which framework, which
 *      environment and which mistakes are in play.
 *
 * What it never does: send a payload that writes, deletes, executes or escalates. Every
 * probe is a GET, bounded in count, and only against a site whose owner proved control.
 */

export type ScanStatus = "PASS" | "WARN" | "FAIL" | "SKIPPED";

export interface OffenseFinding {
  module: "offense";
  id: string;
  status: ScanStatus;
  observed: string;
  why: string;
}

function finding(id: string, status: ScanStatus, observed: string, why: string): OffenseFinding {
  return { module: "offense", id, status, observed, why };
}

// --------------------------------------------------------------------- API surface

/** Endpoints a bundle mentions. Absolute URLs are kept only for the site's own origin. */
export interface ApiSurface {
  /** Paths such as `/api/v1/users`, deduplicated, in bundle order. */
  paths: string[];
  /** Absolute URLs on the same origin. */
  absolute: string[];
  /** Third-party hosts the bundle actually calls (analytics, auth, payments). */
  thirdParty: string[];
  /** URLs that appear as content (catalogue links, docs) — not network calls. */
  contentHosts: string[];
  /** How many bundles were read. */
  bundles: number;
}

const API_PATH =
  /["'`](\/(?:api|v\d+|graphql|rest|internal|admin|auth|users?|accounts?|orders?|payments?|invoices?|webhooks?)(?:\/[A-Za-z0-9_\-{}$:.]*)*)["'`]/g;
/**
 * An absolute URL in the bundle, quoted or not.
 *
 * HTML written into a string often leaves the attribute unquoted:
 * `<a href=https://iana.org/help>`. Requiring quotes missed those, so a documentation
 * link was invisible to the content list and only the call regex could see it — which
 * is how it ended up counted as a third-party call.
 */
const ABSOLUTE_URL =
  /(?:["'`](https?:\/\/[A-Za-z0-9.-]+(?::\d+)?(?:\/[^"'`\s]*)?)["'`]|=\s*(https?:\/\/[A-Za-z0-9.-]+(?::\d+)?(?:\/[^"'`\s>]*)?))/g;
/**
 * An absolute URL is a network call only in a call/load position.
 *
 * `href=` is deliberately absent: a link is content, not a call. The bundle of
 * example.com contains `href=https://iana.org/help/example-domain` — a documentation
 * link — and counting it as a third-party call reported a host the page never contacts.
 * `src=` stays: a script, an image or an iframe is fetched by the browser itself.
 */
const RUNTIME_URL =
  /(?:fetch\s*\(|axios\.(?:get|post)\s*\(|new\s+WebSocket\s*\(|src\s*=)\s*["'`]?(https?:\/\/[A-Za-z0-9.-]+)/gi;

/**
 * Reads the API surface out of one or more JavaScript bundles.
 *
 * The regexes are deliberately narrow: a path has to look like an API route, not like any
 * string that starts with a slash. A bundle that mentions `/api/users` is telling the
 * reader that endpoint exists; a bundle that mentions `/images/logo.png` is not.
 */
export function readApiSurface(
  bundles: { url: string; text: string }[],
  origin: string
): ApiSurface {
  const paths = new Set<string>();
  const absolute = new Set<string>();
  const thirdParty = new Set<string>();
  const contentHosts = new Set<string>();
  let ownOrigin: string | null = null;
  try {
    ownOrigin = new URL(origin).origin;
  } catch {
    ownOrigin = null;
  }

  for (const bundle of bundles) {
    for (const match of bundle.text.matchAll(API_PATH)) {
      const path = match[1];
      if (!path || path.length > 200) continue;
      // A template literal with a variable is still a route: keep it, the shape matters.
      paths.add(path);
    }
    for (const match of bundle.text.matchAll(ABSOLUTE_URL)) {
      const raw = match[1] ?? match[2];
      if (!raw) continue;
      try {
        const url = new URL(raw);
        if (ownOrigin && url.origin === ownOrigin) {
          absolute.add(url.pathname + url.search);
        } else if (!/fonts\.googleapis|fonts\.gstatic|w3\.org|schema\.org/i.test(url.host)) {
          contentHosts.add(url.host);
        }
      } catch {
        // A malformed literal is not a route.
      }
    }
  }
  for (const bundle of bundles) {
    for (const match of bundle.text.matchAll(RUNTIME_URL)) {
      const raw = match[1];
      if (!raw) continue;
      try {
        const url = new URL(raw);
        if (ownOrigin && url.origin === ownOrigin) continue;
        if (/fonts\.googleapis|fonts\.gstatic|w3\.org|schema\.org/i.test(url.host)) continue;
        thirdParty.add(url.host);
        contentHosts.delete(url.host);
      } catch {
        // A malformed literal is not a call.
      }
    }
  }
  return {
    paths: [...paths].sort(),
    absolute: [...absolute].sort(),
    thirdParty: [...thirdParty].sort(),
    contentHosts: [...contentHosts].sort(),
    bundles: bundles.length,
  };
}

/**
 * The coherence question: does the app expose more than it links?
 *
 * A route that appears in the bundle but nowhere in the HTML is not a defect by itself —
 * every SPA does that. It becomes a finding when the route looks privileged (`admin`,
 * `internal`, `debug`, `export`, `billing`) and the page never mentions it: that is the
 * shape of an endpoint someone forgot to gate.
 */
export function surfaceFindings(surface: ApiSurface, html: string): OffenseFinding[] {
  const findings: OffenseFinding[] = [];
  if (surface.bundles === 0) {
    return [
      finding(
        "api_surface_read",
        "WARN",
        "no JavaScript bundle was read",
        "Without the bundle, the API surface stays unknown: this is a warning, not a pass."
      ),
    ];
  }

  findings.push(
    finding(
      "api_surface_read",
      "PASS",
      `${surface.paths.length} route(s) and ${surface.thirdParty.length} third-party host(s) read from ${surface.bundles} bundle(s)`,
      "The bundle is public: reading it is what a visitor's browser already does."
    )
  );

  const privileged = surface.paths.filter((path) =>
    /\/(?:admin|internal|debug|export|billing|superuser|impersonate|impersonation|sudo|root)\b/i.test(
      path
    )
  );
  const unlinked = privileged.filter((path) => !html.includes(path));
  findings.push(
    finding(
      "privileged_routes",
      privileged.length === 0 ? "PASS" : unlinked.length > 0 ? "WARN" : "PASS",
      privileged.length === 0
        ? "no privileged-looking route in the bundle"
        : `${unlinked.length} of ${privileged.length} privileged route(s) never appear in the page`,
      "A privileged endpoint the interface never mentions is one nobody reviewed from the outside."
    )
  );

  const thirdParty = surface.thirdParty;
  findings.push(
    finding(
      "third_party_surface",
      thirdParty.length === 0 ? "PASS" : thirdParty.length <= 5 ? "WARN" : "FAIL",
      thirdParty.length === 0
        ? "the bundle talks to no third-party host"
        : `${thirdParty.length} third-party host(s): ${thirdParty.slice(0, 8).join(", ")}`,
      "Every third-party host in the bundle is a party that sees your visitors and can change what runs."
    )
  );

  return findings;
}

// ------------------------------------------------------------------- DevOps surface

/**
 * Build metadata that a normal visitor already receives: response headers and the HTML.
 *
 * This half of the DevOps surface is passive, so it can run on any site without touching
 * a private path. The active half (source maps, debug endpoints, config files) stays
 * behind the ownership gate.
 */
export function passiveRuntimeFindings(input: {
  html: string;
  headers: Headers;
}): OffenseFinding[] {
  const findings: OffenseFinding[] = [];
  const { html, headers } = input;

  const buildHeader = [
    "x-vercel-id",
    "x-served-by",
    "x-powered-by",
    "server",
    "x-generator",
  ].filter((name) => headers.get(name) !== null);
  findings.push(
    finding(
      "build_fingerprint",
      buildHeader.length === 0 ? "PASS" : buildHeader.length <= 2 ? "WARN" : "FAIL",
      buildHeader.length === 0
        ? "no build or platform header"
        : `${buildHeader.length} fingerprint header(s): ${buildHeader.join(", ")}`,
      "A precise version tells an attacker which known defect applies before they try anything."
    )
  );

  const inlineEnv =
    /(?:NODE_ENV|REACT_APP_|VITE_|NEXT_PUBLIC_)[A-Z0-9_]*\s*[:=]\s*["'][^"']{4,}/.test(html);
  findings.push(
    finding(
      "build_env_in_html",
      inlineEnv ? "WARN" : "PASS",
      inlineEnv
        ? "environment variables are inlined in the HTML"
        : "no inlined environment variable",
      "A build that inlines its environment publishes every value it was given, secrets included."
    )
  );

  return findings;
}

/** Build and environment metadata that should not reach production. */
export function devopsFindings(input: {
  html: string;
  headers: Headers;
  paths: { path: string; status: number | null; contentType: string | null }[];
}): OffenseFinding[] {
  const findings: OffenseFinding[] = passiveRuntimeFindings(input);
  const { paths } = input;

  const sourceMap = paths.filter((entry) => entry.path.endsWith(".map"));
  findings.push(
    finding(
      "source_maps",
      sourceMap.length === 0 ? "PASS" : "WARN",
      sourceMap.length === 0
        ? "no source map reachable"
        : `${sourceMap.length} source map(s) served: ${sourceMap
            .map((entry) => entry.path)
            .slice(0, 5)
            .join(", ")}`,
      "A source map hands the original source, comments and internal names to anyone who asks."
    )
  );

  const debugPaths = paths.filter((entry) =>
    /\/(?:debug|__debug__|phpinfo|_profiler|telescope|actuator|__webpack_hmr|hot-update)\b/i.test(
      entry.path
    )
  );
  const debugOpen = debugPaths.filter((entry) => entry.status !== null && entry.status < 400);
  findings.push(
    finding(
      "debug_endpoints",
      debugPaths.length === 0 ? "PASS" : debugOpen.length > 0 ? "FAIL" : "PASS",
      debugPaths.length === 0
        ? "no debug endpoint probed"
        : debugOpen.length > 0
          ? `${debugOpen.length} debug endpoint(s) answer: ${debugOpen
              .map((entry) => entry.path)
              .slice(0, 5)
              .join(", ")}`
          : `${debugPaths.length} debug path(s) probed, none answered`,
      "A debug endpoint in production exposes configuration, queries and sometimes a shell."
    )
  );

  const envLeak = paths.filter(
    (entry) =>
      /\/(?:\.env|\.git\/config|\.aws\/credentials|config\.json|secrets\.json)$/i.test(
        entry.path
      ) &&
      entry.status !== null &&
      entry.status < 400
  );
  findings.push(
    finding(
      "config_exposure",
      envLeak.length === 0 ? "PASS" : "FAIL",
      envLeak.length === 0
        ? "no configuration file answered"
        : `${envLeak.length} configuration file(s) served: ${envLeak.map((entry) => entry.path).join(", ")}`,
      "A served .env or .git is every credential in the project, in one request."
    )
  );

  return findings;
}

// ------------------------------------------------------------------ authorization

/**
 * The consistency check an attacker runs first: the same class of route, two answers.
 *
 * It compares statuses, never content: a 401 next to a 200 on routes of the same family is
 * the signature of a gate applied to one endpoint and forgotten on its neighbour. Reading
 * the bodies would be reading someone's data, which this module never does.
 */
export function authorizationFindings(
  probes: { path: string; status: number | null }[]
): OffenseFinding[] {
  const answered = probes.filter((probe) => probe.status !== null);
  if (answered.length === 0) {
    return [
      finding(
        "auth_consistency",
        "WARN",
        "no authenticated probe answered",
        "Without an answer there is nothing to compare: this is a warning, not a pass."
      ),
    ];
  }

  const guarded = answered.filter((probe) => probe.status === 401 || probe.status === 403);
  const open = answered.filter((probe) => probe.status !== null && probe.status < 400);
  const findings: OffenseFinding[] = [];

  findings.push(
    finding(
      "auth_consistency",
      guarded.length > 0 && open.length > 0 ? "WARN" : "PASS",
      guarded.length > 0 && open.length > 0
        ? `${guarded.length} route(s) refuse an anonymous request, ${open.length} answer: ${open
            .map((probe) => probe.path)
            .slice(0, 5)
            .join(", ")}`
        : guarded.length > 0
          ? `every probed route refuses an anonymous request (${guarded.length})`
          : `every probed route answers anonymously (${open.length})`,
      "Two routes of the same family with two different answers is how a missing gate looks from outside."
    )
  );

  const leaked = answered.filter(
    (probe) => probe.status !== null && probe.status >= 500 && probe.status < 600
  );
  findings.push(
    finding(
      "error_consistency",
      leaked.length === 0 ? "PASS" : "WARN",
      leaked.length === 0
        ? "no probed route answered with a server error"
        : `${leaked.length} route(s) answered 5xx: ${leaked
            .map((probe) => probe.path)
            .slice(0, 5)
            .join(", ")}`,
      "A 500 on an unauthenticated request often means the handler ran before the gate."
    )
  );

  return findings;
}

/** The paths the active probe is allowed to try. GET only, bounded, never a write. */
export const PROBE_PATHS = [
  "/.env",
  "/.git/config",
  "/.well-known/security.txt",
  "/robots.txt",
  "/sitemap.xml",
  "/api",
  "/api/health",
  "/api/v1/health",
  "/debug",
  "/actuator/health",
  "/phpinfo.php",
  "/server-status",
  "/.DS_Store",
  "/backup.zip",
  "/config.json",
] as const;
