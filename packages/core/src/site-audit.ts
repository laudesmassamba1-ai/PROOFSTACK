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
import { crawlSite, normalizeUrl } from "./crawl.js";
import {
  assertScannableUrl,
  detectLoginWall,
  isClientShell,
  type LoginWall,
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
/** A site that closes the session more often than this does not want to be read. */
const MAX_RENEWALS = 3;
/** Wrong passwords a person may correct during one scan. */
const MAX_ATTEMPTS = 3;

/** What the person is asked once the public pages are read. */
export interface LoginQuestion extends LoginWall {
  /** True when the previous answer was refused by the site. */
  refused: boolean;
  publicPages: number;
}

export interface SiteAuditOptions {
  url: string;
  /** Present only when the product is behind a login. */
  login?: Omit<SignInOptions, "fetchImpl" | "timeoutMs">;
  /**
   * Read every public page as a visitor first, then sign in and read what the account opens.
   * Off, a given login is used from the first page on.
   */
  publicFirst?: boolean;
  /**
   * Called after the public pages when the site has a sign-in: answers with an account, or
   * `null` to stop at the public pages. Implies `publicFirst`.
   */
  askLogin?: (question: LoginQuestion) => Promise<NonNullable<SiteAuditOptions["login"]> | null>;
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
  stage?: "open" | "fill" | "submit" | "landed" | "again";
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
  /** Who can read it: any visitor, or only the account the scan signed in with. */
  access?: "public" | "member";
  /** False when the page was crawled but not measured with the control set. */
  measured: boolean;
  error: string | null;
}

export interface SiteAuditResult {
  scan: ScanResult;
  login: SignInReport | null;
  /** How the session held: `lost` means member pages may be missing. */
  session?: { renewed: number; lost: boolean };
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
  /** The account in use, kept in memory for this scan so a closed session can be reopened. */
  let account: NonNullable<SiteAuditOptions["login"]> | null = null;
  let cookieHeader: ((url: string) => string | null) | undefined;
  let authorization: string | null = null;
  /** Where the sign-in actually landed: a private home the public page cannot link to. */
  let signedInLanding: string | null = null;
  const suppliedHeaders = options.headers ?? {};
  const suppliedCookie = Object.entries(suppliedHeaders).find(
    ([name]) => name.toLowerCase() === "cookie"
  )?.[1];
  /** The cookies of the open session follow what the site answers, over HTTP and in the browser. */
  let keepCookies: ((response: Response, url: string) => Promise<void>) | null = null;
  let replaceCookies: ((cookie: string) => void) | null = null;
  let inBrowser = false;
  /** Set once the site renews a cookie mid-scan: requests then go one at a time. */
  let rotates = false;
  let userAgent: string | null = null;
  let loginPageUrl: string | null = null;

  const openSession = async (login: NonNullable<SiteAuditOptions["login"]>): Promise<void> => {
    options.onProgress?.({ step: "login", message: "signing in" });
    const loginPage =
      login.loginPageUrl ?? login.loginUrl ?? (login as { url?: string }).url ?? start.toString();
    loginPageUrl = loginPage;
    // An address typed by a person reaches our network like any other: same rule.
    for (const address of [loginPage, login.loginUrl, login.verifyUrl]) {
      if (address) guard(new URL(address));
    }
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
            login.loginPageUrl ??
            login.loginUrl ??
            (login as { url?: string }).url ??
            start.toString(),
          email: login.email,
          password: login.password,
          ...(login.emailField === undefined ? {} : { emailField: login.emailField }),
          ...(login.passwordField === undefined ? {} : { passwordField: login.passwordField }),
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
          emailField: login.emailField ?? null,
          passwordField: login.passwordField ?? null,
          csrf: false,
          cookies: browserAttempt.cookie
            ? browserAttempt.cookie.split(";").map((c) => c.split("=")[0] ?? "")
            : [],
          reason: browserAttempt.reason,
          mfaRequired: false,
          requests: 0,
        };
        if (browserAttempt.ok) userAgent = browserAttempt.userAgent ?? null;
        if (browserAttempt.ok && browserAttempt.cookie) {
          const jar = cookiePairs(browserAttempt.cookie);
          inBrowser = true;
          replaceCookies = (cookie) => {
            jar.clear();
            for (const [name, value] of cookiePairs(cookie)) jar.set(name, value);
          };
          keepCookies = async (response, url) => {
            const renewed: { name: string; value: string }[] = [];
            for (const line of response.headers.getSetCookie()) {
              const [[name, value] = ["", ""]] = cookiePairs(line.split(";")[0] ?? "");
              if (!name || jar.get(name) === value) continue;
              if (/;\s*max-age=(?:0|-)/i.test(line) || value === "") jar.delete(name);
              else {
                if (jar.has(name)) rotates = true;
                jar.set(name, value);
                renewed.push({ name, value });
              }
            }
            if (renewed.length > 0) {
              await options.renderer?.renewCookies?.({ url, cookies: renewed });
            }
          };
          cookieHeader = (url: string) => {
            const target = new URL(url);
            // A browser-storage session cannot be replayed as an HTTP cookie. Never send
            // a Firebase token to a different host; only the same-origin cookie is safe.
            return target.origin === start.origin && jar.size > 0
              ? [...jar].map(([name, value]) => `${name}=${value}`).join("; ")
              : null;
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
      const callerStep = login.onStep;
      let submitted = false;
      const attempt = await signIn({
        ...login,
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
        const landing = attempt.report.landedOn ?? login.verifyUrl ?? null;
        if (landing !== null && new URL(landing).origin === start.origin) {
          signedInLanding = landing;
        }
        cookieHeader = (url: string) => attempt.jar.header(new URL(url));
        keepCookies = async (response, url) => {
          const before = attempt.jar.header(new URL(url));
          attempt.jar.ingest(response, new URL(url));
          if (before !== null && attempt.jar.header(new URL(url)) !== before) rotates = true;
        };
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
  };

  /** Headers for a request to `url`: the session cookie and the bearer token, when present. */
  const headersFor = (url: string): Record<string, string> => {
    const headers: Record<string, string> = { ...suppliedHeaders };
    if (authorization !== null) headers.authorization = authorization;
    // A fresh session from a successful form login wins over a stale pasted cookie.
    const cookie = cookieHeader?.(url) ?? suppliedCookie ?? null;
    if (cookie !== null && cookie.length > 0) headers.cookie = cookie;
    return headers;
  };

  // ------------------------------------------------------------- the open session
  /**
   * Requests made in the session: the current cookie, never the one of the first minute. A
   * request without credentials stays without them: some controls ask as a stranger.
   */
  let oneByOne: Promise<unknown> = Promise.resolve();
  const sessionFetch: typeof fetch = async (input, init) => {
    const url =
      typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    const headers = new Headers(init?.headers);
    const signed =
      keepCookies !== null &&
      new URL(url).origin === start.origin &&
      (headers.has("cookie") || headers.has("authorization"));
    if (!signed) return doFetch(input, init);
    const send = async (): Promise<Response> => {
      const current = new Headers(init?.headers);
      const cookie = cookieHeader?.(url) ?? null;
      if (cookie !== null) current.set("cookie", cookie);
      if (authorization !== null) current.set("authorization", authorization);
      if (userAgent !== null) current.set("user-agent", userAgent);
      const response = await doFetch(input, { ...init, headers: Object.fromEntries(current) });
      await keepCookies?.(response, url);
      return response;
    };
    if (!rotates) return send();
    const turn = oneByOne.then(send, send);
    oneByOne = turn.catch(() => undefined);
    return turn;
  };
  const renderer: PageRenderer | undefined = options.renderer && {
    ...options.renderer,
    render: async (input) => {
      const view = await (options.renderer as PageRenderer).render(input);
      if (view?.cookie && inBrowser) replaceCookies?.(view.cookie);
      return view;
    },
  };

  const readInSession = async (url: string) => {
    const response = await sessionFetch(url, {
      redirect: "manual",
      headers: headersFor(url),
      signal: AbortSignal.timeout(options.timeoutMs ?? 12_000),
    });
    const location = response.headers.get("location");
    let html = await response.text();
    let finalUrl = location ? new URL(location, url).toString() : url;
    if (renderer && !location && isClientShell(html)) {
      const view = await renderer.render({ url, timeoutMs: options.timeoutMs }).catch(() => null);
      if (view) ({ html, finalUrl } = view);
    }
    return { url, finalUrl, status: response.status, html };
  };
  const asksToSignIn = (page: { url: string; finalUrl: string; status: number; html: string }) => {
    if (page.status === 401) return true;
    const moved = normalizeUrl(page.url) !== normalizeUrl(page.finalUrl);
    if (moved && loginPageUrl !== null && sameDocument(page.finalUrl, loginPageUrl)) return true;
    const form = PASSWORD_INPUT.test(page.html);
    // The same address can show the form in place. A page with a way out is signed in.
    return form && (moved || !SIGN_OUT_WORDS.test(page.html));
  };

  // ----------------------------------------------------------------- pictures
  // A picture costs a page load: enough of them to recognise the site, not an album. They
  // are taken in crawl order, as each page is read, so the person sees the site being
  // walked instead of an album delivered at the end.
  const look = options.renderer?.look;
  const onView = options.visit?.onView;
  const lookBudget = Math.min(MAX_LOOKS, options.maxMeasuredPages ?? MAX_LOOKS);
  // A session opened over HTTP lives in a cookie jar, not in the browser: its pictures
  // would show the sign-in page under the name of a member page.
  const canLook = (): boolean => !(loginReport?.ok && options.renderer?.signIn === undefined);
  /** The named page has its own pictures, from the visit. */
  const namedPages = new Set([normalize(start.toString())]);
  let lookLimit = lookBudget;
  const lookedAt = new Set<string>();
  let looksQueued = 0;
  /** Pictures taken at once: a few tabs, so a large site is shown while it is being read. */
  const LOOK_LANES = 3;
  const lanes: Promise<void>[] = Array.from({ length: LOOK_LANES }, () => Promise.resolve());
  let lookQueue: Promise<unknown> = Promise.resolve();
  const queueLook = (page: CrawlPage): void => {
    if (!look || !onView || !canLook() || looksQueued >= lookLimit) return;
    if (page.status === 0 || page.status >= 400) return;
    if (!/html/i.test(page.contentType ?? "html")) return;
    if (namedPages.has(normalize(page.finalUrl)) || namedPages.has(normalize(page.url))) return;
    if (lookedAt.has(normalize(page.finalUrl))) return;
    lookedAt.add(normalize(page.finalUrl));
    looksQueued += 1;
    const index = looksQueued;
    const lane = index % LOOK_LANES;
    const taken = (lanes[lane] as Promise<void>).then(async () => {
      options.onProgress?.({
        step: "look",
        message: `looking at ${new URL(page.finalUrl).pathname}`,
        page: page.finalUrl,
        done: index,
        key: pageKey(page.url),
        title: page.title,
      });
      // The picture illustrates the measurement; losing one never costs the page.
      return look({
        url: page.finalUrl,
        timeoutMs: 12_000,
        ...(options.allowPrivate === undefined ? {} : { allowPrivate: options.allowPrivate }),
      }).catch(() => null);
    });
    lanes[lane] = taken.then(
      () => undefined,
      () => undefined
    );
    // Taken together, shown one after the other: the site is walked in its own order.
    lookQueue = lookQueue
      .then(() => taken)
      .then((view) => {
        // A redirect elsewhere (to the sign-in page, typically) is not a picture of this page.
        if (view && sameDocument(view.url, page.finalUrl)) {
          onView({ ...view, device: "desktop", key: pageKey(page.url) });
        }
      })
      .catch(() => undefined);
  };

  // --------------------------------------------------------------------- crawl
  let told = 0;
  const toldPages = new Set<string>();
  const crawlOptions = (): CrawlOptions => ({
    guard,
    timeoutMs: options.timeoutMs ?? 12_000,
    ...(options.crawl?.maxPages === undefined ? {} : { maxPages: options.crawl.maxPages }),
    ...(options.crawl?.maxDepth === undefined ? {} : { maxDepth: options.crawl.maxDepth }),
    ...(options.crawl?.pathPrefix === undefined ? {} : { pathPrefix: options.crawl.pathPrefix }),
    ...(options.crawl?.allowExternal === undefined
      ? {}
      : { allowExternal: options.crawl.allowExternal }),
    ...(options.crawl?.exclude === undefined ? {} : { exclude: options.crawl.exclude }),
    onPage: (page, _discovered, known) => {
      // A public page read again for its member links was already told.
      if (toldPages.has(normalizeUrl(page.url))) return;
      toldPages.add(normalizeUrl(page.url));
      told += 1;
      options.onProgress?.({
        step: "crawl",
        message: `read ${new URL(page.url).pathname} (${page.status})`,
        page: page.url,
        done: told,
        status: page.status,
        key: pageKey(page.url),
        title: page.title,
        known: Math.max(told, known),
      });
      queueLook(page);
    },
  });

  // ------------------------------------------------- 1. what any visitor can read
  const twoPasses =
    (options.publicFirst === true || options.askLogin !== undefined) &&
    suppliedCookie === undefined &&
    options.crawl?.maxPages !== 1;
  let publicCrawl: CrawlResult | null = null;
  /** Addresses a visitor is sent away from: the first ones to read once signed in. */
  let closed: CrawlPage[] = [];
  if (twoPasses) {
    if (options.login !== undefined || options.askLogin !== undefined) {
      lookLimit = Math.ceil(lookBudget / 2);
    }
    loginPageUrl = options.login?.loginPageUrl ?? options.login?.loginUrl ?? null;
    options.onProgress?.({ step: "crawl", message: "reading the public pages" });
    publicCrawl = await crawlSite(start.toString(), {
      ...crawlOptions(),
      fetchImpl: doFetch,
      headers: suppliedHeaders,
      ...(options.renderer === undefined ? {} : { renderer: options.renderer }),
    });
    // Pictures of public pages are taken before the session opens, not after.
    await lookQueue;
    closed = publicCrawl.pages.filter(
      (page) =>
        page.status === 401 ||
        (normalizeUrl(page.url) !== normalizeUrl(page.finalUrl) && PASSWORD_INPUT.test(page.html))
    );
    let credentials = options.login ?? null;
    let wall: LoginWall | null = null;
    const publicPages = publicCrawl.pages.length - closed.length;
    const ask = async (refused: boolean) => {
      if (!options.askLogin) return null;
      wall ??= await findSignIn(start.toString(), publicCrawl?.pages ?? [], options);
      if (!wall.detected) return null;
      // Nobody else waits for a browser while this person types.
      await options.renderer?.pause?.();
      const answer = await options.askLogin({ ...wall, refused, publicPages });
      await options.renderer?.resume?.();
      return answer;
    };
    credentials ??= await ask(false);
    for (let attempt = 1; credentials !== null; attempt += 1) {
      account = credentials;
      await openSession(credentials);
      if ((loginReport as SignInReport | null)?.ok || attempt >= MAX_ATTEMPTS) break;
      credentials = await ask(true);
    }
    lookLimit = lookBudget;
  } else if (options.login) {
    account = options.login;
    await openSession(options.login);
  }
  const signedIn = (loginReport as SignInReport | null)?.ok === true;

  // ------------------------------------------------- measure the named page first
  options.onProgress?.({
    step: "scan",
    message: "measuring the page",
    page: start.toString(),
    key: pageKey(start.toString()),
  });
  const scanOptions: ScanOptions = {
    fetchImpl: sessionFetch,
    allowPrivate: options.allowPrivate,
    // A local target is the caller's machine; a remote one is proven by its token.
    ownershipHint: options.allowPrivate ? "local" : "remote",
    ...(options.ownershipToken === undefined ? {} : { ownershipToken: options.ownershipToken }),
    headers: headersFor(start.toString()),
    ...(options.modules === undefined ? {} : { modules: options.modules }),
    ...(renderer === undefined ? {} : { renderer }),
    ...(options.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs }),
    ...(options.visit === undefined ? {} : { visit: options.visit }),
  };
  const scope = scanScope(options.modules);
  // The crawl has just read this page: one slow answer now is not a reason to lose it all.
  const scan = await scanPage(start.toString(), scanOptions).catch((error: unknown) => {
    if (publicCrawl === null) throw error;
    return scanPage(start.toString(), scanOptions);
  });
  namedPages.add(normalize(scan.finalUrl));

  // ---------------------------------------------- 2. what the account opens
  /** Where a live session is recognised; `null` when this site gives no way to tell. */
  const home = signedIn ? (signedInLanding ?? start.toString()) : null;
  let renewed = 0;
  let lost = false;
  const recognisable = home !== null && !(await readInSession(home).then(asksToSignIn, () => true));
  let renewal: Promise<unknown> = Promise.resolve();
  const again = (page: CrawlPage): Promise<boolean> => {
    if (!recognisable || home === null || lost || !asksToSignIn(page))
      return Promise.resolve(false);
    const check = async (): Promise<boolean> => {
      // The session is alive: this page refuses this account, unless another page has just
      // had the session reopened while this one was being read.
      if (!(await readInSession(home).then(asksToSignIn, () => false))) return renewed > 0;
      if (account === null || renewed >= MAX_RENEWALS) {
        lost = true;
        return false;
      }
      renewed += 1;
      options.onProgress?.({
        step: "login",
        stage: "again",
        key: "login:again",
        message: "the site closed the session: signing in again",
      });
      const first = loginReport;
      await openSession(account);
      if (loginReport?.ok) return true;
      // The first sign-in worked: the report says so, and says the session was lost.
      loginReport = first;
      lost = true;
      return false;
    };
    const turn = renewal.then(check, check);
    renewal = turn.catch(() => undefined);
    return turn.catch(() => false);
  };

  let crawl: CrawlResult;
  const memberPages = new Set<string>();
  if (publicCrawl !== null && !signedIn) {
    crawl = withoutClosed(publicCrawl, closed);
  } else {
    const known = publicCrawl?.pages ?? [];
    const entries = [start.toString(), ...(signedInLanding === null ? [] : [signedInLanding])].map(
      normalizeUrl
    );
    // The sign-in and sign-up pages were read as a visitor. Opened in the session, some of
    // them end it.
    const forms = known.filter(
      (page) =>
        PASSWORD_INPUT.test(page.html) &&
        !closed.includes(page) &&
        !entries.includes(normalizeUrl(page.url))
    );
    const base = crawlOptions();
    const seeds = [
      ...(signedInLanding === null ? [] : [signedInLanding]),
      ...closed.map((page) => page.url),
    ];
    for (const page of closed) toldPages.delete(normalizeUrl(page.url));
    told -= closed.length;
    options.onProgress?.({ step: "crawl", message: "reading the site" });
    const read = await crawlSite(start.toString(), {
      ...base,
      fetchImpl: sessionFetch,
      headers: headersFor(start.toString()),
      ...(renderer === undefined ? {} : { renderer }),
      // Public pages are read again for the links only a member sees, outside the budget.
      ...(base.maxPages === undefined ? {} : { maxPages: base.maxPages + known.length }),
      known: new Map(known.map((page) => [normalizeUrl(page.url), page])),
      exclude: [...(base.exclude ?? []), ...forms.map((page) => exactly(page.url))],
      // A signed-in landing page is a seed, not a link from the public home: without it a
      // private application is invisible to the crawl even though the session is valid.
      ...(seeds.length === 0 ? {} : { seedUrls: seeds, expandSeeds: true }),
      ...(cookieHeader === undefined && suppliedCookie === undefined
        ? {}
        : { cookieHeader: (url: string) => cookieHeader?.(url) ?? suppliedCookie ?? null }),
      ...(recognisable ? { again } : {}),
    });
    if (publicCrawl === null) crawl = read;
    else {
      const open = withoutClosed(publicCrawl, closed);
      const already = new Set(open.pages.map((page) => normalizeUrl(page.url)));
      const opened: CrawlPage[] = [];
      const refused: CrawlResult["skipped"] = [];
      for (const page of read.pages) {
        if (already.has(normalizeUrl(page.url))) continue;
        // Its document is the sign-in page: measuring it under this name would be false.
        if (recognisable && asksToSignIn(page)) {
          refused.push({ url: page.url, reason: "still asks to sign in" });
          continue;
        }
        opened.push(page);
        memberPages.add(normalizeUrl(page.url));
      }
      const listed = new Set([...already, ...memberPages]);
      const skipped = new Map(
        [...publicCrawl.skipped, ...read.skipped, ...refused]
          .filter((entry) => !listed.has(normalizeUrl(entry.url)))
          .map((entry) => [normalizeUrl(entry.url), entry])
      );
      crawl = {
        ...read,
        pages: [...open.pages, ...opened],
        skipped: [...skipped.values()],
        truncated: publicCrawl.truncated || read.truncated,
        truncatedBy: publicCrawl.truncatedBy ?? read.truncatedBy,
        durationMs: publicCrawl.durationMs + read.durationMs,
        requests: publicCrawl.requests + read.requests,
      };
    }
  }
  /** Said only when both sides were read: one pass cannot tell who a page is open to. */
  const accessOf = (url: string): { access?: "public" | "member" } =>
    publicCrawl === null
      ? {}
      : { access: memberPages.has(normalizeUrl(url)) ? "member" : "public" };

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
      ...(signedIn && closed.some((page) => sameDocument(page.url, start.toString()))
        ? { access: "member" as const }
        : accessOf(start.toString())),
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
            ...(page.served === undefined ? {} : { served: page.served }),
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
          ...accessOf(page.url),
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
          ...accessOf(page.url),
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
  if (options.renderer?.explore && loginReport !== null) {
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
        ...(publicCrawl !== null && signedIn ? { access: "member" as const } : {}),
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
      ...accessOf(page.url),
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
    ...(recognisable ? { session: { renewed, lost } } : {}),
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

const PASSWORD_INPUT = /<input\b[^>]*\btype\s*=\s*["']?password/i;
const SIGN_OUT_WORDS =
  /log ?out|sign ?out|d(?:é|&eacute;|e)connexion|se d(?:é|&eacute;|e)connecter|abmelden|cerrar sesi/i;

function cookiePairs(header: string): Map<string, string> {
  const pairs = new Map<string, string>();
  for (const part of header.split(";")) {
    const at = part.indexOf("=");
    if (at > 0) pairs.set(part.slice(0, at).trim(), part.slice(at + 1).trim());
  }
  return pairs;
}

/** This page and no other, whatever its query. */
function exactly(url: string): RegExp {
  const { origin, pathname } = new URL(url);
  return new RegExp(
    `^${`${origin}${pathname}`.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:[?#].*)?$`
  );
}

/** A page that sent the visitor to a sign-in form is not a public page. */
function withoutClosed(crawl: CrawlResult, closed: CrawlPage[]): CrawlResult {
  if (closed.length === 0) return crawl;
  return {
    ...crawl,
    pages: crawl.pages.filter((page) => !closed.includes(page)),
    skipped: [
      ...crawl.skipped,
      ...closed.map((page) => ({ url: page.url, reason: "needs an account" })),
    ],
  };
}

/** The site's sign-in page: the one the home leads to, or the first form the crawl met. */
async function findSignIn(
  home: string,
  pages: CrawlPage[],
  options: SiteAuditOptions
): Promise<LoginWall> {
  const probe = (url: string) =>
    detectLoginWall(url, {
      timeoutMs: 10_000,
      allowPrivate: options.allowPrivate,
      ...(options.fetchImpl === undefined ? {} : { fetchImpl: options.fetchImpl }),
      ...(options.renderer === undefined ? {} : { renderer: options.renderer }),
    }).catch(() => null);
  const met = pages.find((page) => PASSWORD_INPUT.test(page.html));
  for (const url of [home, ...(met ? [met.finalUrl] : [])]) {
    const wall = await probe(url);
    if (wall?.detected) return wall;
  }
  return { detected: false, loginUrl: null, emailField: null, passwordField: null, reason: null };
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
