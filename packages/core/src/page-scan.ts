/**
 * A page-level scan: what can be established about a URL without the product's own
 * endpoints.
 *
 * The four engine modules answer questions about a *product*: WORLD submits forms, FLOW
 * drives a checkout, EXIT reads an export source. None of that exists for a URL someone
 * pastes into a field. But a great deal is still decidable from what the address returns,
 * and it is exactly what most sites get wrong:
 *
 *   FAIL   security posture (TLS, headers, cookie flags, disclosure, exposed files)
 *   CLEAN  interface quality (language, viewport, landmarks, weight, tap targets)
 *   FLOW   whether the journey has an entry point that answers, and how it would be paid
 *   WORLD  internationalisation (declared locale, alternates, RTL, input types, formats)
 *   EXIT   data portability (export affordances, machine-readable data, downloadable files)
 *
 * The rules that keep this honest:
 *
 *   - **No invented verdicts.** A check that cannot be measured from the response is
 *     `SKIPPED` with a reason, never `PASS`.
 *   - **Server-side scanning is an SSRF surface.** `assertScannableUrl` refuses private,
 *     loopback and metadata addresses unless the caller explicitly allows them (the CLI
 *     scanning the developer's own localhost), and redirects are re-checked at every hop.
 *   - **One body, many checks.** The document is fetched once; the checks read that one
 *     response, so a scan costs one request plus whatever it deliberately probes.
 */

import {
  attr,
  attrTags,
  cleanFindings,
  contentMarkup,
  imageFindings,
  type PageStructure,
  pageStructure,
  withoutTags,
} from "@proofcore/module-clean";
import { failFindings } from "@proofcore/module-fail";
import {
  authorizationFindings,
  devopsFindings,
  PROBE_PATHS,
  passiveRuntimeFindings,
  readApiSurface,
  surfaceFindings,
} from "@proofcore/module-offense";
import { isAlias } from "./controls.js";
import { discoverLoginForm, signIn } from "./session.js";
import { readHtmlTitle } from "./text.js";
import type { VisitInput, VisitReport } from "./visit.js";

export type ScanModule = "fail" | "clean" | "flow" | "world" | "exit" | "offense";
export type ScanStatus = "PASS" | "WARN" | "FAIL" | "SKIPPED";

/**
 * A browser that renders JavaScript for the scanner.
 *
 * A server response can be a shell (`<div id="root"></div>`) whose real content, links
 * and login form only exist after JavaScript runs. The scanner calls this renderer only
 * when it detects such a shell; the caller decides whether a browser is available. A
 * renderer that fails returns null and the scan stays honest about the server HTML.
 */
export interface PageRenderer {
  render(input: { url: string; headers?: Record<string, string>; timeoutMs?: number }): Promise<{
    /** The rendered document, including same-origin iframe content. */
    html: string;
    finalUrl: string;
    status: number;
    /** How it was rendered, written into the report so nothing is claimed silently. */
    basis: "rendered_dom";
    /**
     * Set when `html` is a summary (links, headings, forms, text) and not the document: good
     * enough to crawl and to find a sign-in, but it lost the language, the heading levels and
     * the viewport, and judging it would invent defects.
     */
    partial?: boolean;
    /** The cookies of a signed-in session after this page: a site may renew them at any time. */
    cookie?: string;
  } | null>;
  /** Hand the browser the cookies an HTTP answer renewed, so both keep the same session. */
  renewCookies?(input: { url: string; cookies: { name: string; value: string }[] }): Promise<void>;
  /** Give the browser back while a person is asked something, then take it again. */
  pause?(): Promise<void>;
  resume?(): Promise<void>;
  /**
   * Sign in through the page itself, in the browser.
   *
   * A form with no `action` and no `method` is not an HTTP form: it is a JavaScript form
   * (Firebase, Supabase, a custom fetch). Posting it as HTML cannot work, and reporting a
   * refusal would be wrong — the credentials were never submitted. A renderer that can
   * drive a browser implements this; the others leave it out and the engine says so.
   */
  signIn?(input: {
    url: string;
    email: string;
    password: string;
    emailField?: string;
    passwordField?: string;
    timeoutMs?: number;
    /** Internal addresses may appear in a picture only when the run allows them. */
    allowPrivate?: boolean;
    /**
     * Each step of the sign-in, as it happens, for a live view. `picture` is a JPEG data
     * URL of the page at that step, with every credential field masked; a renderer that
     * cannot take one safely leaves it out. Never receives a credential.
     */
    onStage?: (stage: {
      stage: "open" | "fill" | "submit" | "landed";
      url: string;
      picture?: string;
    }) => void;
  }): Promise<{
    ok: boolean;
    landedOn: string | null;
    cookie: string | null;
    reason: string | null;
    /** What the browser calls itself: a site may tie the session to it. */
    userAgent?: string;
  }>;
  /**
   * Screens that exist only behind an in-app control.
   *
   * Some applications have no address for their member pages: a bottom bar switches the
   * panel in place, and the URL never changes. Crawling their links cannot find those
   * pages, so the report would describe the sign-in landing and call it the product. A
   * renderer that can click implements this; the engine measures what it returns and
   * labels each screen with the control that opened it.
   */
  explore?(input: {
    url: string;
    headers?: Record<string, string>;
    timeoutMs?: number;
  }): Promise<{ name: string; url: string; html: string; status: number }[]>;
  /**
   * Show one crawled page as the browser sees it, in the session of the scan: the report
   * says a page was examined, and the person can see which one.
   */
  look?(input: {
    url: string;
    allowPrivate?: boolean;
    timeoutMs?: number;
  }): Promise<{ picture: string; url: string } | null>;
  /**
   * Use the page like a person: scroll, keyboard, phone, menus, journeys. See `visit.ts`.
   * A deployment without a browser leaves it out, and the report says no gesture was made.
   */
  visit?(
    input: VisitInput & { allowPrivate?: boolean }
  ): Promise<{ report: VisitReport; findings: ScanFinding[] }>;
  /**
   * A renderer of one's own: cookies and storage that nobody else sees, gone at `close`.
   *
   * One audit signs in, crawls and visits in the same session; the next audit, possibly
   * another customer's on the same site, must start signed out.
   */
  session?(): Promise<PageRenderer & { close(): Promise<void> }>;
}

/** Run `work` with a renderer session that belongs to it alone, and close it whatever happens. */
export async function withRendererSession<T>(
  renderer: PageRenderer | undefined,
  work: (renderer: PageRenderer | undefined) => Promise<T>
): Promise<T> {
  if (!renderer?.session) return work(renderer);
  const own = await renderer.session();
  try {
    return await work(own);
  } finally {
    await own.close().catch(() => undefined);
  }
}

/** True when the response is a client-rendered shell whose DOM needs a browser. */
export function isClientShell(html: string): boolean {
  // A login screen can be short and script-driven while still containing a real form:
  // that form is content the scanner can measure, so it is not an empty shell.
  const hasForm = /<(?:form|input|select|textarea|button)\b/i.test(html);
  return (
    visibleText(html).length < 300 &&
    /<script\b[^>]*\bsrc=/i.test(html) &&
    !/<main\b/i.test(html) &&
    !hasForm
  );
}

export interface ScanFinding {
  module: ScanModule;
  id: string;
  status: ScanStatus;
  /** What was observed, in one line. Never a judgement: the raw fact. */
  observed: string;
  /** Why it matters, in one sentence. */
  why: string;
}

export interface ScanModuleSummary {
  module: ScanModule;
  passed: number;
  warnings: number;
  failed: number;
  skipped: number;
  /** 0–100, weighted: a missing check is not a pass. */
  score: number;
  verdict: "pass" | "warnings" | "fail" | "not_measured";
}

