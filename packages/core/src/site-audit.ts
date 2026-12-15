/**
 * Auditing a site, not a URL.
 *
 * This is the engine the CLI, the API and the assistant all call. It does four things in
 * order, and each one is allowed to say "no further":
 *
 *   1. **Sign in**, if credentials were given. A refused login is reported, and the audit
 *      then covers the public surface with the login failure stated in the report — never a
 *      public scan labelled "signed in".
 *   2. **Measure the named page**, in full: every control, every probe. This is the page the
 *      user asked about, so it gets the deepest reading.
 *   3. **Crawl** from it, and measure the other pages with the same control set in light mode
 *      (one request each), so the site-level facts are computed on real pages.
 *   4. **Score**. Severity-weighted, Wilson-bounded, coverage-weighted — the maths lives in
 *      `site-scan.ts` and can be recomputed by hand.
 *
 * The result says what it read, what it could not read, and why. Nothing is filled in.
 */

import { controlFor } from "./controls.js";
import type { CrawlOptions, CrawlPage, CrawlResult } from "./crawl.js";
import { crawlSite } from "./crawl.js";
import {
  assertScannableUrl,
  type PageRenderer,
  type ScanFinding,
  type ScanOptions,
  type ScanResult,
  scanPage,
  scanScope,
} from "./page-scan.js";
import { type SignInOptions, type SignInReport, signIn } from "./session.js";
import {
  buildSiteFindings,
  type ModuleScore,
  type SiteFinding,
  scoreFindings,
  siteScore,
} from "./site-scan.js";

function sameDocument(a: string, b: string): boolean {
  try {
    const left = new URL(a);
    const right = new URL(b);
    return left.origin === right.origin && left.pathname === right.pathname;
  } catch {
    return false;
  }
}

/** Crawled pages shown while the site is examined. Every page is measured all the same. */
const MAX_LOOKS = 12;

export interface SiteAuditOptions {
  url: string;
  /** Present only when the product is behind a login. */
  login?: Omit<SignInOptions, "fetchImpl" | "timeoutMs">;
  /**
   * Headers supplied by the caller, typically a session cookie copied from a browser.
   * They are sent to the named page and to every crawled page, so a caller that cannot
   * submit a login form can still audit the whole authenticated surface. Never stored.
   */
  headers?: Record<string, string>;
  /** Use the named page like a person, once, before the crawl. See `ScanOptions.visit`. */
  visit?: ScanOptions["visit"];
  crawl?: {
    maxPages?: number;
    maxDepth?: number;
    pathPrefix?: string;
    allowExternal?: boolean;
    exclude?: RegExp[];
  };
  /** How many crawled pages get the control set beyond the named one. */
  maxMeasuredPages?: number;
  fetchImpl?: typeof fetch;
  /** Browser renderer for JavaScript-rendered sites, forwarded to the scan and the crawl. */
  renderer?: PageRenderer;
  allowPrivate?: boolean;
  timeoutMs?: number;
  /**
   * The token the site owner published. Forwarded to the page scans so a verified owner
   * gets the exact observations, not the redacted shapes.
   */
  ownershipToken?: string;
  /** Run only these modules, on every page. Absent means all of them. */
  modules?: ScanOptions["modules"];
  /**
   * Progress, in order, for a streamed UI. Never contains a secret.
   *
   * `step` and the counts are the contract; `message` is an English fallback for library
   * callers. A surface that shows progress to people writes its own sentence from the
   * structured fields, which is why the French app never prints these English strings.
   */
  onProgress?: (event: SiteProgressEvent) => void;
}

/**
 * One progress event of a site audit.
 *
 * The fields after `ok` were added for the live trail: they only describe what the engine
 * did (a sign-in step reached, a page read, a picture taken) and never carry a credential.
 */
export interface SiteProgressEvent {
  step: "login" | "scan" | "crawl" | "look" | "measure" | "score";
  message: string;
  page?: string;
  done?: number;
  total?: number;
  status?: number;
  ok?: boolean;
  /** A sign-in step, in the order a person would see it. Absent on the final login event. */
  stage?: "open" | "fill" | "submit" | "landed";
  /**
   * The trail entry this event belongs to: `login:<stage>` for a sign-in step,
   * `page:<address>` for a page. A picture taken for that entry carries the same key.
   */
  key?: string;
  /** The page's own title, as read by the crawl. */
  title?: string | null;
  /** Pages read plus addresses queued, at the time of a crawl event. */
  known?: number;
}

