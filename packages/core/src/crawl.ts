/**
 * Crawling a site, the way a person with a browser would.
 *
 * A one-page scan answers "what does this URL return". It cannot answer the questions that
 * actually cost money: which links are broken, which pages disagree about their title, how
 * heavy the site is, whether the login wall hides half of it. Those need more than one
 * request, and doing it by hand is how a "scan" ends up being three random pages.
 *
 * The rules this crawler keeps:
 *
 *   - **Same origin by default.** A scan must not wander onto other people's sites.
 *   - **Bounded.** Pages, concurrency, response time and bytes all have a ceiling, so a
 *     crawl of a 50 000-page site cannot flood a host. Depth itself is not capped: an
 *     application reachable only through five nested links must still be read.
 *   - **Polite.** `robots.txt` is honoured for our user agent, including `Crawl-delay`, and
 *     a `Disallow: /` stops the crawl with an explanation rather than being ignored.
 *   - **Honest about what it did not read.** A page that timed out, was blocked by robots, or
 *     was skipped by a limit is reported as such, never counted as passing.
 */

import { READABLE_COOKIE } from "@proofcore/module-fail";
import { isClientShell, type PageRenderer } from "./page-scan.js";
import { readHtmlTitle } from "./text.js";

export interface CrawlPage {
  url: string;
  /** Final URL after redirects. */
  finalUrl: string;
  status: number;
  contentType: string;
  bytes: number;
  durationMs: number;
  depth: number;
  html: string;
  /** What the server sent, when `html` is the document a browser drew from it. */
  served?: { html: string; bytes: number };
  /**
   * Response headers, kept so the page can be measured without a second request.
   * `set-cookie` is reduced to its flags: a cookie value is a session, not evidence.
   */
  headers?: Record<string, string>;
  title: string | null;
  /** Same-origin links found in the page, absolute. */
  links: string[];
  /** External links found in the page, absolute and deduplicated. */
  externalLinks: string[];
  assets: { kind: "script" | "style" | "image" | "font"; url: string }[];
  /** True when the page answered with an error or could not be read at all. */
  error: string | null;
}

export interface CrawlOptions {
  maxPages?: number;
  maxDepth?: number;
  /** Pages fetched at the same time. Kept low on purpose: a scan is a guest. */
  concurrency?: number;
  timeoutMs?: number;
  maxBytesPerPage?: number;
  /** Follow links outside the start origin. Off by default. */
  allowExternal?: boolean;
  /**
   * Pages read before this session, by address. One the server still answers with the same
   * links shows nothing new to this account: its drawn document is reused.
   */
  known?: ReadonlyMap<string, CrawlPage>;
  /** Extra URLs to read before following links (a sitemap, a known path). */
  seedUrls?: string[];
  /**
   * Seeds that are part of the authenticated application, not a sitemap declaration.
   * Unlike ordinary seeds they expand the frontier, so a signed-in landing page can
   * reveal the private pages a public home page never links to.
   */
  expandSeeds?: boolean;
  /** Only URLs matching this path prefix are crawled. */
  pathPrefix?: string;
  /**
   * Follow in-document routes (`#/profil`, `#!/messages`).
   *
   * A hash-routed single-page application keeps every screen behind the fragment: the
   * server serves one document, and the member pages exist only once the browser has
   * rendered that fragment. Ignoring the fragment reads the front page and reports a
   * site of one page. Plain `#section` anchors are never followed; only routes are.
   * On by default; turn it off when the fragments are not screens.
   */
  hashRoutes?: boolean;
  /** URLs matching any of these patterns are skipped (logout, delete, …). */
  exclude?: RegExp[];
  /** Read `robots.txt` and `sitemap.xml`. On by default. */
  respectRobots?: boolean;
  /** Fetch injection, for tests. */
  fetchImpl?: typeof fetch;
  /** Headers for every request: the session cookie of a signed-in crawl. */
  headers?: Record<string, string>;
  /** `Cookie` header supplier, so a session jar can drive the whole crawl. */
  cookieHeader?: (url: string) => string | null;
  /**
   * Called with each page read; `true` means "read it once more". A signed-in crawl uses it
   * to notice that the site closed the session, sign in again, and not lose the page.
   */
  again?: (page: CrawlPage) => Promise<boolean>;
  /** SSRF guard, injected so the CLI can allow a local target and the API cannot. */
  guard?: (url: URL) => void;
  /**
   * Browser renderer, injected by a deployment that has one.
   *
   * A single-page application serves one HTML shell for every route and puts its real
   * links in the DOM. Reading only the server response finds no link, so the crawl stops
   * at one page and the report claims a site it never walked. When a renderer is present
   * and the response is a shell, the DOM is read instead — links included.
   */
  renderer?: PageRenderer;
  /**
   * Called for each page read. `discovered` is how many pages were read so far; `known`
   * adds the addresses already queued and not yet read, so a live view can say "page 3
   * of 7 known so far" without guessing the end.
   */
  onPage?: (page: CrawlPage, discovered: number, known: number) => void;
}