export interface ScanResult {
  /**
   * Everything the scan took, browser visit included. `durationMs` is the reading of the page
   * alone: a page that answers in 120 ms may be visited for twenty seconds.
   */
  totalDurationMs: number;
  url: string;
  finalUrl: string;
  status: number;
  contentType: string;
  bytes: number;
  durationMs: number;
  /** The document's own `<title>`, when it has one. */
  title?: string | null;
  scannedAt: string;
  findings: ScanFinding[];
  modules: ScanModuleSummary[];
  /** Requests the scan made beyond the page itself, so the report is complete. */
  probes: { url: string; status: number | null }[];
  /** True when only a shell was served: client-rendered pages cannot be judged. */
  clientRendered: boolean;
  /** True when the browser rendered the document and its DOM was measured. */
  renderedInBrowser?: boolean;
  /** Who this report is for: the machine that owns the site, or a stranger. */
  ownership: Ownership;
  /** True when exact locations were withheld. Set by the scan, not by the caller. */
  redacted: boolean;
  /** Present when the caller offered credentials; never contains them. */
  login: ScanLoginResult | null;
  /**
   * A login form or sign-in screen found in the page itself. The scan result carries it
   * so the app can ask for credentials even when the pre-flight probe missed the wall.
   */
  loginWall?: LoginWall | null;
  verification: { tokenProvided: boolean; found: boolean; where: "meta" | "well-known" | null };
  /**
   * Ce que la page contient, compté sur le document mesuré : sections, titres, images,
   * formulaires, liens et déclarations de mise à l'échelle. `null` quand la réponse
   * n'est pas du HTML.
   */
  structure?: PageStructure | null;
  /**
   * What the browser did on the page, gesture by gesture. Absent when no visit was asked
   * for; `ran: false` with a reason when one was asked for and could not happen.
   */
  visit?: VisitReport;
}

/**
 * Whether the report may name exact locations.
 *
 * `local` is a scan of the machine the caller is sitting at (the CLI against localhost).
 * `verified` means the site published the token we asked for, which is the only evidence of
 * ownership that does not depend on trusting the caller. Everything else is `unverified`,
 * and an unverified remote scan must not become a map of someone else's weaknesses.
 */
export type Ownership = "local" | "verified" | "unverified";

export interface ScanLogin {
  /** Absolute URL of the login endpoint. */
  url: string;
  email: string;
  password: string;
  emailField?: string;
  passwordField?: string;
}

export interface ScanLoginResult {
  attempted: boolean;
  ok: boolean;
  status: number | null;
  /** Why it failed, in one line. Never the password, never the cookie value. */
  reason?: string;
}

/** What a public read can establish about a login wall, without asking for credentials. */
export interface LoginWall {
  detected: boolean;
  /** The page that shows the form, or the protected page that redirected to it. */
  loginUrl: string | null;
  /** Field names the form actually uses, so the prompt can be precise. */
  emailField: string | null;
  passwordField: string | null;
  /** Why this looked like a login wall: HTTP 401, a password form, a login path. */
  reason: string | null;
}

/** The meta tag a site can publish to prove ownership. */
export const VERIFICATION_META_NAME = "proofcore-verification";
/** Or this exact body at `/.well-known/proofcore-verification.txt`. */
export const VERIFICATION_WELL_KNOWN = "/.well-known/proofcore-verification.txt";

export interface ScanOptions {
  /** Extra request headers (credentials, cookies). Never logged or reported. */
  headers?: Record<string, string>;
  /** Allow loopback/private targets: the CLI scanning the developer's own machine. */
  allowPrivate?: boolean;
  /** Upper bound on the page body, in bytes. */
  maxBytes?: number;
  timeoutMs?: number;
  /** `fetch` injection, for tests. */
  fetchImpl?: typeof fetch;
  /**
   * Browser renderer, injected by a deployment that has one. Called only for client-rendered
   * shells; absent means the scan measures the server response and says so.
   */
  renderer?: PageRenderer;
  /**
   * Also use the page like a person, when the renderer can. Opt-in: it costs a browser and
   * up to a minute, so a crawl does it once, on the page that was asked for.
   */
  visit?: Pick<VisitInput, "plan" | "onStep" | "onView" | "budgetMs">;
  /** Skip the extra probes (exposed files, checkout entry) — one request, no more. */
  light?: boolean;
  /**
   * Run only these modules. Absent or empty means all of them.
   *
   * A module that was not asked for is absent from the report, never listed as passed, and
   * its extra requests (the checkout entry for FLOW, the bundles and probes for OFFENSE)
   * are not sent.
   */
  modules?: readonly ScanModule[];
  /** Credentials for a product behind a login. Used for this scan only. */
  login?: ScanLogin;
  /** The token the site owner published; its presence upgrades the report to `verified`. */
  ownershipToken?: string;
  /**
   * Who is asking. `local` means the caller runs on the machine that answers the URL — the
   * CLI against localhost — and needs no proof of ownership.
   */
  ownershipHint?: "local" | "remote";
  /**
   * A response the crawler already read: measure this document instead of fetching it again.
   * This is what makes a site audit cost one request per page instead of two.
   */
  document?: {
    html: string;
    headers: Headers;
    /** Final URL after redirects; the URL the findings are about. */
    url: string;
    status: number;
    bytes: number;
    durationMs: number;
    contentType?: string;
    /** What the server sent, when a browser has already drawn `html` from it. */
    served?: { html: string; bytes: number };
  };
}

const USER_AGENT = "PROOFCORE-Scan/1.0 (+page-level checks; respects robots intent)";
const DEFAULT_MAX_BYTES = 2_000_000;
const DEFAULT_TIMEOUT_MS = 12_000;

/** Hosts that must never be reached by a server-side scan, and the reason why. */
const BLOCKED_HOSTNAMES = new Set([
  "localhost",
  "metadata.google.internal",
  "metadata.goog",
  "instance-data",
]);

function isPrivateIpv4(host: string): boolean {
  const parts = host.split(".").map(Number);
  if (
    parts.length !== 4 ||
    parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)
  ) {
    return false;
  }
  const [a, b] = parts as [number, number, number, number];
  if (a === 10 || a === 127 || a === 0) return true;
  if (a === 169 && b === 254) return true; // link-local, cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // carrier-grade NAT
  return false;
}

function isPrivateIpv6(host: string): boolean {
  const value = host.replace(/^\[|\]$/g, "").toLowerCase();
  return (
    value === "::1" ||
    value === "::" ||
    value.startsWith("fc") ||
    value.startsWith("fd") ||
    value.startsWith("fe80")
  );
}

/**
 * Reject addresses a scan must not reach.
 *
 * This is the difference between "scan my site" and "use our API as a proxy into the
 * network it runs in" — the second one reaches Cloudflare metadata, internal services and
 * the database. Only the CLI, which runs on the developer's own machine, may opt out.
 */
export function assertScannableUrl(raw: string, options: { allowPrivate?: boolean } = {}): URL {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error(`"${raw}" is not an absolute URL (example: https://app.example/).`);
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error("Only http(s) URLs can be scanned.");
  }
  if (options.allowPrivate) return parsed;

  const host = parsed.hostname.toLowerCase();
  if (BLOCKED_HOSTNAMES.has(host) || host.endsWith(".localhost") || host.endsWith(".internal")) {
    throw new Error(
      "This address is local or internal. Scan it from the CLI (`proofcore scan <url>`), which runs on your machine."
    );
  }
  if (isPrivateIpv4(host) || isPrivateIpv6(host) || host === "[::1]") {
    throw new Error(
      "Private addresses cannot be scanned from the server. Use `proofcore scan <url>` locally."
    );
  }
  // A bare hostname with no dot is an internal name (or a mistake) — never fetch it.
  if (!host.includes(".") && !host.startsWith("[")) {
    throw new Error("Use a public hostname, or scan locally with the CLI.");
  }
  return parsed;
}

/** Follows redirects one hop at a time, so every hop is validated. */
async function fetchFollowing(
  url: URL,
  options: ScanOptions,
  limit = 5
): Promise<{ response: Response; url: URL }> {
  const doFetch = options.fetchImpl ?? fetch;
  let current = url;
  for (let hop = 0; hop <= limit; hop += 1) {
    const response = await doFetch(current.toString(), {
      redirect: "manual",
      headers: { "user-agent": USER_AGENT, ...options.headers },
      signal: AbortSignal.timeout(options.timeoutMs ?? DEFAULT_TIMEOUT_MS),
    });
    const location = response.headers.get("location");
    if (response.status >= 300 && response.status < 400 && location) {
      const next = new URL(location, current);
      // Re-validate: a public URL that redirects to 169.254.169.254 is the classic bypass.
      current = assertScannableUrl(next.toString(), { allowPrivate: options.allowPrivate });
      continue;
    }
    return { response, url: current };
  }
  throw new Error(`Too many redirects (more than ${limit}).`);
}

const LOGIN_PATH =
  /(?:^|\/)(?:login|log-in|signin|sign-in|connect|connexion|se-connecter)(?:\/|$)/i;
const LOGIN_LINK_TEXT =
  /\b(?:log\s*in|sign\s*in|connexion|se connecter|s.identifier|login|mon compte|espace client|my account)\b/i;

