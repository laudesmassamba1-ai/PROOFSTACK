import { assertScannableUrl, proveOwnership } from "./page-scan.js";
import { CookieJar, signIn } from "./session.js";

/**
 * Many people at once, without a browser for each.
 *
 * A browser tab costs tens of megabytes: a few dozen fill a machine. A person signed in is, for
 * the server, a handful of cookies. Each visitor here is exactly that — its own cookies, its own
 * sign-in, its own requests — so a machine can hold far more of them than it can hold tabs.
 *
 * What it does not do: run the page's JavaScript. A sign-in that exists only in JavaScript is
 * reported as such, and belongs to the browser.
 */

export interface VisitorAccount {
  email: string;
  password: string;
}

export interface VisitorsOptions {
  url: string;
  /** Test accounts, one visitor each. Without them the visitors stay anonymous. */
  accounts?: Iterable<VisitorAccount>;
  /** How many visitors, when there are no accounts. */
  visitors?: number;
  loginPageUrl?: string;
  emailField?: string;
  passwordField?: string;
  /** Paths each visitor opens once everyone is in. Defaults to the address itself. */
  pages?: string[];
  /** Requests in flight. Visitors stay signed in meanwhile: this is not their number. */
  concurrency?: number;
  timeoutMs?: number;
  /** A server on this machine or its network: needs no proof, and is refused otherwise. */
  allowPrivate?: boolean;
  /** The token this site has to publish before anyone sends it a crowd. */
  ownershipToken?: string;
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
  onProgress?: (progress: { phase: "sign-in" | "visit"; done: number; signedIn: number }) => void;
}

export interface Timing {
  count: number;
  p50: number;
  p95: number;
  p99: number;
  max: number;
}

export interface VisitorsReport {
  visitors: number;
  /** Signed in at the same moment, all of them, before the first page was opened. */
  signedInTogether: number;
  refused: number;
  signIn: Timing;
  pages: Timing;
  requests: number;
  errors: number;
  statuses: Record<string, number>;
  requestsPerSecond: number;
  durationMs: number;
  /** Two people given the same session, or one shown another's address. */
  mixUps: { kind: "same_session" | "other_account"; page: string | null }[];
  /** Why the run ended before its end, in one sentence. */
  stopped: string | null;
}

const EMAIL = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi;
/** Enough answers to judge by, recent enough to stop a site that is going down. */
const RECENT = 100;
const MAX_MIX_UPS = 20;

interface Visitor {
  email: string | null;
  jar: CookieJar;
  authorization: string | null;
}

export class OwnershipRequired extends Error {
  constructor(readonly token: string | null) {
    super("this site has not published the token that proves it is yours");
    this.name = "OwnershipRequired";
  }
}

function timing(values: number[]): Timing {
  const sorted = Float64Array.from(values).sort();
  const at = (share: number) =>
    Math.round(sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))] ?? 0);
  return { count: sorted.length, p50: at(0.5), p95: at(0.95), p99: at(0.99), max: at(1) };
}

async function inLanes<T>(
  items: Iterable<T>,
  lanes: number,
  work: (item: T) => Promise<void>,
  stopped: () => boolean
): Promise<void> {
  // One shared iterator: a million accounts are read as they are needed, never all listed.
  const iterator = items[Symbol.iterator]();
  await Promise.all(
    Array.from({ length: lanes }, async () => {
      while (!stopped()) {
        const next = iterator.next();
        if (next.done) return;
        await work(next.value);
      }
    })
  );
}