export interface CrawlResult {
  startUrl: string;
  origin: string;
  pages: CrawlPage[];
  /** URLs discovered but not read, with the reason. */
  skipped: { url: string; reason: string }[];
  robots: { found: boolean; disallowed: string[]; crawlDelayMs: number | null } | null;
  sitemap: { found: boolean; urls: number } | null;
  /** True when at least one limit was hit: the report must say the crawl was partial. */
  truncated: boolean;
  truncatedBy: "pages" | "depth" | null;
  durationMs: number;
  requests: number;
}

const USER_AGENT =
  "Mozilla/5.0 (compatible; PROOFCORE-Scan/1.1; +https://proofcore.online/security)";
const SKIP_EXTENSIONS = new Set([
  "jpg",
  "jpeg",
  "png",
  "gif",
  "webp",
  "avif",
  "svg",
  "ico",
  "pdf",
  "zip",
  "gz",
  "tar",
  "mp4",
  "mp3",
  "wav",
  "woff",
  "woff2",
  "ttf",
  "otf",
  "eot",
  "css",
  "js",
  "map",
  "json",
  "xml",
  "txt",
  "csv",
]);

/**
 * Addresses that end a session, in the spellings sites really use: `/logout`, `/log-out`,
 * `/users/sign_out`, `/wp-login.php?action=logout`, `/se-d%C3%A9connecter`, `/session/end`.
 * A whole word is required: `/blog-output` is an article.
 */
const ENDS_SESSION =
  /(?:^|[^a-z])(?:(?:log|sign)[-_. ]?(?:out|off)|(?:se[-_ ]?)?d[ée]connect(?:er|e|ion)?|d[ée]connexion|disconnect|end[-_]?session|sessions?\/(?:end|destroy|close|delete)|abmelden|ausloggen|cerrar[-_ ]?sesi[oó]n|encerrar[-_ ]?sess[aã]o)(?:$|[^a-z])/i;
/** The same, as a person reads it on the link. */
const SIGN_OUT_LABEL =
  /^(?:log ?out|log ?off|sign ?out|sign ?off|(?:se |me )?d[ée]connecter|d[ée]connexion|quitter la session|abmelden|ausloggen|cerrar sesi[oó]n|salir|sair|esci)$/i;

/** True when following this address would sign the visitor out. */
export function endsSession(url: string): boolean {
  const parsed = safeUrl(url);
  if (!parsed) return false;
  const address = `${parsed.pathname}${parsed.search}${parsed.hash}`;
  try {
    return ENDS_SESSION.test(decodeURIComponent(address));
  } catch {
    return ENDS_SESSION.test(address);
  }
}