/** The key that ties a page's trail entry to its picture. */
export function pageKey(url: string): string {
  return `page:${normalize(url)}`;
}

export interface SiteAsset {
  kind: "script" | "style" | "image" | "font";
  url: string;
}

export interface MeasuredPage {
  url: string;
  finalUrl: string;
  status: number;
  title: string | null;
  bytes: number;
  durationMs: number;
  depth: number;
  findings: ScanFinding[];
  /** Files the page actually links to: scripts, styles, images, fonts. */
  assets: SiteAsset[];
  /** False when the page was crawled but not measured with the control set. */
  measured: boolean;
  error: string | null;
}

export interface SiteAuditResult {
  scan: ScanResult;
  login: SignInReport | null;
  site: {
    pages: MeasuredPage[];
    skipped: { url: string; reason: string }[];
    robots: CrawlResult["robots"];
    sitemap: CrawlResult["sitemap"];
    truncated: boolean;
    truncatedBy: CrawlResult["truncatedBy"];
    requests: number;
    durationMs: number;
    /** Site-level findings, the ones a single page cannot produce. */
    findings: SiteFinding[];
  };
  scores: ModuleScore[];
  score: { score: number; coverage: number; provisional: boolean };
  /** Controls that got a verdict, site-wide. */
  measuredControls: number;
}

/** A control's risk, taken from the registry so the score and the text cannot disagree. */
function riskOf(module: string, id: string): "low" | "medium" | "high" | undefined {
  return controlFor(module as never, id)?.risk;
}