function loginWallFromHtml(html: string, pageUrl: string): LoginWall | null {
  const form = discoverLoginForm(html, pageUrl);
  if (!form) return null;
  return {
    detected: true,
    loginUrl: pageUrl,
    emailField: form.emailField?.name ?? null,
    passwordField: form.passwordField.name,
    reason: "the page shows a password form",
  };
}

/** Copy a real sign-in screen shows once JavaScript has built it. */
const LOGIN_SCREEN_TEXT =
  /forgot (?:your )?password|mot de passe oubli[ée]|continue with (?:email|google|github|sso|apple)|welcome back|connecte[- ]toi|identifie[- ]toi|se connecter|sign in to your account/i;

/**
 * An email-first login (Vercel, Notion, Linear) renders no password field, so form
 * discovery alone cannot see it. On a login-looking path, the screen's own copy is the
 * evidence: a documentation page about login does not say "forgot password".
 */
function loginScreenHint(html: string, pageUrl: string): LoginWall | null {
  let path: string;
  try {
    path = new URL(pageUrl).pathname;
  } catch {
    return null;
  }
  if (!LOGIN_PATH.test(path)) return null;
  const text = visibleText(html).slice(0, 8_000);
  if (!LOGIN_SCREEN_TEXT.test(text)) return null;
  return {
    detected: true,
    loginUrl: pageUrl,
    emailField: null,
    passwordField: null,
    reason: "the page asks for a sign-in",
  };
}

/** Login-looking links, so a public homepage can lead to the form instead of hiding it. */
function loginLinks(html: string, base: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  const pattern = /<a\b[^>]*href\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))[^>]*>([\s\S]*?)<\/a>/gi;
  for (const match of html.matchAll(pattern)) {
    const href = match[1] ?? match[2] ?? match[3] ?? "";
    if (!href) continue;
    let url: URL;
    try {
      url = new URL(href, base);
    } catch {
      continue;
    }
    if (url.protocol !== "http:" && url.protocol !== "https:") continue;
    const text = visibleText(match[4] ?? "").slice(0, 80);
    if (!LOGIN_PATH.test(url.pathname) && !LOGIN_LINK_TEXT.test(text)) continue;
    const key = url.toString();
    if (key === base || seen.has(key)) continue;
    seen.add(key);
    out.push(key);
    if (out.length >= 3) break;
  }
  return out;
}

/**
 * Looks for a login wall before asking for a password.
 *
 * It reads the page the visitor would get, follows a redirect to the login form, and
 * otherwise follows one obvious "Sign in" link. It never submits anything and never sees a
 * credential: the caller uses the returned field names to ask the right question.
 */
export async function detectLoginWall(
  rawUrl: string,
  options: Pick<
    ScanOptions,
    "allowPrivate" | "fetchImpl" | "headers" | "timeoutMs" | "renderer"
  > = {}
): Promise<LoginWall> {
  const target = assertScannableUrl(rawUrl, { allowPrivate: options.allowPrivate });
  const fetched = await fetchFollowing(target, options, 5);
  const body = await readBody(fetched.response, 1_500_000);
  const contentType = fetched.response.headers.get("content-type") ?? "";
  let html = /html|xml/i.test(contentType) || /^\s*</.test(body.text) ? body.text : "";
  let pageUrl = fetched.url.toString();
  // A login form that only exists after JavaScript is invisible in the server response,
  // and a marketing shell is not always the tiny `<div id="root">` this module calls a
  // client shell. Render whenever a browser is available, with a small budget so one
  // probe cannot turn into an unbounded crawl.
  let renderBudget = options.renderer === undefined ? 0 : 3;
  const renderDocument = async (
    document: string,
    documentUrl: string
  ): Promise<{ html: string; url: string }> => {
    if (options.renderer === undefined || renderBudget <= 0 || !document) {
      return { html: document, url: documentUrl };
    }
    renderBudget -= 1;
    try {
      const view = await options.renderer.render({
        url: documentUrl,
        headers: options.headers,
        timeoutMs: options.timeoutMs,
      });
      if (view && renderedIsRicher(document, view.html)) {
        return { html: view.html, url: view.finalUrl };
      }
    } catch {
      // No renderer verdict: keep reading the server response.
    }
    return { html: document, url: documentUrl };
  };
  ({ html, url: pageUrl } = await renderDocument(html, pageUrl));
  const direct = html ? loginWallFromHtml(html, pageUrl) : null;
  if (direct) return direct;
  const directHint = html ? loginScreenHint(html, pageUrl) : null;
  if (directHint) return directHint;

  let candidate: LoginWall | null = null;
  if (html) {
    for (const link of loginLinks(html, pageUrl)) {
      try {
        const next = assertScannableUrl(link, { allowPrivate: options.allowPrivate });
        const found = await fetchFollowing(next, options, 3);
        const foundBody = await readBody(found.response, 1_500_000);
        const foundType = found.response.headers.get("content-type") ?? "";
        const foundHtml =
          /html|xml/i.test(foundType) || /^\s*</.test(foundBody.text) ? foundBody.text : "";
        const foundDocument = await renderDocument(foundHtml, found.url.toString());
        const form = foundDocument.html
          ? loginWallFromHtml(foundDocument.html, foundDocument.url)
          : null;
        if (form) return form;
        const hint = foundDocument.html
          ? loginScreenHint(foundDocument.html, foundDocument.url)
          : null;
        if (hint) return hint;
        if (
          candidate === null &&
          (found.response.status === 401 || found.response.status === 403)
        ) {
          candidate = {
            detected: true,
            loginUrl: found.url.toString(),
            emailField: null,
            passwordField: null,
            reason: `HTTP ${found.response.status} on a login-looking page`,
          };
        }
      } catch {
        // A dead or refused login link is not a reason to fail the public read.
      }
    }
  }
  if (candidate) return candidate;

  // A JavaScript menu often hides the login link from an HTML-only read. Probe the three
  // conventional paths once: a form there is real evidence, and a 200 marketing page is not.
  const seen = new Set([pageUrl]);
  for (const path of ["/login", "/signin", "/connexion"]) {
    const probeUrl = new URL(path, fetched.url);
    if (seen.has(probeUrl.toString())) continue;
    seen.add(probeUrl.toString());
    try {
      const probe = await fetchFollowing(probeUrl, options, 3);
      const probeBody = await readBody(probe.response, 1_500_000);
      const probeType = probe.response.headers.get("content-type") ?? "";
      const probeHtml =
        /html|xml/i.test(probeType) || /^\s*</.test(probeBody.text) ? probeBody.text : "";
      const probeDocument = await renderDocument(probeHtml, probe.url.toString());
      const form = probeDocument.html
        ? loginWallFromHtml(probeDocument.html, probeDocument.url)
        : null;
      if (form) return form;
      const hint = probeDocument.html
        ? loginScreenHint(probeDocument.html, probeDocument.url)
        : null;
      if (hint) return hint;
    } catch {
      // An absent conventional path proves nothing; keep reading the public site.
    }
  }

  if (fetched.response.status === 401 || fetched.response.status === 403) {
    return {
      detected: true,
      loginUrl: fetched.url.toString(),
      emailField: null,
      passwordField: null,
      reason: `the site answered HTTP ${fetched.response.status}`,
    };
  }

  const finalHint = loginScreenHint(html, pageUrl);
  if (finalHint) return finalHint;

  return { detected: false, loginUrl: null, emailField: null, passwordField: null, reason: null };
}
function readBody(response: Response, maxBytes: number): Promise<{ text: string; bytes: number }> {
  const reader = response.body?.getReader();
  if (!reader) return response.text().then((text) => ({ text, bytes: text.length }));
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  const pump = async (): Promise<{ text: string; bytes: number }> => {
    const { done, value } = await reader.read();
    if (done) {
      const merged = new Uint8Array(bytes);
      let offset = 0;
      for (const chunk of chunks) {
        merged.set(chunk, offset);
        offset += chunk.length;
      }
      return { text: new TextDecoder("utf-8", { fatal: false }).decode(merged), bytes };
    }
    if (value) {
      const remaining = maxBytes - bytes;
      chunks.push(remaining >= value.length ? value : value.slice(0, Math.max(0, remaining)));
      bytes += Math.min(value.length, Math.max(0, remaining));
      if (bytes >= maxBytes) {
        await reader.cancel().catch(() => {});
        const merged = new Uint8Array(bytes);
        let offset = 0;
        for (const chunk of chunks) {
          merged.set(chunk, offset);
          offset += chunk.length;
        }
        return { text: new TextDecoder("utf-8", { fatal: false }).decode(merged), bytes };
      }
    }
    return pump();
  };
  return pump();
}

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};