/** Links a page itself calls "Sign out", whatever their address says. */
function signOutLinks(html: string, pageUrl: string): string[] {
  const found: string[] = [];
  for (const match of html.matchAll(/<a\b((?:"[^"]*"|'[^']*'|[^'">])*)>([\s\S]{0,600}?)<\/a>/gi)) {
    const attributes = match[1] ?? "";
    const words = (match[2] ?? "")
      .replace(/<[^>]*>/g, " ")
      .replace(/&eacute;/gi, "é")
      .replace(/&nbsp;|\s+/g, " ")
      .trim();
    const named = [words, attributeOf(attributes, "aria-label"), attributeOf(attributes, "title")];
    if (!named.some((name) => name && SIGN_OUT_LABEL.test(name.trim()))) continue;
    const href = attributeOf(attributes, "href");
    if (href && !href.startsWith("#") && URL.canParse(href, pageUrl)) {
      found.push(new URL(href, pageUrl).toString());
    }
  }
  return found;
}

/** Paths that change something: a crawler must never follow them. */
const NEVER_FOLLOW = [
  /\/delete\b/i,
  /\/remove\b/i,
  /\/unsubscribe\b/i,
  /\/cancel\b/i,
  /\?.*(?:delete|destroy)=/i,
];

export async function crawlSite(
  startUrl: string,
  options: CrawlOptions = {}
): Promise<CrawlResult> {
  const doFetch = options.fetchImpl ?? fetch;
  const startedAt = Date.now();
  // A safety ceiling, not a crawl strategy: 2,000 documents is far beyond any normal
  // marketing site, and a caller that wants fewer says so explicitly.
  const maxPages = options.maxPages ?? 2000;
  // Depth is not a budget: a site's navigation is not a tree, and a deep legal page is as
  // real as the home page. The page budget is the only bound, so a crawl reads every
  // reachable page it is allowed to read instead of stopping at an arbitrary hop count.
  const maxDepth = options.maxDepth ?? Number.POSITIVE_INFINITY;
  const concurrency = Math.max(1, Math.min(options.concurrency ?? 4, 10));
  const timeoutMs = options.timeoutMs ?? 12_000;
  const maxBytes = options.maxBytesPerPage ?? 1_500_000;
  const followHashRoutes = options.hashRoutes !== false;

  const start = new URL(startUrl);
  const guard = options.guard ?? (() => undefined);
  guard(start);
  const origin = start.origin;

  /** Addresses some page named "Sign out": refused on every page, icon or not. */
  const signOuts = new Set<string>();

  let requests = 0;
  const fetchPage = async (
    url: string,
    depth: number
  ): Promise<{ page: CrawlPage; response: Response }> => {
    const target = new URL(url);
    guard(target);
    const headers: Record<string, string> = {
      "user-agent": USER_AGENT,
      accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
      ...options.headers,
    };
    const cookie = options.cookieHeader?.(url) ?? null;
    if (cookie) headers.cookie = cookie;

    const began = Date.now();
    let response: Response;
    let currentUrl = url;
    let redirects = 0;
    try {
      // Follow same-origin redirects ourselves so an OAuth/SSO door can be recognised
      // before the crawler follows it onto Google or GitHub. `redirect: "follow"` hides
      // that boundary and turns a provider login screen into a fake page of this site.
      for (;;) {
        guard(new URL(currentUrl));
        requests += 1;
        response = await doFetch(currentUrl, {
          redirect: "manual",
          headers,
          signal: AbortSignal.timeout(timeoutMs),
        });
        const location = response.headers.get("location");
        if (response.status >= 300 && response.status < 400 && location) {
          const next = new URL(location, currentUrl);
          if (next.origin !== origin && !options.allowExternal) {
            return {
              page: {
                url,
                finalUrl: next.toString(),
                status: response.status,
                contentType: "",
                bytes: 0,
                durationMs: Date.now() - began,
                depth,
                html: "",
                headers: {},
                title: null,
                links: [],
                externalLinks: [],
                assets: [],
                error: null,
              },
              response,
            };
          }
          redirects += 1;
          if (redirects > 5) throw new Error("too many redirects");
          currentUrl = next.toString();
          continue;
        }
        break;
      }
    } catch (error) {
      return {
        page: {
          url,
          finalUrl: url,
          status: 0,
          contentType: "",
          bytes: 0,
          durationMs: Date.now() - began,
          depth,
          html: "",
          headers: {},
          title: null,
          links: [],
          externalLinks: [],
          assets: [],
          error: error instanceof Error ? error.message : "request failed",
        },
        // A Response cannot carry status 0; this placeholder is never read, but it must
        // still be a legal fetch Response or the whole crawl dies on a DNS error.
        response: new Response(null, { status: 502 }),
      };
    }

    const contentType = response.headers.get("content-type") ?? "";
    // A page can answer, then never finish. That is a fact about this page: half a document
    // is not measured, and the rest of the site is still read.
    let unfinished: string | null = null;
    const { text, bytes } = await readCapped(response, maxBytes).catch((error: unknown) => {
      unfinished = `the page never finished loading: ${error instanceof Error ? error.message : "connection lost"}`;
      return { text: "", bytes: 0 };
    });
    const isHtml = unfinished === null && /text\/html|application\/xhtml/i.test(contentType);
    const page: CrawlPage = {
      url,
      finalUrl: response.url || url,
      status: response.status,
      contentType,
      bytes,
      durationMs: Date.now() - began,
      depth,
      html: isHtml ? text : "",
      headers: responseHeaders(response.headers),
      title: isHtml ? readTitle(text) : null,
      links: [],
      externalLinks: [],
      assets: isHtml ? readAssets(text, response.url || url) : [],
      error: unfinished ?? (response.status >= 400 ? `HTTP ${response.status}` : null),
    };
    if (isHtml) {
      let documentHtml = text;
      // A route lives in the fragment: the server answers the same document for every
      // screen, so only a browser can show what `/profil` contains. Rendering is what
      // turns the fragment into a page the crawl can measure.
      const hashRoute = /^#!?\//.test(new URL(url).hash);
      // A single-page application serves the same shell for every route and keeps its
      // links in the JavaScript-rendered DOM. Without a browser the crawl sees no link
      // and stops at one page; with one, read the real document and follow its routes.
      const before = options.known?.get(normalizeUrl(url));
      const linksOf = (html: string) =>
        readLinks(html, response.url || url, origin, followHashRoutes).internal.join();
      if (before?.served && !hashRoute && linksOf(before.served.html) === linksOf(text)) {
        documentHtml = before.html;
        page.html = before.html;
        page.served = before.served;
      } else if (options.renderer && (hashRoute || isClientShell(text))) {
        try {
          const view = await options.renderer.render({
            url: response.url || url,
            headers,
            timeoutMs,
          });
          if (view && (hashRoute || view.html.length > text.length)) {
            documentHtml = view.html;
            page.served = { html: text, bytes };
            page.html = view.html;
            page.finalUrl = view.finalUrl;
            page.status = view.status;
            page.title = readTitle(view.html) ?? page.title;
            page.assets = readAssets(view.html, view.finalUrl);
            // `bytes` is what the page actually weighs to a visitor. Keeping the server
            // shell size reported "1 kB of HTML" for a 33 kB rendered dashboard, which is
            // a measurement of the wrong document.
            page.bytes = Buffer.byteLength(view.html, "utf8");
          }
        } catch {
          // A renderer failure keeps the server document; the crawl stays honest.
        }
      }
      const { internal, external } = readLinks(
        documentHtml,
        page.finalUrl,
        origin,
        followHashRoutes
      );
      for (const link of signOutLinks(documentHtml, page.finalUrl)) {
        signOuts.add(normalizeUrl(link));
      }
      page.links = internal;
      page.externalLinks = external;
    }
    return { page, response };
  };

  // ------------------------------------------------------------------ robots.txt
  let robots: CrawlResult["robots"] = null;
  const disallowed: string[] = [];
  let crawlDelayMs: number | null = null;
  if (options.respectRobots !== false) {
    try {
      requests += 1;
      const response = await doFetch(`${origin}/robots.txt`, {
        headers: { "user-agent": USER_AGENT },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (response.ok) {
        const text = await response.text();
        const parsed = parseRobots(text);
        disallowed.push(...parsed.disallow);
        crawlDelayMs = parsed.crawlDelayMs;
        robots = { found: true, disallowed: parsed.disallow, crawlDelayMs };
      } else {
        robots = { found: false, disallowed: [], crawlDelayMs: null };
      }
    } catch {
      robots = { found: false, disallowed: [], crawlDelayMs: null };
    }
  }

  // -------------------------------------------------------------------- sitemap
  let sitemap: CrawlResult["sitemap"] = null;
  const rawSeeds = new Set<string>([start.toString(), ...(options.seedUrls ?? [])]);
  try {
    requests += 1;
    const response = await doFetch(`${origin}/sitemap.xml`, {
      headers: { "user-agent": USER_AGENT },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (response.ok) {
      const text = await response.text();
      const urls = [...text.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)]
        .map((match) => match[1] ?? "")
        .filter((value) => {
          // A sitemap is user input: one broken <loc> must not abort the whole crawl.
          const parsed = safeUrl(value);
          return parsed !== null && (parsed.protocol === "https:" || parsed.protocol === "http:");
        });
      sitemap = { found: true, urls: urls.length };
      // A sitemap is input, not authority to widen the requested crawl boundary.
      for (const url of urls.slice(0, maxPages * 2)) rawSeeds.add(url);
    } else {
      sitemap = { found: false, urls: 0 };
    }
  } catch {
    sitemap = { found: false, urls: 0 };
  }

  // ---------------------------------------------------------------------- crawl
  const pages: CrawlPage[] = [];
  const skipped: { url: string; reason: string }[] = [];
  const seeds = new Set<string>();
  const prefix = options.pathPrefix;
  for (const seed of rawSeeds) {
    const parsed = safeUrl(seed);
    if (!parsed || (parsed.protocol !== "http:" && parsed.protocol !== "https:")) {
      skipped.push({ url: seed, reason: "unsupported or invalid URL" });
      continue;
    }
    if (parsed.origin !== origin && !options.allowExternal) {
      skipped.push({ url: seed, reason: "outside crawl origin" });
      continue;
    }
    if (
      prefix &&
      normalizePrefixPath(parsed.pathname) !== normalizePrefixPath(prefix) &&
      !normalizePrefixPath(parsed.pathname).startsWith(`${normalizePrefixPath(prefix)}/`)
    ) {
      skipped.push({ url: seed, reason: "outside path prefix" });
      continue;
    }
    seeds.add(parsed.toString());
  }
  const seen = new Set<string>();
  // `maxDepth` counts link hops from the start URL. Extra seeds (a sitemap, an explicit list)
  // are pages the site itself declared: they are read for measurement, but they do not
  // expand the frontier, or a sitemap of 200 URLs would turn into 200 crawls.
  const frontier: { url: string; depth: number }[] = [];
  for (const seed of seeds) {
    frontier.push({
      url: seed,
      // A sitemap seed is read but not followed; a signed-in landing page is the entry
      // point of the application and must expand, or the crawl stops at its front door.
      depth:
        options.expandSeeds || normalizeUrl(seed) === normalizeUrl(start.toString()) ? 0 : maxDepth,
    });
  }
  let truncatedBy: CrawlResult["truncatedBy"] = null;

  const allowedByRobots = (url: string): boolean => {
    if (options.respectRobots === false) return true;
    const parsed = safeUrl(url);
    if (!parsed) return false;
    const path = parsed.pathname;
    if (disallowed.includes("/")) return false;
    return !disallowed.some((rule) => rule.length > 0 && path.startsWith(rule));
  };

  /** Addresses that were or will be opened: what a live view can count without guessing. */
  const expected = new Set<string>();
  const refused = (url: string): boolean =>
    shouldSkip(url, options.exclude) || signOuts.has(normalizeUrl(url));
  const expect = (url: string): void => {
    if (allowedByRobots(url) && !refused(url)) expected.add(normalizeUrl(url));
  };
  for (const seed of seeds) expect(seed);
  const enqueue = (url: string, depth: number): void => {
    frontier.push({ url, depth });
    expect(url);
  };
  /** Queue the links of a page that was just read. */
  const follow = (page: CrawlPage): void => {
    if (page.error !== null) return;
    if (page.depth + 1 > maxDepth) {
      // Only call it a depth truncation when links were dropped for that reason.
      if (page.links.length > 0 && truncatedBy === null) truncatedBy = "depth";
      return;
    }
    for (const link of page.links) {
      if (seen.has(normalizeUrl(link))) continue;
      const path = safeUrl(link)?.pathname ?? "";
      if (
        prefix &&
        normalizePrefixPath(path) !== normalizePrefixPath(prefix) &&
        !normalizePrefixPath(path).startsWith(`${normalizePrefixPath(prefix)}/`)
      ) {
        skipped.push({ url: link, reason: "outside path prefix" });
        continue;
      }
      enqueue(link, page.depth + 1);
    }
    if (options.allowExternal) {
      for (const link of page.externalLinks) {
        if (seen.has(normalizeUrl(link))) continue;
        enqueue(link, page.depth + 1);
      }
    }
  };

  while (frontier.length > 0 && pages.length < maxPages) {
    const batch = frontier.splice(0, concurrency);
    const results = await Promise.all(
      batch.map(async (item) => {
        const key = normalizeUrl(item.url);
        if (seen.has(key)) return null;
        seen.add(key);
        if (!allowedByRobots(item.url)) {
          skipped.push({ url: item.url, reason: "disallowed by robots.txt" });
          return null;
        }
        if (refused(item.url)) {
          skipped.push({ url: item.url, reason: "excluded by pattern" });
          return null;
        }
        let fetched = await fetchPage(item.url, item.depth);
        if (options.again && (await options.again(fetched.page))) {
          fetched = await fetchPage(item.url, item.depth);
        }
        // An internal path that redirects to another origin (OAuth start, SSO portal,
        // external help centre) is a door, not a page of this site. Measuring the
        // provider's login screen as if it were the product would corrupt the report.
        const landed = safeUrl(fetched.page.finalUrl);
        if (!options.allowExternal && landed && landed.origin !== origin) {
          skipped.push({
            url: item.url,
            reason: `redirected outside the site to ${landed.origin}`,
          });
          expected.delete(key);
          return null;
        }
        return fetched.page;
      })
    );

    for (const page of results) {
      if (!page) continue;
      if (pages.length >= maxPages) {
        truncatedBy = truncatedBy ?? "pages";
        skipped.push({ url: page.url, reason: "page limit reached" });
        continue;
      }
      pages.push(page);
      follow(page);
      options.onPage?.(
        page,
        pages.length,
        Math.max(pages.length, Math.min(maxPages, expected.size))
      );
    }

    if (crawlDelayMs !== null && frontier.length > 0) {
      await delay(crawlDelayMs);
    }
  }

  // A frontier left over is the page limit, and it is the more useful reason to report:
  // it tells the caller to raise `maxPages`, not to widen the depth.
  if (frontier.length > 0) truncatedBy = "pages";

  return {
    startUrl: start.toString(),
    origin,
    pages,
    skipped,
    robots,
    sitemap,
    // "Truncated" is a budget verdict: a page cap or an explicit depth cap. Pages skipped
    // by robots, a path prefix or an exclusion are listed in `skipped`; they are decisions,
    // not a limit that a caller could raise.
    truncated: truncatedBy !== null,
    truncatedBy,
    durationMs: Date.now() - startedAt,
    requests,
  };
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, Math.min(ms, 10_000)));
}

/** Query order and fragments do not make a new page; trailing slashes usually do not either. */
export function normalizeUrl(raw: string): string {
  try {
    const url = new URL(raw);
    // A route fragment identifies a different screen; an ordinary anchor does not.
    if (!/^#!?\//.test(url.hash)) url.hash = "";
    url.searchParams.sort();
    const trailing = url.pathname.length > 1 && url.pathname.endsWith("/");
    const path = trailing ? url.pathname.slice(0, -1) : url.pathname;
    return `${url.origin}${path}${url.search}${url.hash}`;
  } catch {
    return raw;
  }
}

function shouldSkip(url: string, exclude: RegExp[] | undefined): boolean {
  const parsed = safeUrl(url);
  if (!parsed) return true;
  const extension = parsed.pathname.split(".").pop()?.toLowerCase() ?? "";
  if (SKIP_EXTENSIONS.has(extension)) return true;
  if (endsSession(url)) return true;
  if (NEVER_FOLLOW.some((pattern) => pattern.test(parsed.pathname + parsed.search))) return true;
  return (exclude ?? []).some((pattern) => pattern.test(url));
}

function normalizePrefixPath(path: string): string {
  const normalized = path.startsWith("/") ? path : `/${path}`;
  return normalized.length > 1 ? normalized.replace(/\/+$/, "") : normalized;
}

function safeUrl(value: string): URL | null {
  try {
    return new URL(value);
  } catch {
    return null;
  }
}

/** Extracts links, splitting same-origin from external, and resolving relative URLs. */
export function readLinks(
  html: string,
  pageUrl: string,
  origin: string,
  hashRoutes = true
): { internal: string[]; external: string[] } {
  const internal = new Set<string>();
  const external = new Set<string>();
  // Same-origin frames are part of the site: a shell that embeds its real navigation in
  // an <iframe> hides every route from an anchor-only crawl. A frame document is read as
  // a page of its own, with its own anchors and assets.
  for (const match of html.matchAll(/<(a|iframe|frame)\b((?:"[^"]*"|'[^']*'|[^'">])*)>/gi)) {
    const tag = (match[1] ?? "a").toLowerCase();
    const href = attributeOf(match[2] ?? "", tag === "a" ? "href" : "src");
    if (!href) continue;
    const trimmed = href.trim();
    if (trimmed.length === 0 || /^(?:mailto|tel|javascript|data|sms|whatsapp):/i.test(trimmed)) {
      continue;
    }
    // `#section` points inside the current document; `#/messages` is a screen of a
    // hash-routed application, and the only way to read it is to navigate there.
    if (trimmed.startsWith("#")) {
      if (!hashRoutes || !/^#!?\//.test(trimmed)) continue;
      const resolved = safeUrl(new URL(trimmed, pageUrl).toString());
      if (resolved && resolved.origin === origin) internal.add(resolved.toString());
      continue;
    }
    const resolved = URL.canParse(trimmed, pageUrl) ? new URL(trimmed, pageUrl) : null;
    if (!resolved) continue;
    if (resolved.protocol !== "http:" && resolved.protocol !== "https:") continue;
    const target = `${resolved.origin}${resolved.pathname}${resolved.search}${resolved.hash}`;
    if (resolved.origin === origin) internal.add(target);
    else external.add(target);
  }
  return { internal: [...internal], external: [...external] };
}

function readAssets(
  html: string,
  pageUrl: string
): { kind: "script" | "style" | "image" | "font"; url: string }[] {
  const assets: { kind: "script" | "style" | "image" | "font"; url: string }[] = [];
  const push = (kind: "script" | "style" | "image" | "font", raw: string | null) => {
    if (!raw) return;
    const trimmed = raw.trim();
    if (trimmed.length === 0 || trimmed.startsWith("data:")) return;
    try {
      assets.push({ kind, url: new URL(trimmed, pageUrl).toString() });
    } catch {
      // A malformed URL is a finding elsewhere, not a crash here.
    }
  };
  for (const match of html.matchAll(/<script\b((?:"[^"]*"|'[^']*'|[^'">])*)>/gi))
    push("script", attributeOf(match[1] ?? "", "src"));
  for (const match of html.matchAll(/<link\b((?:"[^"]*"|'[^']*'|[^'">])*)>/gi)) {
    const attrs = match[1] ?? "";
    const rel = (attributeOf(attrs, "rel") ?? "").toLowerCase();
    if (rel.includes("stylesheet")) push("style", attributeOf(attrs, "href"));
    if (rel.includes("preload") && /font/i.test(attributeOf(attrs, "as") ?? "")) {
      push("font", attributeOf(attrs, "href"));
    }
  }
  for (const match of html.matchAll(/<img\b((?:"[^"]*"|'[^']*'|[^'">])*)>/gi)) {
    const attrs = match[1] ?? "";
    push("image", attributeOf(attrs, "src") ?? attributeOf(attrs, "data-src"));
  }
  const unique = new Map(assets.map((asset) => [`${asset.kind}:${asset.url}`, asset]));
  return [...unique.values()];
}