export async function auditSite(options: SiteAuditOptions): Promise<SiteAuditResult> {
  const startedAt = Date.now();
  const doFetch = options.fetchImpl ?? fetch;
  const guard = (url: URL): void => {
    assertScannableUrl(url.toString(), { allowPrivate: options.allowPrivate });
  };
  const start = new URL(options.url);
  guard(start);

  // --------------------------------------------------------------------- login
  let loginReport: SignInReport | null = null;
  let cookieHeader: ((url: string) => string | null) | undefined;
  let authorization: string | null = null;
  /** Where the sign-in actually landed: a private home the public page cannot link to. */
  let signedInLanding: string | null = null;
  const suppliedHeaders = options.headers ?? {};
  const suppliedCookie = Object.entries(suppliedHeaders).find(
    ([name]) => name.toLowerCase() === "cookie"
  )?.[1];
  if (options.login) {
    options.onProgress?.({ step: "login", message: "signing in" });
    const loginPage =
      options.login.loginPageUrl ??
      options.login.loginUrl ??
      (options.login as { url?: string }).url ??
      start.toString();
    /** Only the target's own pages are named or shown: a provider elsewhere is not. */
    const own = (url: string | null | undefined): string | undefined => {
      if (!url) return undefined;
      try {
        return new URL(url).origin === start.origin ? url : undefined;
      } catch {
        return undefined;
      }
    };
    const stage = (name: NonNullable<SiteProgressEvent["stage"]>, page?: string) => {
      const named = own(page);
      options.onProgress?.({
        step: "login",
        stage: name,
        key: `login:${name}`,
        message:
          name === "open"
            ? "opening the sign-in page"
            : name === "fill"
              ? "filling in the form"
              : name === "submit"
                ? "submitting the form"
                : "landed after signing in",
        ...(named === undefined ? {} : { page: named }),
      });
    };
    stage("open", loginPage);
    // A JavaScript form (Firebase, Supabase, a custom fetch) has no HTTP action. When the
    // renderer can drive a browser, let it sign in and carry its session into the crawl;
    // otherwise the HTTP ladder reports exactly why it could not establish a session.
    if (options.renderer?.signIn) {
      /** The picture of the landing, held until the engine knows the session is real. */
      let landedPicture: { picture: string; url: string } | null = null;
      try {
        const browserAttempt = await options.renderer.signIn({
          // `url` is the field every caller already fills (the API maps `login.url` to it);
          // `loginPageUrl`/`loginUrl` are the finer-grained overrides.
          url:
            options.login.loginPageUrl ??
            options.login.loginUrl ??
            (options.login as { url?: string }).url ??
            start.toString(),
          email: options.login.email,
          password: options.login.password,
          ...(options.login.emailField === undefined
            ? {}
            : { emailField: options.login.emailField }),
          ...(options.login.passwordField === undefined
            ? {}
            : { passwordField: options.login.passwordField }),
          timeoutMs: options.timeoutMs ?? 15_000,
          ...(options.allowPrivate === undefined ? {} : { allowPrivate: options.allowPrivate }),
          onStage: (reached) => {
            // "open" was said before the browser started; "landed" waits for the verdict.
            if (reached.stage === "fill" || reached.stage === "submit") {
              stage(reached.stage, reached.url);
            }
            if (reached.picture === undefined || own(reached.url) === undefined) return;
            if (reached.stage === "landed") {
              landedPicture = { picture: reached.picture, url: reached.url };
              return;
            }
            options.visit?.onView?.({
              picture: reached.picture,
              url: reached.url,
              device: "desktop",
              key: `login:${reached.stage}`,
            });
          },
        });
        // A single sign-on can land on the identity provider: that is not this site.
        if (
          browserAttempt.ok &&
          browserAttempt.landedOn &&
          new URL(browserAttempt.landedOn).origin === start.origin
        ) {
          signedInLanding = browserAttempt.landedOn;
        }
        loginReport = {
          ok: browserAttempt.ok,
          landedOn: browserAttempt.landedOn,
          status: null,
          method: "form",
          emailField: options.login.emailField ?? null,
          passwordField: options.login.passwordField ?? null,
          csrf: false,
          cookies: browserAttempt.cookie
            ? browserAttempt.cookie.split(";").map((c) => c.split("=")[0] ?? "")
            : [],
          reason: browserAttempt.reason,
          mfaRequired: false,
          requests: 0,
        };
        if (browserAttempt.ok && browserAttempt.cookie) {
          const pasted = browserAttempt.cookie;
          cookieHeader = (url: string) => {
            const target = new URL(url);
            // A browser-storage session cannot be replayed as an HTTP cookie. Never send
            // a Firebase token to a different host; only the same-origin cookie is safe.
            return target.origin === start.origin ? pasted : null;
          };
        }
        if (browserAttempt.ok) {
          stage("landed", browserAttempt.landedOn ?? undefined);
          const shown = landedPicture as { picture: string; url: string } | null;
          if (shown !== null) {
            options.visit?.onView?.({ ...shown, device: "desktop", key: "login:landed" });
          }
        }
        options.onProgress?.({
          step: "login",
          message: browserAttempt.ok
            ? "signed in with the browser-rendered form"
            : `login refused: ${browserAttempt.reason ?? "unknown reason"}`,
          ok: browserAttempt.ok,
        });
      } catch (error) {
        loginReport = {
          ok: false,
          landedOn: null,
          status: null,
          method: "none",
          emailField: null,
          passwordField: null,
          csrf: false,
          cookies: [],
          reason: `browser sign-in failed: ${error instanceof Error ? error.message : String(error)}`,
          mfaRequired: false,
          requests: 0,
        };
        // Without this the live view would close a sign-in that crashed as if it had worked.
        options.onProgress?.({
          step: "login",
          message: "login refused: browser sign-in failed",
          ok: false,
        });
      }
    } else {
      const callerStep = options.login.onStep;
      let submitted = false;
      const attempt = await signIn({
        ...options.login,
        fetchImpl: doFetch,
        timeoutMs: options.timeoutMs ?? 15_000,
        onStep: (request) => {
          callerStep?.(request);
          // Over HTTP the form is read, filled and posted in one go: both steps are said
          // once the post has been answered, never before.
          if (!submitted && request.step.startsWith("submit-login")) {
            submitted = true;
            stage("fill", loginPage);
            stage("submit", request.url);
          }
        },
      });
      loginReport = attempt.report;
      if (attempt.report.ok) {
        // Same rule as the browser sign-in: the page the session landed on is where the
        // member pages are linked from, not the public home.
        const landing = attempt.report.landedOn ?? options.login.verifyUrl ?? null;
        if (landing !== null && new URL(landing).origin === start.origin) {
          signedInLanding = landing;
        }
        cookieHeader = (url: string) => attempt.jar.header(new URL(url));
        authorization = attempt.authorization;
        stage("landed", signedInLanding ?? attempt.report.landedOn ?? undefined);
        options.onProgress?.({
          step: "login",
          message: `signed in with the ${attempt.report.method} flow`,
          ok: true,
          ...(attempt.report.status === null ? {} : { status: attempt.report.status }),
        });
      } else {
        // The crawl still runs, on the public surface, and the report carries the reason. A
        // caller that needs a session must check `login.ok`; the engine never pretends.
        options.onProgress?.({
          step: "login",
          message: `login refused: ${attempt.report.reason ?? "unknown reason"}`,
          ok: false,
          ...(attempt.report.status === null ? {} : { status: attempt.report.status }),
        });
      }
    }
  }

  /** Headers for a request to `url`: the session cookie and the bearer token, when present. */
  const headersFor = (url: string): Record<string, string> => {
    const headers: Record<string, string> = { ...suppliedHeaders };
    if (authorization !== null) headers.authorization = authorization;
    // A fresh session from a successful form login wins over a stale pasted cookie.
    const cookie = cookieHeader?.(url) ?? suppliedCookie ?? null;
    if (cookie !== null && cookie.length > 0) headers.cookie = cookie;
    return headers;
  };

  // ------------------------------------------------- measure the named page first
  options.onProgress?.({
    step: "scan",
    message: "measuring the page",
    page: start.toString(),
    key: pageKey(start.toString()),
  });
  const scanOptions: ScanOptions = {
    fetchImpl: doFetch,
    allowPrivate: options.allowPrivate,
    // A local target is the caller's machine; a remote one is proven by its token.
    ownershipHint: options.allowPrivate ? "local" : "remote",
    ...(options.ownershipToken === undefined ? {} : { ownershipToken: options.ownershipToken }),
    headers: headersFor(start.toString()),
    ...(options.modules === undefined ? {} : { modules: options.modules }),
    ...(options.renderer === undefined ? {} : { renderer: options.renderer }),
    ...(options.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs }),
    ...(options.visit === undefined ? {} : { visit: options.visit }),
  };
  const scope = scanScope(options.modules);
  const scan = await scanPage(start.toString(), scanOptions);

  // ----------------------------------------------------------------- pictures
  // A picture costs a page load: enough of them to recognise the site, not an album. They
  // are taken in crawl order, as each page is read, so the person sees the site being
  // walked instead of an album delivered at the end.
  const look = options.renderer?.look;
  const onView = options.visit?.onView;
  const lookBudget = Math.min(MAX_LOOKS, options.maxMeasuredPages ?? MAX_LOOKS);
  // A session opened over HTTP lives in a cookie jar, not in the browser: its pictures
  // would show the sign-in page under the name of a member page.
  const canLook =
    look !== undefined &&
    onView !== undefined &&
    !(loginReport?.ok && options.renderer?.signIn === undefined);
  const lookedAt = new Set<string>();
  let looksQueued = 0;
  let lookQueue: Promise<void> = Promise.resolve();
  const queueLook = (page: CrawlPage): void => {
    if (!canLook || looksQueued >= lookBudget) return;
    if (page.status === 0 || page.status >= 400) return;
    if (!/html/i.test(page.contentType ?? "html")) return;
    // The named page has its own pictures, from the visit.
    if (
      normalize(page.finalUrl) === normalize(scan.finalUrl) ||
      normalize(page.url) === normalize(start.toString())
    ) {
      return;
    }
    if (lookedAt.has(normalize(page.finalUrl))) return;
    lookedAt.add(normalize(page.finalUrl));
    looksQueued += 1;
    const index = looksQueued;
    lookQueue = lookQueue
      .then(async () => {
        options.onProgress?.({
          step: "look",
          message: `looking at ${new URL(page.finalUrl).pathname}`,
          page: page.finalUrl,
          done: index,
          key: pageKey(page.url),
          title: page.title,
        });
        // The picture illustrates the measurement; losing one never costs the page.
        const view = await look({
          url: page.finalUrl,
          timeoutMs: 12_000,
          ...(options.allowPrivate === undefined ? {} : { allowPrivate: options.allowPrivate }),
        }).catch(() => null);
        // A redirect elsewhere (to the sign-in page, typically) is not a picture of this page.
        if (view && sameDocument(view.url, page.finalUrl)) {
          onView({ ...view, device: "desktop", key: pageKey(page.url) });
        }
      })
      .catch(() => undefined);
  };

  // --------------------------------------------------------------------- crawl
  const crawlOptions: CrawlOptions = {
    fetchImpl: doFetch,
    guard,
    timeoutMs: options.timeoutMs ?? 12_000,
    headers: headersFor(start.toString()),
    ...(options.renderer === undefined ? {} : { renderer: options.renderer }),
    // A signed-in landing page is a seed, not a link from the public home: without it a
    // private application is invisible to the crawl even though the session is valid.
    ...(signedInLanding === null ? {} : { seedUrls: [signedInLanding], expandSeeds: true }),
    ...(cookieHeader === undefined && suppliedCookie === undefined
      ? {}
      : { cookieHeader: (url: string) => cookieHeader?.(url) ?? suppliedCookie ?? null }),
    ...(options.crawl?.maxPages === undefined ? {} : { maxPages: options.crawl.maxPages }),
    ...(options.crawl?.maxDepth === undefined ? {} : { maxDepth: options.crawl.maxDepth }),
    ...(options.crawl?.pathPrefix === undefined ? {} : { pathPrefix: options.crawl.pathPrefix }),
    ...(options.crawl?.allowExternal === undefined
      ? {}
      : { allowExternal: options.crawl.allowExternal }),
    ...(options.crawl?.exclude === undefined ? {} : { exclude: options.crawl.exclude }),
    onPage: (page, discovered, known) => {
      options.onProgress?.({
        step: "crawl",
        message: `read ${new URL(page.url).pathname} (${page.status})`,
        page: page.url,
        done: discovered,
        status: page.status,
        key: pageKey(page.url),
        title: page.title,
        known,
      });
      queueLook(page);
    },
  };
  options.onProgress?.({ step: "crawl", message: "reading the site" });
  const crawl = await crawlSite(start.toString(), crawlOptions);

  // ------------------------------------------------------- measure the rest
  const others: CrawlPage[] = crawl.pages.filter(
    (page) =>
      // A page that never answered has no document to measure; it stays in the report as
      // an error with the network reason. Every page that did answer is measured — a 404
      // is still a response, with headers and a body, and it is part of the surface.
      page.status !== 0 &&
      normalize(page.finalUrl) !== normalize(scan.finalUrl) &&
      normalize(page.url) !== normalize(start.toString())
  );
  // Measure every crawled page by default. The crawl already paid for the document, so a
  // measurement is analysis, not another request; leaving half the site unmeasured would
  // make the structure report describe a site nobody scanned. The caller may still cap it.
  const budget =
    options.maxMeasuredPages === undefined
      ? others.length
      : Math.max(0, Math.min(options.maxMeasuredPages, others.length));
  const toMeasure = others.slice(0, budget);

  options.onProgress?.({
    step: "measure",
    message: `measuring ${toMeasure.length} more page(s)`,
    done: 0,
    total: toMeasure.length,
  });

  const rootCrawl = crawl.pages.find(
    (page) =>
      normalize(page.url) === normalize(start.toString()) ||
      normalize(page.finalUrl) === normalize(scan.finalUrl)
  );
  const measured: MeasuredPage[] = [
    {
      url: start.toString(),
      finalUrl: scan.finalUrl,
      status: scan.status,
      title: readTitleOf(scan),
      bytes: scan.bytes,
      durationMs: scan.durationMs,
      depth: 0,
      findings: scan.findings,
      assets: rootCrawl?.assets ?? [],
      measured: true,
      error: null,
    },
  ];

  // Bounded parallelism: five light measurements at a time — a crawl of twenty
  // pages finishes in about the duration of four, not twenty. Results land in
  // crawl order regardless of completion order.
  const CONCURRENCY = 5;
  const results: MeasuredPage[] = new Array(toMeasure.length);
  let cursor = 0;
  let completed = 0;
  const worker = async (): Promise<void> => {
    while (cursor < toMeasure.length) {
      const index = cursor;
      cursor += 1;
      const page = toMeasure[index];
      if (!page) break;
      try {
        const pageScan = await scanPage(page.finalUrl, {
          fetchImpl: doFetch,
          allowPrivate: options.allowPrivate,
          ownershipHint: options.allowPrivate ? "local" : "remote",
          ...(options.renderer === undefined ? {} : { renderer: options.renderer }),
          // One request per page: the crawl already read this document and its headers.
          light: true,
          ...(options.modules === undefined ? {} : { modules: options.modules }),
          document: {
            html: page.html,
            headers: new Headers(page.headers ?? {}),
            url: page.finalUrl,
            status: page.status,
            bytes: page.bytes,
            durationMs: page.durationMs,
            contentType: page.contentType,
          },
        });
        results[index] = {
          url: page.url,
          finalUrl: page.finalUrl,
          status: page.status,
          title: page.title,
          bytes: page.bytes,
          durationMs: page.durationMs,
          depth: page.depth,
          findings: pageScan.findings,
          assets: page.assets,
          measured: true,
          error: null,
        };
      } catch (error) {
        results[index] = {
          url: page.url,
          finalUrl: page.finalUrl,
          status: page.status,
          title: page.title,
          bytes: page.bytes,
          durationMs: page.durationMs,
          depth: page.depth,
          findings: [],
          assets: page.assets,
          measured: false,
          error: error instanceof Error ? error.message : "could not be measured",
        };
      }
      completed += 1;
      options.onProgress?.({
        step: "measure",
        message: `measured ${new URL(page.url).pathname}`,
        page: page.url,
        done: completed,
        total: toMeasure.length,
        status: page.status,
      });
    }
  };
  await Promise.all([
    lookQueue,
    ...Array.from({ length: Math.min(CONCURRENCY, toMeasure.length) }, worker),
  ]);
  measured.push(...results.filter((entry): entry is MeasuredPage => entry !== undefined));

  // ------------------------------------------- member screens behind a control
  // A signed-in application can hide its pages behind buttons instead of URLs: clicking
  // "Messages" swaps the panel without navigating, so no link ever points there. When the
  // renderer can click, each control is opened and its document measured, with the control
  // name as the evidence — never as a page the crawl claimed to have read.
  if (options.renderer?.explore && options.login !== undefined) {
    // Every screen is a view of the same HTTP response, not a new response. Reusing the
    // root headers keeps per-response checks (HSTS, CSP, COOP) about the response that
    // actually exists; an empty header set would report the same document as eight
    // unprotected pages.
    const screenHeaders = new Headers(rootCrawl?.headers ?? {});
    const screens = await options.renderer
      .explore({
        url: start.toString(),
        headers: headersFor(start.toString()),
        timeoutMs: options.timeoutMs,
      })
      .catch(() => []);
    for (const screen of screens) {
      if (measured.some((entry) => normalize(entry.url) === normalize(screen.url))) continue;
      const bytes = Buffer.byteLength(screen.html, "utf8");
      let findings: ScanFinding[] = [];
      try {
        const pageScan = await scanPage(screen.url, {
          fetchImpl: doFetch,
          allowPrivate: options.allowPrivate,
          ownershipHint: options.allowPrivate ? "local" : "remote",
          light: true,
          ...(options.modules === undefined ? {} : { modules: options.modules }),
          document: {
            html: screen.html,
            headers: screenHeaders,
            url: screen.url,
            status: screen.status,
            bytes,
            durationMs: 0,
            contentType: "text/html",
          },
        });
        findings = pageScan.findings;
      } catch {
        // A screen that cannot be measured stays in the report as unmeasured.
      }
      measured.push({
        url: screen.url,
        finalUrl: screen.url,
        status: screen.status,
        title: null,
        bytes,
        durationMs: 0,
        depth: 1,
        findings,
        assets: [],
        measured: findings.length > 0,
        error:
          findings.length > 0
            ? null
            : `not measured: the "${screen.name}" screen returned no document`,
      });
    }
  }

  // Pages that were crawled but not measured stay in the report, marked as such.
  for (const page of crawl.pages) {
    if (measured.some((entry) => normalize(entry.url) === normalize(page.url))) continue;
    if (normalize(page.url) === normalize(start.toString())) continue;
    // Two URLs can be the same document (a root that redirects to /login, an alias).
    // The document was already measured under the first URL: report the alias as
    // measured with the same evidence instead of a "skipped" line that suggests a
    // control was ignored when it was actually run.
    const sameDocument = measured.find(
      (entry) => entry.measured && normalize(entry.finalUrl) === normalize(page.finalUrl)
    );
    measured.push({
      url: page.url,
      finalUrl: page.finalUrl,
      status: page.status,
      title: page.title,
      bytes: page.bytes,
      durationMs: page.durationMs,
      depth: page.depth,
      findings: sameDocument?.findings ?? [],
      assets: page.assets,
      measured: sameDocument !== undefined,
      error:
        sameDocument !== undefined
          ? null
          : page.status === 0
            ? (page.error ?? "unreachable")
            : `not measured: the measurement budget covered ${budget} of ${others.length} pages`,
    });
  }

  // --------------------------------------------------------- site-level checks
  const siteFindings = buildSiteFindings({
    crawl,
    // One document, one vote: aliases and redirects that land on the same final URL
    // must not inflate "N pages" site findings or duplicate a title comparison.
    pages: [
      ...new Map(
        measured
          .filter((entry) => entry.measured)
          .map((entry) => [normalize(entry.finalUrl), { url: entry.url, findings: entry.findings }])
      ).values(),
    ],
  }).filter((finding) => scope.has(finding.module));

  // -------------------------------------------------------------------- score
  options.onProgress?.({ step: "score", message: "scoring" });
  const weighted = [
    ...scan.findings.map((finding) => ({
      module: finding.module,
      status: finding.status,
      risk: riskOf(finding.module, finding.id),
    })),
    ...siteFindings.map((finding) => ({
      module: finding.module,
      status: finding.status,
      risk: riskOf(finding.module, finding.id),
    })),
  ];
  const scores = scoreFindings(weighted).filter((score) => scope.has(score.module));

  // One truth for the score: the module cards in the UI read `scan.modules`, so they are
  // rebuilt from the site-aware scores instead of the page-only summary, which would show
  // a different number for the same module.
  const moduleSummaries = scores.map((score) => ({
    module: score.module,
    passed: score.passed,
    warnings: score.warnings,
    failed: score.failed,
    skipped: score.unmeasured,
    score: score.score,
    verdict: score.verdict,
  }));

  // The scan's own findings become the report's findings, with the site-level ones appended:
  // the payload carries evidence, and every entry names the number it is about.
  const mergedFindings: ScanFinding[] = [
    ...scan.findings,
    ...siteFindings.map((finding) => ({
      module: finding.module,
      id: finding.id,
      status: finding.status,
      observed: finding.observed,
      why: finding.why,
    })),
  ];

  return {
    scan: {
      ...scan,
      totalDurationMs: Date.now() - startedAt,
      findings: mergedFindings,
      modules: moduleSummaries,
    },
    login: loginReport,
    site: {
      pages: measured,
      skipped: crawl.skipped,
      robots: crawl.robots,
      sitemap: crawl.sitemap,
      truncated: crawl.truncated,
      truncatedBy: crawl.truncatedBy,
      requests: crawl.requests,
      durationMs: crawl.durationMs,
      findings: siteFindings,
    },
    scores,
    score: siteScore(scores),
    measuredControls: weighted.filter(
      (finding) =>
        finding.status === "PASS" || finding.status === "WARN" || finding.status === "FAIL"
    ).length,
  };
}

function normalize(url: string): string {
  try {
    const parsed = new URL(url);
    // An in-app screen keeps its fragment: `#screen=messages` and the landing page are
    // two different documents, and folding them together would hide a real measurement.
    if (!/^#!?\//.test(parsed.hash) && !/^#screen=/.test(parsed.hash)) parsed.hash = "";
    return `${parsed.origin}${parsed.pathname.replace(/\/+$/, "") || "/"}${parsed.hash}`;
  } catch {
    return url;
  }
}

function readTitleOf(scan: ScanResult): string | null {
  return scan.title ?? null;
}