export async function runVisitors(options: VisitorsOptions): Promise<VisitorsReport> {
  const start = assertScannableUrl(options.url, {
    ...(options.allowPrivate === undefined ? {} : { allowPrivate: options.allowPrivate }),
  });
  const doFetch = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? 15_000;
  if (!isOwnMachine(start)) {
    const token = options.ownershipToken ?? null;
    if (!token || !(await proveOwnership(start, token, doFetch)))
      throw new OwnershipRequired(token);
  }
  const sameSite = (raw: string) => {
    const url = new URL(raw, start);
    if (url.origin !== start.origin) throw new Error(`${url.origin} is not the site being tested`);
    return url.toString();
  };
  const pages = (options.pages ?? [start.toString()]).map(sameSite);
  const loginPageUrl = options.loginPageUrl && sameSite(options.loginPageUrl);
  if (options.accounts && !loginPageUrl)
    throw new Error("accounts need the address of the sign-in page");
  const lanes = Math.max(1, Math.min(options.concurrency ?? 50, 2_000));

  const began = performance.now();
  const statuses: Record<string, number> = {};
  const mixUps: VisitorsReport["mixUps"] = [];
  const recent: boolean[] = [];
  let requests = 0;
  let errors = 0;
  let stopped: string | null = null;
  const over = () => stopped !== null || options.signal?.aborted === true;
  const count = (status: string, failed: boolean) => {
    requests += 1;
    statuses[status] = (statuses[status] ?? 0) + 1;
    if (failed) errors += 1;
    recent.push(failed);
    if (recent.length > RECENT) recent.shift();
    if (recent.length === RECENT && recent.filter(Boolean).length > RECENT / 2) {
      stopped ??= "the site answered more than half of the last 100 requests with an error";
    }
  };
  // Redirects stay on the site: a crowd is never handed to someone else's server.
  const counted: typeof fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.origin !== start.origin) throw new Error(`redirected to ${url.origin}`);
    try {
      const response = await doFetch(input, init);
      count(String(response.status), response.status >= 500 || response.status === 429);
      return response;
    } catch (error) {
      count("no answer", true);
      throw error;
    }
  };

  // ------------------------------------------------------------------- everyone signs in
  const inside: Visitor[] = [];
  const known = new Set<string>();
  const sessions = new Set<string>();
  const signInTimes: number[] = [];
  let tried = 0;
  let refused = 0;
  if (options.accounts && loginPageUrl) {
    await inLanes(
      options.accounts,
      lanes,
      async (account) => {
        const email = account.email.toLowerCase();
        // One password per address, ever: this holds accounts, it does not look for them.
        if (known.has(email)) return;
        known.add(email);
        tried += 1;
        const at = performance.now();
        const result = await signIn({
          loginPageUrl,
          email: account.email,
          password: account.password,
          ...(options.emailField === undefined ? {} : { emailField: options.emailField }),
          ...(options.passwordField === undefined ? {} : { passwordField: options.passwordField }),
          timeoutMs,
          fetchImpl: counted,
        }).catch(() => null);
        signInTimes.push(performance.now() - at);
        if (!result?.report.ok) {
          refused += 1;
          if (refused >= 10 && refused === tried) {
            stopped ??= `the first ${refused} sign-ins were refused: ${result?.report.reason ?? "no answer"}`;
          }
          return;
        }
        const session = result.authorization ?? result.jar.header(new URL(pages[0] ?? start));
        if (session && sessions.has(session) && mixUps.length < MAX_MIX_UPS) {
          mixUps.push({ kind: "same_session", page: null });
        }
        if (session) sessions.add(session);
        inside.push({ email, jar: result.jar, authorization: result.authorization });
        if (tried % 100 === 0) {
          options.onProgress?.({ phase: "sign-in", done: tried, signedIn: inside.length });
        }
      },
      over
    );
  } else {
    const wanted = Math.max(1, Math.floor(options.visitors ?? 1));
    for (let index = 0; index < wanted; index += 1) {
      inside.push({ email: null, jar: new CookieJar(), authorization: null });
    }
    tried = wanted;
  }
  sessions.clear();

  // ------------------------------------------------------------- and all of them read pages
  const pageTimes: number[] = [];
  function* visits(): Iterable<{ visitor: Visitor; page: string }> {
    for (const page of pages) for (const visitor of inside) yield { visitor, page };
  }
  let done = 0;
  await inLanes(
    visits(),
    lanes,
    async ({ visitor, page }) => {
      const url = new URL(page);
      const headers = new Headers({ accept: "text/html,*/*;q=0.8" });
      const cookie = visitor.jar.header(url);
      if (cookie) headers.set("cookie", cookie);
      if (visitor.authorization) headers.set("authorization", visitor.authorization);
      const at = performance.now();
      try {
        const response = await counted(page, {
          headers,
          redirect: "manual",
          signal: AbortSignal.timeout(timeoutMs),
        });
        const body = await response.text();
        visitor.jar.ingest(response, url);
        pageTimes.push(performance.now() - at);
        if (visitor.email !== null && mixUps.length < MAX_MIX_UPS) {
          const shown = new Set((body.match(EMAIL) ?? []).map((value) => value.toLowerCase()));
          // Their own address is missing and another test account's is there.
          if (!shown.has(visitor.email) && [...shown].some((value) => known.has(value))) {
            mixUps.push({ kind: "other_account", page: url.pathname });
          }
        }
      } catch {
        // Counted already: a page that did not answer is a result, not a failure of the run.
      }
      done += 1;
      if (done % 500 === 0) {
        options.onProgress?.({ phase: "visit", done, signedIn: inside.length });
      }
    },
    over
  );

  const durationMs = performance.now() - began;
  return {
    visitors: tried,
    signedInTogether: options.accounts ? inside.length : 0,
    refused,
    signIn: timing(signInTimes),
    pages: timing(pageTimes),
    requests,
    errors,
    statuses,
    requestsPerSecond: Math.round((requests / durationMs) * 1_000),
    durationMs: Math.round(durationMs),
    mixUps,
    stopped: stopped ?? (options.signal?.aborted ? "stopped by hand" : null),
  };
}

/** This machine, and nothing else: a private address can still be someone else's server. */
function isOwnMachine(url: URL): boolean {
  return /^(?:localhost|127(?:\.\d{1,3}){3}|\[::1\])$/i.test(url.hostname);
}