export function readTitle(html: string): string | null {
  return readHtmlTitle(html);
}

function attributeOf(html: string, name: string): string | null {
  const pattern = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i");
  const match = pattern.exec(html);
  if (!match) return null;
  return match[1] ?? match[2] ?? match[3] ?? null;
}

/**
 * Copies the response headers a measurement needs, without the secret in `set-cookie`.
 *
 * The cookie checks only read the flags (Secure, HttpOnly, SameSite), so the attributes are
 * kept and the value — a live session for a signed-in crawl — never leaves the fetch.
 */
function responseHeaders(headers: Headers): Record<string, string> {
  const kept: Record<string, string> = {};
  headers.forEach((value, key) => {
    if (key.toLowerCase() !== "set-cookie") kept[key] = value;
  });
  const cookies = headers.getSetCookie();
  if (cookies.length > 0) {
    // One line stands for all of them, so it carries a flag only when every cookie that needs
    // it has it: one hardened cookie must not hide a bare one.
    const secrets = cookies.filter((cookie) => !READABLE_COOKIE.test(cookie.split("=")[0] ?? ""));
    const flags = [
      ...(secrets.every((cookie) => /;\s*httponly/i.test(cookie)) ? ["httponly"] : []),
      ...(cookies.every((cookie) => /;\s*secure/i.test(cookie)) ? ["secure"] : []),
    ];
    const sameSite = cookies.map(
      (cookie) => /;\s*(samesite=[^;,\s]+)/i.exec(cookie)?.[1]?.toLowerCase() ?? null
    );
    if (sameSite[0] && !sameSite.includes(null)) flags.push(sameSite[0]);
    kept["set-cookie"] = `cookie issued${flags.map((flag) => `; ${flag}`).join("")}`;
  }
  return kept;
}