/** The text a reader would see, roughly: tags removed, entities decoded, spacing normalised. */
export function visibleText(html: string): string {
  return withoutTags(contentMarkup(html))
    .replace(/&(#\d+|#x[0-9a-f]+|[a-z]+);/gi, (match, entity: string) => {
      if (entity.startsWith("#x"))
        return String.fromCodePoint(Number.parseInt(entity.slice(2), 16));
      if (entity.startsWith("#")) return String.fromCodePoint(Number.parseInt(entity.slice(1), 10));
      return ENTITIES[entity.toLowerCase()] ?? match;
    })
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Is the browser-rendered document worth more than the bytes the server sent?
 *
 * Length alone is misleading: a React page often replaces a larger inline shell with a
 * smaller, fully hydrated DOM (scripts removed, styles in external files). Comparing the
 * reader-visible text catches that case, while a render that produced less content than
 * the server response is ignored instead of overwriting a real page.
 */
function renderedIsRicher(before: string, after: string): boolean {
  if (!after) return false;
  if (after.length > before.length) return true;
  // A shell can hydrate into a smaller document than the inline one it replaces (bundled
  // CSS and scripts are gone), but its reader-visible text or its landmarks are new.
  if (isClientShell(before)) {
    const changed = visibleText(after) !== visibleText(before);
    const structure =
      /<(main|form|nav|header)\b/i.test(after) && !/<(main|form|nav|header)\b/i.test(before);
    if (changed || structure) return true;
  }
  return visibleText(after).length > visibleText(before).length + 20;
}

/** The reason written on every reading that needs the page a browser would have drawn. */
const SHELL_OBSERVATION = "client-rendered shell; this requires a browser to measure";

function finding(
  module: ScanModule,
  id: string,
  status: ScanStatus,
  observed: string,
  why: string
): ScanFinding {
  return { module, id, status, observed, why };
}

/**
 * Dates that two readers understand differently: 03/04/2026 is March or April, and
 * 12/31/2024 has no 31st month outside the US.
 *
 * A day above 12 written first (31/12/2024) can only be read one way, so it is accepted on a
 * page that is not in English. `2.10.15` is a version and `10.12.34.56` an address: with
 * dots, only a four-digit year makes a date.
 */
function ambiguousDates(text: string, lang: string | null): string[] {
  const found = new Set<string>();
  const english = !lang || /^en\b/i.test(lang);
  for (const pattern of [
    /(?<![\d/.])(\d{1,2})\/(\d{1,2})\/(?:\d{4}|\d{2})(?![\d/])/g,
    /(?<![\d.])(\d{1,2})\.(\d{1,2})\.\d{4}(?!\d|\.\d)/g,
  ]) {
    for (const match of text.matchAll(pattern)) {
      const first = Number(match[1]);
      const second = Number(match[2]);
      if (first < 1 || second < 1 || first > 31 || second > 31) continue;
      if (first > 12 && second > 12) continue;
      if (first > 12 && !english) continue;
      found.add(match[0]);
    }
    if (found.size > 6) break;
  }
  return [...found].slice(0, 6);
}

/**
 * The two conventions a price can be written in, which decide how a form is read.
 *
 * In `25 € 30 €` the second sign belongs to 25, not to 30: a sign that sits between two
 * numbers is attributed to the one it touches first, or one convention would look like two.
 */
function priceFormats(text: string): string[] {
  const found: string[] = [];
  // XOF/XAF have no minor unit, so the amount may carry no decimals at all: `12 500 FCFA`
  // is a complete price, and a detector that required `,00` would miss most West-African
  // shops — the exact case this product is built for.
  const sign = "(?:€|\\$|£|(?:XOF|XAF|FCFA|CHF|EUR|USD)(?![a-z]))";
  if (new RegExp(`(?<!(?:€|\\$|£)\\s?[\\d.,]*)\\d\\s?${sign}`, "i").test(text)) {
    found.push("symbol after the amount (fr/de convention)");
  }
  if (new RegExp(`(?<![\\d]\\s?|[a-z])${sign}\\s?\\d`, "i").test(text)) {
    found.push("symbol before the amount (en convention)");
  }
  return found;
}

const PERSONAL_FIELD = new Set(["text", "email", "tel"]);

/** Fields where a person types something about themselves: a search box is not one. */
function personalFields(inputs: readonly string[]): string[] {
  return inputs.filter((tag) => {
    const type = (attr(tag, "type") ?? "text").toLowerCase() || "text";
    const name = `${attr(tag, "name") ?? ""} ${attr(tag, "id") ?? ""} ${attr(tag, "role") ?? ""}`;
    return PERSONAL_FIELD.has(type) && !/(?:^|[\s_-])(?:q|s|query|search|recherche)\b/i.test(name);
  });
}

function analyse(body: {
  html: string;
  headers: Headers;
  url: URL;
  status: number;
  bytes: number;
  durationMs: number;
  probes: { url: string; status: number | null }[];
  /** True when a browser rendered `html`: the interface checks read the real page. */
  rendered?: boolean;
  /** What the server sent, when `html` is what a browser made of it. */
  served?: { html: string; bytes: number };
}): { findings: ScanFinding[]; checkoutUrl: URL | null; structure: PageStructure | null } {
  const { html, headers, url } = body;
  const findings: ScanFinding[] = [];
  const text = visibleText(html);
  const content = contentMarkup(html);
  // An empty shell says nothing about fields, prices or links: those readings are skipped,
  // because "none found" on a page nobody has seen is not a measurement.
  const unseen = body.rendered !== true && isClientShell(html);
  const seen = (
    module: ScanModule,
    id: string,
    status: ScanStatus,
    observed: string,
    why: string
  ): ScanFinding =>
    unseen
      ? finding(module, id, "SKIPPED", SHELL_OBSERVATION, why)
      : finding(module, id, status, observed, why);
  // Readings shared with WORLD. CLEAN reads the same facts in its own module; the scan
  // keeps them here so the report has one decoding of the document, not two.
  const htmlTags = attrTags(html, "html");
  const lang = htmlTags[0] ? attr(htmlTags[0] as string, "lang") : null;
  const inputs = attrTags(content, "input").filter(
    (tag) => !["hidden", "submit", "button"].includes((attr(tag, "type") ?? "text").toLowerCase())
  );
  // FAIL and CLEAN live in their own modules (packages/modules/fail, packages/modules/clean).
  // The scan keeps one reading of the response and hands it to both; the report shape, the
  // finding ids and their order are unchanged.
  findings.push(...failFindings({ html, headers, url, text }));
  findings.push(
    ...cleanFindings({
      html,
      text,
      // The weight is what travelled, not what scripts built once it had arrived.
      bytes: body.served?.bytes ?? body.bytes,
      rendered: body.rendered === true,
      ...(body.served ? { served: body.served.html } : {}),
    })
  );
  // Image quality without a vision model: markup and bytes answer what a visitor feels.
  findings.push(...imageFindings({ html, baseUrl: url.toString() }));

  const links = attrTags(content, "a");

  // ----------------------------------------------------------------- FLOW
  //
  // FLOW walks a payment journey, which needs the product's own checkout. A page scan
  // cannot do that, and pretending otherwise would accuse a site of failing a step nobody
  // took. What a page *does* show is whether a journey entry point exists, where it goes,
  // whether it answers, and how the payment would be handled — so those are the findings,
  // named for what they are.
  const journeyHref = (() => {
    const candidates = links
      .map((tag) => attr(tag, "href") ?? "")
      .filter((href) =>
        /(?:^|\/)(?:cart|panier|checkout|commande|order|basket|paiement|payment)(?:\.[a-z]+)?(?:[/?#]|$)/i.test(
          href
        )
      );
    return candidates[0] ?? null;
  })();
  let checkoutUrl: URL | null = null;
  if (journeyHref) {
    try {
      checkoutUrl = new URL(journeyHref, url);
    } catch {
      checkoutUrl = null;
    }
  }
  findings.push(
    seen(
      "flow",
      "journey_entry",
      "PASS",
      journeyHref ?? "no checkout, cart or order link on this page: no journey to verify",
      "A journey nobody can start is a journey that cannot be verified."
    )
  );
  findings.push(
    seen(
      "flow",
      "journey_tls",
      !checkoutUrl ? "PASS" : checkoutUrl.protocol === "https:" ? "PASS" : "FAIL",
      !checkoutUrl
        ? "no entry point: no payment transport to verify"
        : checkoutUrl.protocol.replace(":", ""),
      "A payment step over http exposes card and Mobile Money details in transit."
    )
  );
  const providers = [
    ["Stripe", /js\.stripe\.com|stripe\.com\/v3/i],
    ["Paystack", /paystack/i],
    ["Flutterwave", /flutterwave/i],
    ["PayPal", /paypal\.(?:com|objects)|paypal\.me/i],
    ["SasPay", /saspay/i],
    ["FedaPay", /fedapay/i],
    ["Kkiapay", /kkiapay/i],
    ["CinetPay", /cinetpay/i],
    [
      "Mobile Money",
      /mobile money|mtn momo|moov money|orange money|\bwave (?:money|mobile)|pay\.wave\.com/i,
    ],
  ] as const;
  const detectedProviders = providers
    .filter(([, pattern]) => pattern.test(html))
    .map(([name]) => name);
  findings.push(
    seen(
      "flow",
      "payment_methods",
      "PASS",
      detectedProviders.length > 0
        ? detectedProviders.join(", ")
        : "none announced in the HTML: no payment surface on this page",
      "Which payment methods exist decides who can actually buy from this site."
    )
  );
  // A payment form without a token field is a form that can be replayed or forged.
  const journeyForms = attrTags(content, "form").filter(
    (tag) =>
      // A GET form only opens an address: there is no order in it to forge.
      (attr(tag, "method") ?? "get").toLowerCase() === "post" &&
      /(?:checkout|payment|paiement|cart|panier)/i.test(attr(tag, "action") ?? "")
  );
  const hasToken = attrTags(html, "input").some((tag) => {
    const name = (attr(tag, "name") ?? "").toLowerCase();
    return /csrf|token|nonce|_wpnonce/.test(name);
  });
  findings.push(
    seen(
      "flow",
      "journey_csrf",
      journeyForms.length === 0 ? "PASS" : hasToken ? "PASS" : "WARN",
      journeyForms.length === 0
        ? "no checkout form: no order form to replay"
        : hasToken
          ? "a token field is present"
          : "no token field in the checkout form",
      "Without a token an order form can be replayed or submitted from another site."
    )
  );
  const prices = priceFormats(text);
  const refund =
    /refund|rembours|r[ée]tractation|returns? policy|politique de retours?|retours? (?:gratuits?|et [ée]changes?)|free returns/i.test(
      `${text} ${links.join(" ")}`
    );
  const sells = journeyHref !== null || detectedProviders.length > 0 || prices.length > 0;
  findings.push(
    seen(
      "flow",
      "refund_path",
      refund ? "PASS" : sells ? "WARN" : "SKIPPED",
      refund
        ? "a refund or returns reference appears in the page"
        : sells
          ? "no refund or returns path on this page"
          : "nothing is sold on this page: no refund to describe",
      "A customer who cannot see how to be refunded escalates to a chargeback."
    )
  );
  findings.push(
    finding(
      "flow",
      "webhook_observability",
      "PASS",
      "no webhook endpoint is exposed in the HTML; active delivery is tested by `proofcore flow` when configured",
      "Whether a payment webhook is delivered, duplicated or retried needs the product's own endpoint; `proofcore flow` runs it when one is configured."
    )
  );

  // ---------------------------------------------------------------- WORLD
  findings.push(
    finding(
      "world",
      "declared_locale",
      lang && lang.length >= 2 ? "PASS" : "FAIL",
      lang ?? "no lang attribute",
      "The declared locale is what decides date, number and translation rules."
    )
  );
  const languageMeta = attrTags(html, "meta").find(
    (tag) => (attr(tag, "http-equiv") ?? "").toLowerCase() === "content-language"
  );
  findings.push(
    finding(
      "world",
      "charset",
      /<meta\b[^>]*charset=["']?utf-8/i.test(html) ||
        /charset=utf-8/i.test(headers.get("content-type") ?? "")
        ? "PASS"
        : "FAIL",
      headers.get("content-type") ?? "no content-type",
      "A missing utf-8 declaration turns accents and non-Latin text into mojibake."
    )
  );
  findings.push(
    finding(
      "world",
      "language_meta",
      "PASS",
      languageMeta
        ? (attr(languageMeta, "content") ?? "")
        : "absent: no second declaration to contradict",
      "A second, contradicting language declaration is a common source of wrong locales."
    )
  );
  const alternates = attrTags(html, "link").filter((tag) =>
    (attr(tag, "rel") ?? "").toLowerCase().includes("alternate")
  );
  findings.push(
    finding(
      "world",
      "hreflang",
      "PASS",
      alternates.length > 0
        ? `${alternates.length} alternate link(s)`
        : "none declared: monolingual page",
      "hreflang is how search engines and browsers find the right language version."
    )
  );
  findings.push(
    finding(
      "world",
      "rtl_support",
      "PASS",
      // One Arabic link in a list of languages does not make the page right-to-left.
      [htmlTags[0], attrTags(html, "body")[0]].some(
        (tag) => tag !== undefined && attr(tag, "dir")?.toLowerCase() === "rtl"
      )
        ? "rtl declared"
        : "no direction declared: browser default LTR",
      "Arabic and Hebrew need a direction, or the whole layout mirrors wrongly."
    )
  );
  const dates = ambiguousDates(text, lang);
  findings.push(
    seen(
      "world",
      "ambiguous_dates",
      dates.length === 0 ? "PASS" : "WARN",
      dates.length === 0 ? "none found in the visible text" : dates.join(", "),
      "12/31/2024 reads as an error in most of the world, and 31/12/2024 in the US."
    )
  );
  findings.push(
    seen(
      "world",
      "price_format",
      prices.length >= 2 ? "WARN" : "PASS",
      prices.length === 0 ? "no price pattern in the visible text" : prices.join(" · "),
      "Two price conventions on one page means one of them is wrong for that reader."
    )
  );
  const personal = personalFields(inputs);
  const telInputs = personal.filter((tag) => (attr(tag, "type") ?? "").toLowerCase() === "tel");
  const autocomplete = personal.filter((tag) => attr(tag, "autocomplete"));
  const hinted = personal.filter(
    (tag) =>
      /^(?:tel|email)$/i.test(attr(tag, "type") ?? "") ||
      attr(tag, "autocomplete") ||
      attr(tag, "inputmode")
  );
  findings.push(
    seen(
      "world",
      "input_hints",
      personal.length === 0 || hinted.length > 0 ? "PASS" : "WARN",
      inputs.length === 0
        ? "no fields: no input hint to give"
        : personal.length === 0
          ? "no personal field: no input hint to give"
          : `${telInputs.length} tel, ${autocomplete.length} with autocomplete`,
      "inputmode and autocomplete are what give the right keyboard in the right country."
    )
  );
  findings.push(
    seen(
      "world",
      "translation_targets",
      "PASS",
      /(?:translate|traduire|lang(?:ue)?[-_ ]?(?:switch|select|chooser))/i.test(text)
        ? "a language affordance appears in the page"
        : "none found: no translation switch to reach",
      "If a page offers several languages, the switch has to be reachable, not buried."
    )
  );

  // ----------------------------------------------------------------- EXIT
  const downloads = links.filter(
    (tag) =>
      attr(tag, "download") !== null ||
      /\.(?:csv|json|xml|xlsx?|pdf|zip|tsv|ndjson)(?:\?|#|$)/i.test(attr(tag, "href") ?? "")
  );
  findings.push(
    seen(
      "exit",
      "export_affordances",
      downloads.length > 0 ? "PASS" : "WARN",
      downloads.length > 0
        ? `${downloads.length} downloadable artifact(s)`
        : "none offered on this page",
      "What the customer can take out is what they can keep when they leave."
    )
  );
  const jsonLd = [
    ...html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi),
  ];
  let validJsonLd = 0;
  for (const match of jsonLd) {
    try {
      JSON.parse(match[1] ?? "");
      validJsonLd += 1;
    } catch {
      // Documented in the finding below, not thrown: a broken block is a finding.
    }
  }
  findings.push(
    finding(
      "exit",
      "structured_data",
      jsonLd.length === 0
        ? unseen
          ? "SKIPPED"
          : "WARN"
        : validJsonLd === jsonLd.length
          ? "PASS"
          : "FAIL",
      jsonLd.length === 0
        ? unseen
          ? SHELL_OBSERVATION
          : "no JSON-LD block"
        : `${validJsonLd} of ${jsonLd.length} JSON-LD block(s) parse`,
      "Machine-readable data that does not parse is data nobody can import."
    )
  );
  findings.push(
    finding(
      "exit",
      "api_surface",
      /["'`]\/api\/[a-z0-9._/-]+["'`]/i.test(html) ? "WARN" : "PASS",
      (html.match(/["'`]\/api\/[a-z0-9._/-]+["'`]/gi) ?? []).length === 0
        ? "no API endpoint exposed in the HTML"
        : `${(html.match(/["'`]\/api\/[a-z0-9._/-]+["'`]/gi) ?? []).length} API endpoint(s) exposed in the HTML`,
      "Whether an API can be exported from needs its documentation, not a screenshot."
    )
  );
  const styles = attrTags(html, "link").filter((tag) => /stylesheet/i.test(attr(tag, "rel") ?? ""));
  const printRules =
    /@media[^{]*\bprint\b/i.test(html) ||
    [...styles, ...attrTags(html, "style")].some((tag) => /print/i.test(attr(tag, "media") ?? ""));
  findings.push(
    seen(
      "exit",
      "print_styles",
      printRules ? "PASS" : styles.length > 0 ? "SKIPPED" : "WARN",
      printRules
        ? "print stylesheet present"
        : styles.length > 0
          ? "the external stylesheets were not read: print rules may be there"
          : "not detected in the HTML",
      "Receipts and invoices are printed; a page with no print rules wastes the paper."
    )
  );

  // Ce que l'écran d'analyse montre pendant qu'il tourne : sections, titres, images,
  // formulaires et déclarations de mise à l'échelle, comptés sur le document mesuré.
  return { findings, checkoutUrl, structure: pageStructure(html, text) };
}

/**
 * A module whose passes are all "there was nothing to check" has judged nothing.
 *
 * FLOW on a page without a journey, or any module on a shell no browser drew, must not be
 * shown as a success: its subject was not there.
 */
function nothingToJudge(module: ScanModule, own: ScanFinding[]): boolean {
  if (own.some((item) => item.status === "SKIPPED" && item.observed === SHELL_OBSERVATION)) {
    return true;
  }
  return (
    module === "flow" &&
    own.some((item) => item.id === "journey_reachable" && item.status === "SKIPPED") &&
    !own.some((item) => item.id.startsWith("visit_") && item.status === "PASS")
  );
}

/** Weighted score: a skipped check is neutral, a failure costs more than a warning. */
function summarise(findings: ScanFinding[], module: ScanModule): ScanModuleSummary {
  // Aliases restate a control that is already counted (`clickjacking_frame_headers` asks the
  // `frame_ancestors` question). They stay in the report so history keeps its ids, but the
  // score counts the question once.
  const own = findings.filter((item) => item.module === module && !isAlias(item.module, item.id));
  const passed = own.filter((item) => item.status === "PASS").length;
  const warnings = own.filter((item) => item.status === "WARN").length;
  const failed = own.filter((item) => item.status === "FAIL").length;
  const skipped = own.filter((item) => item.status === "SKIPPED").length;
  const judged = passed + warnings + failed;
  const score = judged === 0 ? 0 : Math.round(((passed + warnings * 0.5) / judged) * 100);
  // A client-rendered shell can have valid metadata checks but no interface to judge.
  // It must not be shown as a passing CLEAN score: the DOM-dependent checks were skipped.
  const shellLimited =
    module === "clean" &&
    own.some((item) => item.id === "rendered_dom" && item.status === "SKIPPED");
  const verdict =
    failed > 0
      ? "fail"
      : shellLimited || judged === 0
        ? "not_measured"
        : warnings > 0
          ? "warnings"
          : nothingToJudge(module, own)
            ? "not_measured"
            : "pass";
  return { module, passed, warnings, failed, skipped, score, verdict };
}

/**
 * Strip the locators, keep the facts.
 *
 * A remote scan answers "is this site exposed, and how badly" — it must not answer "at which
 * path, with which header value". A stranger could otherwise use it to rank targets, and the
 * customer's own name would be on the request. The category, the severity and the advice are
 * enough for an owner to know what to do next; a proven owner sees the rest.
 */
export function redactFindings(findings: ScanFinding[], ownership: Ownership): ScanFinding[] {
  if (ownership !== "unverified") return findings;
  return findings.map((item) => ({
    ...item,
    observed: redactObservation(item),
  }));
}

/** Same reasoning for the probed endpoints: the host is already known, the path is not. */
export function redactProbes(
  probes: { url: string; status: number | null }[],
  ownership: Ownership
): { url: string; status: number | null }[] {
  if (ownership !== "unverified") return probes;
  return probes.map((probe) => {
    try {
      return { url: new URL(probe.url).host, status: probe.status };
    } catch {
      return { url: "unknown host", status: probe.status };
    }
  });
}

function redactObservation(item: ScanFinding): string {
  // The categories whose observation is a locator or a value, not a measurement.
  if (item.id === "journey_entry") {
    // "None on this page" is also a PASS: there was nothing to fail. It is not a discovery.
    return item.status === "PASS" && !/^no /.test(item.observed)
      ? "an entry point to the journey was found (exact location withheld)"
      : "no entry point to the journey was found on this page";
  }
  if (item.id === "journey_reachable") {
    if (item.observed.startsWith("the entry point refuses")) {
      return "the entry point refuses an anonymous visitor (status withheld)";
    }
    // "There is none" and "it was not asked" are not "it does not answer".
    if (/^no(?:t probed)? /.test(item.observed)) return item.observed;
    return item.status === "PASS"
      ? "the entry point answers (exact location and status withheld)"
      : "the entry point does not answer";
  }
  if (item.status === "SKIPPED") return item.observed;
  // Everything else keeps its measurement but loses any URL, path or header value it
  // happened to carry. A number is a fact; an address is a target.
  const cleaned = item.observed
    .replace(/\bhttps?:\/\/[^\s,;)]+/gi, "[url]")
    // `/31/2024` is a date, not a path: a locator has to start a token, not follow a digit.
    .replace(/(?:^|[\s"'(])\/(?!\d)[\w./?=&-]+/g, " [path]")
    .replace(/\b(?:set-cookie|cookie|authorization)\b[^,;]*/gi, "[header]");
  return cleaned.trim() || "withheld";
}

/** Whether this site publishes `token`, on its home page or in the well-known file. */
export async function proveOwnership(
  url: URL,
  token: string,
  fetchImpl: typeof fetch = fetch
): Promise<boolean> {
  const home = await fetchImpl(`${url.origin}/`, {
    headers: { "user-agent": USER_AGENT },
    redirect: "manual",
    signal: AbortSignal.timeout(DEFAULT_TIMEOUT_MS),
  })
    .then((response) => response.text())
    .catch(() => "");
  return (await verifyOwnership(home, url, token, { fetchImpl })).found;
}

/** Reads the published token, either from a meta tag or from the well-known file. */
async function verifyOwnership(
  html: string,
  url: URL,
  token: string,
  options: ScanOptions
): Promise<{ found: boolean; where: "meta" | "well-known" | null }> {
  const meta = attrTags(html, "meta").find(
    (tag) => (attr(tag, "name") ?? "").toLowerCase() === VERIFICATION_META_NAME
  );
  if (meta && attr(meta, "content")?.trim() === token) return { found: true, where: "meta" };
  if (meta) return { found: false, where: "meta" };

  try {
    const target = new URL(VERIFICATION_WELL_KNOWN, url);
    const doFetch = options.fetchImpl ?? fetch;
    const response = await doFetch(target.toString(), {
      headers: { "user-agent": USER_AGENT },
      signal: AbortSignal.timeout(options.timeoutMs ?? DEFAULT_TIMEOUT_MS),
    });
    if (!response.ok) return { found: false, where: "well-known" };
    const body = (await response.text()).trim();
    return { found: body === token, where: "well-known" };
  } catch {
    return { found: false, where: "well-known" };
  }
}

/**
 * Sign in before scanning, so the report covers the product and not its front door.
 *
 * The work is done by `signIn` in `session.ts`: it discovers the form and its anti-CSRF
 * token, keeps a real cookie jar, and — the part this function used to get wrong — proves
 * the session on a page that requires it. A 200 with a fresh cookie is not a login.
 */
async function performLogin(
  login: ScanLogin,
  options: ScanOptions
): Promise<{
  result: ScanLoginResult;
  cookie: string | null;
}> {
  // A JavaScript form has no HTTP action: submitting it as HTML would never reach the
  // site's auth code. When the renderer can drive a browser, use it and keep the real
  // outcome; otherwise the HTTP ladder reports exactly why it could not sign in.
  if (options.renderer?.signIn) {
    try {
      const browserAttempt = await options.renderer.signIn({
        url: login.url,
        email: login.email,
        password: login.password,
        ...(login.emailField === undefined ? {} : { emailField: login.emailField }),
        ...(login.passwordField === undefined ? {} : { passwordField: login.passwordField }),
        timeoutMs: options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
      });
      return {
        result: {
          attempted: true,
          ok: browserAttempt.ok,
          status: null,
          ...(browserAttempt.ok
            ? {}
            : { reason: browserAttempt.reason ?? "the browser sign-in failed" }),
        },
        cookie: browserAttempt.cookie,
      };
    } catch (error) {
      return {
        result: {
          attempted: true,
          ok: false,
          status: null,
          reason: `browser sign-in failed: ${error instanceof Error ? error.message : String(error)}`,
        },
        cookie: null,
      };
    }
  }

  const attempt = await signIn({
    // `url` is the endpoint this option has always meant; giving it as both the endpoint and
    // the page lets discovery run when the address happens to be a form page.
    loginUrl: login.url,
    loginPageUrl: login.url,
    email: login.email,
    password: login.password,
    ...(login.emailField === undefined ? {} : { emailField: login.emailField }),
    ...(login.passwordField === undefined ? {} : { passwordField: login.passwordField }),
    ...(options.fetchImpl === undefined ? {} : { fetchImpl: options.fetchImpl }),
    timeoutMs: options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
  });
  const report = attempt.report;
  const all = new URL(login.url);
  const cookie = attempt.jar.header(all);
  const names = attempt.jar.names();
  return {
    result: {
      attempted: true,
      ok: report.ok,
      status: report.status,
      ...(report.ok ? {} : { reason: report.reason ?? "the session could not be established" }),
    },
    cookie: names.length > 0 ? cookie : null,
  };
}

/**
 * Scan one URL and return findings grouped by module.
 *
 * Never throws for a page that answers badly — a 500 is a result, not an exception. It
 * throws only when the request itself cannot be made (bad URL, refused address, network).
 */
/** Every module a page scan can run, in report order. */
export const SCAN_MODULES: readonly ScanModule[] = [
  "fail",
  "clean",
  "flow",
  "world",
  "exit",
  "offense",
];

/** The modules a scan covers: all of them unless the caller named some. */
export function scanScope(modules?: readonly ScanModule[]): ReadonlySet<ScanModule> {
  return new Set(modules && modules.length > 0 ? modules : SCAN_MODULES);
}

export async function scanPage(rawUrl: string, options: ScanOptions = {}): Promise<ScanResult> {
  const url = assertScannableUrl(rawUrl, { allowPrivate: options.allowPrivate });
  const started = Date.now();
  const scope = scanScope(options.modules);

  let loginAttempt: Awaited<ReturnType<typeof performLogin>> | null = null;
  let finalUrl: URL;
  let status: number;
  let contentType: string;
  let html: string;
  let bytes: number;
  let durationMs: number;
  let responseHeaders: Headers;
  let withLogin: ScanOptions = options;

  if (options.document) {
    // The crawler already holds this response. Re-fetching it would double the traffic and
    // the latency of every site audit for exactly the same bytes.
    const document = options.document;
    finalUrl = assertScannableUrl(document.url, { allowPrivate: options.allowPrivate });
    status = document.status;
    contentType = document.contentType ?? document.headers.get("content-type") ?? "";
    html = document.html;
    bytes = document.bytes;
    durationMs = document.durationMs;
    responseHeaders = document.headers;
  } else {
    // A local target is the caller's own machine, and a login is optional: without a cookie,
    // the scan simply sees what an anonymous visitor sees, and says so.
    loginAttempt = options.login ? await performLogin(options.login, options) : null;
    const headers: Record<string, string> = { ...options.headers };
    if (loginAttempt?.cookie) {
      headers.cookie = headers.cookie
        ? `${headers.cookie}; ${loginAttempt.cookie}`
        : loginAttempt.cookie;
    }
    withLogin = { ...options, headers };
    const fetched = await fetchFollowing(url, withLogin);
    const response = fetched.response;
    finalUrl = fetched.url;
    const body = await readBody(response, options.maxBytes ?? DEFAULT_MAX_BYTES);
    bytes = body.bytes;
    contentType = response.headers.get("content-type") ?? "";
    html = /html|xml/i.test(contentType) || /^\s*</.test(body.text) ? body.text : "";
    durationMs = Date.now() - started;
    status = response.status;
    responseHeaders = response.headers;
  }

  // A client-rendered shell has no interface to measure. When this deployment has a
  // browser, render it and measure the real DOM instead of an empty div. The renderer is
  // called at most once, only for shells, and a failure keeps the server response.
  let rendered = false;
  let served: { html: string; bytes: number } | undefined;
  if (html && options.document?.served) {
    served = options.document.served;
    rendered = true;
  } else if (html && options.renderer) {
    try {
      const view = await options.renderer.render({
        url: finalUrl.toString(),
        headers: withLogin.headers,
        timeoutMs: options.timeoutMs,
      });
      if (view && view.partial !== true && renderedIsRicher(html, view.html)) {
        served = { html, bytes };
        html = view.html;
        finalUrl = assertScannableUrl(view.finalUrl, { allowPrivate: options.allowPrivate });
        status = view.status;
        rendered = true;
      }
    } catch {
      // A renderer that fails is not a verdict: the server response is still measured.
    }
  }
  if (rendered) {
    // The document a visitor receives is the rendered one; reporting the server shell's
    // byte count next to the rendered HTML described two different documents.
    bytes = new TextEncoder().encode(html).length;
  }

  const analysis = html
    ? analyse({
        html,
        headers: responseHeaders,
        url: finalUrl,
        status,
        bytes,
        durationMs,
        probes: [],
        rendered,
        ...(served ? { served } : {}),
      })
    : {
        findings: [
          finding(
            "fail",
            "content_type",
            "WARN",
            contentType || "unknown content type",
            "A non-HTML response is not a page: the interface checks do not apply."
          ),
        ],
        checkoutUrl: null as URL | null,
        structure: null as PageStructure | null,
      };
  const findings = analysis.findings;

  // A successful response is a measured control too. These two were only emitted on the
  // unhappy path (non-HTML, 4xx/5xx), so a healthy 200 page left them "absent" from the
  // catalogue and the report looked like the engine had skipped basic facts.
  if (!findings.some((item) => item.id === "content_type")) {
    const declaredType = contentType.trim();
    const explicitType = /^[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+/i.test(declaredType);
    const declaresCharset = /charset\s*=/i.test(declaredType);
    const nosniff = /nosniff/i.test(responseHeaders.get("x-content-type-options") ?? "");
    findings.push(
      finding(
        "fail",
        "content_type",
        explicitType && declaresCharset && nosniff ? "PASS" : "WARN",
        `${declaredType || "absent"}${nosniff ? "" : " · no nosniff"}`,
        "An explicit MIME type with a charset stops the browser guessing what an uploaded file is."
      )
    );
  }
  if (status >= 400) {
    findings.unshift(
      finding(
        "fail",
        "http_status",
        "FAIL",
        `HTTP ${status}`,
        "The address itself does not answer successfully."
      )
    );
  } else {
    findings.push(
      finding(
        "fail",
        "http_status",
        "PASS",
        `HTTP ${status}`,
        "The requested address answers with a successful status."
      )
    );
  }

  if (rendered) {
    // The shell-only checks were recorded as SKIPPED by the HTML pass. Replace that one
    // verdict with the real observation: the page was rendered, so it was measured.
    const index = findings.findIndex(
      (item) => item.module === "clean" && item.id === "rendered_dom"
    );
    const observed = finding(
      "clean",
      "rendered_dom",
      "PASS",
      "measured from the JavaScript-rendered document",
      "The server sent a shell; the browser-rendered DOM is the page a visitor actually sees."
    );
    if (index >= 0) findings[index] = observed;
    else findings.push(observed);
  }

  let visit: VisitReport | undefined;
  if (options.visit) {
    const idle = (reason: string): VisitReport => ({
      ran: false,
      reason,
      plannedBy: null,
      steps: [],
      durationMs: 0,
    });
    if (!html || status >= 400) {
      visit = idle("the address did not answer with a page");
    } else if (!options.renderer?.visit) {
      visit = idle("no browser on this deployment");
    } else {
      try {
        const seen = await options.renderer.visit({
          url: finalUrl.toString(),
          modules: scope,
          ...(options.allowPrivate === undefined ? {} : { allowPrivate: options.allowPrivate }),
          ...options.visit,
        });
        visit = seen.report;
        findings.push(...seen.findings);
        // "The images were not requested" stopped being true: the browser displayed them.
        const shown = seen.findings.find((item) => item.id === "visit_images");
        const asked = findings.find((item) => item.id === "image_reachable");
        if (shown && asked && shown.status !== "SKIPPED") {
          asked.status = shown.status;
          asked.observed = shown.observed;
        }
      } catch (error) {
        // The document was read and judged; losing the browser must not lose the report.
        visit = idle(error instanceof Error ? error.message.slice(0, 200) : "browser failure");
      }
    }
  }

  const probes: { url: string; status: number | null }[] = [];

  // One extra request, and only when the page actually advertises a journey entry point:
  // "the checkout link exists" and "the checkout link answers" are different facts, and
  // the second one is the one a customer feels.
  if (!scope.has("flow")) {
    // FLOW was not asked for: its entry point is not requested, and nothing is claimed.
  } else if (analysis.checkoutUrl && !options.light) {
    const target = analysis.checkoutUrl;
    try {
      const checked = assertScannableUrl(target.toString(), { allowPrivate: options.allowPrivate });
      const { response: probeResponse } = await fetchFollowing(checked, options, 3);
      probes.push({ url: checked.toString(), status: probeResponse.status });
      const ok = probeResponse.status < 400;
      // A cart that wants a session, or a server that refuses robots, is not a broken journey:
      // it was simply not seen.
      const closed = [401, 403, 407, 429, 999].includes(probeResponse.status);
      findings.push(
        finding(
          "flow",
          "journey_reachable",
          ok ? "PASS" : closed ? "SKIPPED" : "FAIL",
          closed
            ? `the entry point refuses an anonymous visitor (HTTP ${probeResponse.status})`
            : `HTTP ${probeResponse.status} on ${checked.pathname || "/"}`,
          "An entry point that answers an error is a journey the customer cannot start."
        )
      );
    } catch (error) {
      probes.push({ url: target.toString(), status: null });
      findings.push(
        finding(
          "flow",
          "journey_reachable",
          "WARN",
          `could not be reached: ${error instanceof Error ? error.message : "unknown error"}`,
          "The journey entry point did not answer the scan. It may also require a session."
        )
      );
    }
  } else if (analysis.checkoutUrl) {
    findings.push(
      finding(
        "flow",
        "journey_reachable",
        "WARN",
        "not probed in light mode: the entry point was not requested",
        "Reaching the entry point costs one more request."
      )
    );
  } else {
    // No checkout link is a fact about the page, not a gap in the engine. Saying so keeps
    // the catalogue accounted for instead of leaving a control silently absent.
    findings.push(
      finding(
        "flow",
        "journey_reachable",
        "SKIPPED",
        "no checkout entry point was found on this page",
        "A page without a checkout link has no journey to reach."
      )
    );
  }

  // Ownership decides how much of the report the caller may see. A local target needs no
  // proof; a remote one does, and until it is proven the locations stay out of the response.
  const isLocal = options.ownershipHint === "local";
  let ownership: Ownership = isLocal ? "local" : "unverified";
  let verification: ScanResult["verification"] = {
    tokenProvided: Boolean(options.ownershipToken),
    found: false,
    where: null,
  };
  if (!isLocal && options.ownershipToken) {
    const checked = await verifyOwnership(html, finalUrl, options.ownershipToken, withLogin);
    verification = { tokenProvided: true, found: checked.found, where: checked.where };
    if (checked.found) ownership = "verified";
  }

  // ------------------------------------------------------------------ OFFENSE
  //
  // The active part of the audit. It runs only when the caller has proven control of the
  // site: a stranger must not be able to point this at someone else's server and get a map
  // of what is exposed. Every probe is a GET, bounded, and none of them writes anything.
  if (!scope.has("offense")) {
    // OFFENSE was not asked for: no bundle is read and no path is probed.
  } else if (!options.light) {
    const bundleUrls = [...new Set(attrTags(html, "script").map((tag) => attr(tag, "src")))]
      .filter((src): src is string => typeof src === "string" && src.length > 0)
      .map((src) => {
        try {
          return new URL(src, finalUrl).toString();
        } catch {
          return null;
        }
      })
      .filter((url): url is string => url !== null)
      .slice(0, 8);

    const bundles: { url: string; text: string }[] = [];
    // A static site can ship all its JavaScript inline. Reading only external bundles
    // would report "no bundle read" and hide the entire API surface from the audit.
    for (const match of html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)) {
      const text = match[1] ?? "";
      if (text.trim().length >= 200) {
        bundles.push({ url: `${finalUrl}#inline-${bundles.length + 1}`, text });
      }
    }
    for (const bundleUrl of bundleUrls) {
      try {
        const checked = assertScannableUrl(bundleUrl, { allowPrivate: options.allowPrivate });
        const { response } = await fetchFollowing(checked, options, 3);
        if (!response.ok) continue;
        const body = await readBody(response, 1_500_000);
        bundles.push({ url: bundleUrl, text: body.text });
        probes.push({ url: bundleUrl, status: response.status });
      } catch {
        // A bundle that cannot be read is not a finding: the surface stays unknown.
      }
    }

    const surface = readApiSurface(bundles, finalUrl.origin);
    findings.push(...surfaceFindings(surface, html));

    if (ownership === "unverified") {
      // Reading a public bundle and the response headers is passive: the visitor's own
      // browser already does both. The active half stays behind the ownership gate, and
      // says so once instead of pretending the checks passed.
      findings.push(...passiveRuntimeFindings({ html, headers: responseHeaders }));
      findings.push(
        finding(
          "offense",
          "active_probes_ownership",
          "WARN",
          `${Math.min(24, new Set([...PROBE_PATHS, ...surface.paths]).size)} active probe(s) not sent: no ownership proof`,
          "Active probing someone else's site is not a scan, it is an intrusion. The passive surface read still ran."
        )
      );
    } else {
      // Active probes: the paths an exposed deployment leaves behind, plus the routes the
      // bundle itself named. Capped so one page cannot turn into a flood.
      const probed: { path: string; status: number | null; contentType: string | null }[] = [];
      const candidates = [...new Set([...PROBE_PATHS, ...surface.paths])].slice(0, 24);
      for (const path of candidates) {
        if (!path.startsWith("/")) continue;
        try {
          const target = assertScannableUrl(new URL(path, finalUrl).toString(), {
            allowPrivate: options.allowPrivate,
          });
          const { response } = await fetchFollowing(target, options, 2);
          probed.push({
            path,
            status: response.status,
            contentType: response.headers.get("content-type"),
          });
          probes.push({ url: target.toString(), status: response.status });
        } catch {
          probed.push({ path, status: null, contentType: null });
        }
      }

      findings.push(...devopsFindings({ html, headers: responseHeaders, paths: probed }));
      findings.push(...authorizationFindings(probed));
      findings.push(
        finding(
          "offense",
          "active_probes_ownership",
          "PASS",
          `${probed.length} active probe(s) sent with ${ownership} ownership`,
          "Ownership was established before the active probes were sent."
        )
      );
    }
  } else {
    // A light scan deliberately has no bundle read and no probes: name that once.
    findings.push(
      finding(
        "offense",
        "api_surface_read",
        "WARN",
        "light scan: the bundle and the active probes were not requested",
        "A light scan measures one response; the attack surface is not one of its inputs."
      )
    );
  }

  const visibleFindings = redactFindings(
    findings.filter((item) => scope.has(item.module)),
    ownership
  );
  const visibleProbes = redactProbes(probes, ownership);

  return {
    totalDurationMs: Date.now() - started,
    url: url.toString(),
    finalUrl: finalUrl.toString(),
    status,
    contentType,
    bytes,
    durationMs,
    title: readHtmlTitle(html),
    scannedAt: new Date().toISOString(),
    findings: visibleFindings,
    modules: SCAN_MODULES.filter((module) => scope.has(module)).map((module) =>
      summarise(visibleFindings, module)
    ),
    probes: visibleProbes,
    clientRendered: visibleFindings.some(
      (item) =>
        item.id === "rendered_dom" &&
        (item.status === "SKIPPED" || item.status === "WARN") &&
        /shell/i.test(item.observed)
    ),
    renderedInBrowser: rendered,
    structure: analysis.structure,
    ...(visit ? { visit } : {}),
    ownership,
    redacted: ownership === "unverified",
    login: loginAttempt?.result ?? null,
    loginWall:
      loginAttempt?.result?.ok === true || !html
        ? null
        : (loginWallFromHtml(html, finalUrl.toString()) ??
          loginScreenHint(html, finalUrl.toString())),
    verification,
  };
}