async function readCapped(
  response: Response,
  maxBytes: number
): Promise<{ text: string; bytes: number }> {
  const reader = response.body?.getReader();
  if (!reader) {
    const text = await response.text();
    return { text, bytes: text.length };
  }
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  while (bytes < maxBytes) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    bytes += value.byteLength;
    chunks.push(value);
  }
  const merged = new Uint8Array(bytes);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  if (bytes >= maxBytes) await reader.cancel().catch(() => undefined);
  return { text: new TextDecoder().decode(merged), bytes };
}

/**
 * Reads the subset of `robots.txt` that matters here: what we may not fetch, and how fast.
 *
 * Groups are matched on our user agent (with the `*` group as the fallback), which is what
 * the protocol says; a naive implementation that appends every `Disallow` would crawl
 * nothing on sites that disallow paths for other bots.
 */
export function parseRobots(text: string): { disallow: string[]; crawlDelayMs: number | null } {
  const disallow: string[] = [];
  let crawlDelayMs: number | null = null;
  let appliesToUs = false;
  let inAgentBlock = false;

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, "").trim();
    if (line.length === 0) continue;
    const [rawKey, ...rest] = line.split(":");
    const key = rawKey?.trim().toLowerCase() ?? "";
    const value = rest.join(":").trim();
    if (key === "user-agent") {
      const agent = value.toLowerCase();
      inAgentBlock = agent === "*" || agent.includes("proofcore");
      if (inAgentBlock) appliesToUs = true;
      continue;
    }
    if (!appliesToUs || !inAgentBlock) continue;
    if (key === "disallow" && value.length > 0) disallow.push(value);
    if (key === "crawl-delay") {
      const seconds = Number(value);
      if (Number.isFinite(seconds) && seconds > 0) crawlDelayMs = Math.round(seconds * 1000);
    }
  }
  return { disallow: [...new Set(disallow)], crawlDelayMs };
}
