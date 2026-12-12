import { ProofCoreError } from "@proofcore/core";

/**
 * The app's browser.
 *
 * A Worker cannot run a browser: there is no Chromium in the isolate, and fetching HTML
 * gives the server's markup, not the page the user would see. Two very different things are
 * routinely confused, and the confusion is expensive — a single-page app's fetched HTML is
 * an empty shell, so "the page has no heading" is an artefact of the method, not a finding.
 *
 * So there are exactly two bases, and the caller always knows which one it got:
 *
 * - `rendered_dom`: a real headless browser ran the page (Cloudflare Browser Rendering),
 *   JavaScript included. Costs a rendered request and needs an API token.
 * - `server_html`: only the server response was fetched. Honest, cheap, and marked as such.
 *
 * The screenshot is capped before it reaches the client: a chat transcript is not a place to
 * push a 2 MB PNG.
 */

export type RenderBasis = "rendered_dom" | "server_html";

export interface BrowsedPage {
  basis: RenderBasis;
  url: string;
  finalUrl: string;
  status: number | null;
  title: string | null;
  /** Visible text, for the model. Always the truncated plain text, never markup. */
  text: string;
  /** `data:image/png;base64,…` when a browser actually rendered the page. */
  screenshot?: string;
  bytes?: number;
  durationMs: number;
  /** Why the rendered path was not used, when it was not. */
  note?: string;
  headings?: string[];
  links?: { href: string; text: string }[];
  /**
   * The forms the rendered DOM actually contained. The Worker renderer rebuilds a
   * document from these observations; without them a login form that only exists after
   * JavaScript is invisible, and a protected site looks public.
   */
  forms?: BrowsedForm[];
}

export interface BrowsedFormField {
  name: string;
  type: string;
}

export interface BrowsedForm {
  action: string | null;
  method: string;
  fields: BrowsedFormField[];
}

const MAX_TEXT_CHARS = 12_000;
const MAX_SCREENSHOT_BYTES = 300_000;
const RENDER_TIMEOUT_MS = 22_000;

interface BrowserCredentials {
  accountId: string;
  token: string;
}

/** Reads the Cloudflare Browser Rendering credentials, or reports that they are absent. */
export function browserCredentials(
  env: Record<string, string | undefined>
): BrowserCredentials | null {
  const accountId = env.CF_ACCOUNT_ID?.trim();
  const token = env.CF_BROWSER_TOKEN?.trim();
  if (!accountId || !token) return null;
  return { accountId, token };
}

function endpoint(credentials: BrowserCredentials, action: "screenshot" | "content"): string {
  return `https://api.cloudflare.com/client/v4/accounts/${credentials.accountId}/browser-rendering/${action}`;
}

/** Strips tags, scripts and styles: what a reader would see, not what the server sent. */
export function toPlainText(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<\/(p|div|section|article|li|tr|h[1-6])>/gi, "\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t\u00a0]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function extractTitle(html: string): string | null {
  const match = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  const title = match?.[1] ? toPlainText(match[1]).trim() : "";
  return title || null;
}

export function extractHeadings(html: string): string[] {
  const headings: string[] = [];
  for (const match of html.matchAll(/<h([1-3])[^>]*>([\s\S]*?)<\/h\1>/gi)) {
    const text = toPlainText(match[2] ?? "").trim();
    if (text) headings.push(text.slice(0, 120));
    // A marketing page easily carries 60 headings; stopping at 20 dropped the sections a
    // crawl needs to reach. `page-scan` bounds the crawl itself.
    if (headings.length >= 200) break;
  }
  return headings;
}

export function extractLinks(html: string, base: string): { href: string; text: string }[] {
  const links: { href: string; text: string }[] = [];
  for (const match of html.matchAll(/<a\s[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    const text = toPlainText(match[2] ?? "").trim();
    if (!text) continue;
    try {
      links.push({ href: new URL(match[1] ?? "", base).toString(), text: text.slice(0, 80) });
    } catch {
      // A malformed href is not worth failing the whole read.
    }
    // A rendered single-page app puts its whole navigation in one document. Capping at 30
    // links left a 17-page site unreachable: the crawl found one page and stopped.
    if (links.length >= 1000) break;
  }
  return links;
}

function attributeOf(tag: string, name: string): string | null {
  const pattern = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i");
  const match = pattern.exec(tag);
  return match?.[1] ?? match?.[2] ?? match?.[3] ?? null;
}

/** The forms a browser actually rendered, reduced to the facts a scan needs. */
export function extractForms(html: string, base: string): BrowsedForm[] {
  const forms: BrowsedForm[] = [];
  for (const form of html.matchAll(/<form\b([^>]*)>([\s\S]*?)<\/form>/gi)) {
    const attrs = form[1] ?? "";
    const rawAction = attributeOf(attrs, "action")?.trim() ?? "";
    let action: string | null = null;
    if (rawAction) {
      try {
        action = new URL(rawAction, base).toString();
      } catch {
        action = null;
      }
    }
    const method =
      (attributeOf(attrs, "method") ?? "get").toLowerCase() === "post" ? "post" : "get";
    const fields: BrowsedFormField[] = [];
    for (const field of (form[2] ?? "").matchAll(/<(input|textarea|select)\b([^>]*)>/gi)) {
      const tag = field[2] ?? "";
      const type = (
        attributeOf(tag, "type") ??
        (field[1]?.toLowerCase() === "input" ? "text" : (field[1]?.toLowerCase() ?? "text"))
      ).toLowerCase();
      const rawName =
        attributeOf(tag, "name") ??
        attributeOf(tag, "id") ??
        attributeOf(tag, "placeholder") ??
        (type === "password" ? "password" : null);
      const name = rawName?.trim() ?? "";
      if (!name) continue;
      fields.push({ name: name.slice(0, 200), type: type.slice(0, 40) });
      if (fields.length >= 40) break;
    }
    if (fields.length > 0) forms.push({ action, method, fields });
    if (forms.length >= 8) break;
  }
  return forms;
}

export interface BrowseOptions {
  url: URL;
  env: Record<string, string | undefined>;
  /**
   * The Worker `browser` binding, when the deployment has one.
   *
   * Preferred over the REST API: it is the account's own compute, needs no API token, and
   * cannot be a stale credential. It is passed as `unknown` so this module stays usable
   * from Node (tests, CLI) where the binding does not exist.
   */
  browserBinding?: unknown;
  /** Injected for tests: the module otherwise uses the global fetch. */
  fetchImpl?: typeof fetch;
}

export async function browsePage(options: BrowseOptions): Promise<BrowsedPage> {
  const started = Date.now();
  const doFetch = options.fetchImpl ?? fetch;

  if (options.browserBinding) {
    const rendered = await renderWithBinding(options.browserBinding, options.url, started);
    if (rendered) return rendered;
    const fallback = await fetchServerHtml(options.url, doFetch, started);
    return {
      ...fallback,
      note: "the browser binding failed; this is the server response, JavaScript not executed",
    };
  }

  const credentials = browserCredentials(options.env);

  if (credentials) {
    const rendered = await renderWithBrowser(options.url, credentials, doFetch, started);
    if (rendered) return rendered;
    // A renderer that fails must not turn into a silent downgrade: the caller gets the
    // honest server HTML, with the reason attached.
    const fallback = await fetchServerHtml(options.url, doFetch, started);
    return {
      ...fallback,
      note: "the browser renderer failed; this is the server response, JavaScript not executed",
    };
  }

  const fallback = await fetchServerHtml(options.url, doFetch, started);
  return {
    ...fallback,
    note: "no browser configured (CF_ACCOUNT_ID + CF_BROWSER_TOKEN): server response only, JavaScript not executed",
  };
}

/**
 * Renders through the deployed `browser` binding.
 *
 * Same output shape as the REST path, so the caller does not care which one answered; only
 * `basis` and `note` differ, and only when the render did not happen.
 */
async function renderWithBinding(
  binding: unknown,
  url: URL,
  started: number
): Promise<BrowsedPage | null> {
  let browser: Awaited<ReturnType<typeof launchPuppeteer>> | undefined;
  try {
    const puppeteer = await import("@cloudflare/puppeteer");
    browser = await puppeteer.default.launch(binding as never);
    const page = await browser.newPage();
    const response = await page.goto(url.toString(), {
      waitUntil: "networkidle2",
      timeout: RENDER_TIMEOUT_MS,
    });
    const html = await page.content();
    const title = await page.title();
    const buffer = Buffer.from(
      await page.screenshot({ type: "png", fullPage: false, encoding: "binary" })
    );
    const screenshot =
      buffer.byteLength <= MAX_SCREENSHOT_BYTES
        ? `data:image/png;base64,${buffer.toString("base64")}`
        : undefined;
    return {
      basis: "rendered_dom",
      url: url.toString(),
      finalUrl: page.url(),
      status: response?.status() ?? null,
      title: title || extractTitle(html),
      text: toPlainText(html).slice(0, MAX_TEXT_CHARS),
      ...(screenshot ? { screenshot } : {}),
      bytes: buffer.byteLength,
      durationMs: Date.now() - started,
      headings: extractHeadings(html),
      links: extractLinks(html, page.url()),
      forms: extractForms(html, page.url()),
      ...(screenshot ? {} : { note: "screenshot larger than 300 KB: text returned only" }),
    };
  } catch {
    return null;
  } finally {
    // A live browser session costs money and holds a slot: always close it.
    await browser?.close().catch(() => undefined);
  }
}

async function launchPuppeteer() {
  const puppeteer = await import("@cloudflare/puppeteer");
  return puppeteer.default.launch({} as never);
}

export interface BrowserSignInResult {
  ok: boolean;
  landedOn: string | null;
  cookie: string | null;
  reason: string | null;
}

/**
 * Sign in through the rendered page, in the same browser the scan uses.
 *
 * A JavaScript login form has no HTTP action to post to (the endpoint may be invented at
 * runtime, or the session may live in browser storage). Filling the real fields and
 * clicking the real button is the only honest way to prove the account works, and it
 * yields the cookies the crawl needs.
 */
export async function signInWithBinding(
  binding: unknown,
  input: {
    url: string;
    email: string;
    password: string;
    emailField?: string;
    passwordField?: string;
    timeoutMs?: number;
  }
): Promise<BrowserSignInResult> {
  let browser: Awaited<ReturnType<typeof launchPuppeteer>> | undefined;
  try {
    const puppeteer = await import("@cloudflare/puppeteer");
    browser = await puppeteer.default.launch(binding as never);
    const page = await browser.newPage();
    await page.goto(input.url, {
      waitUntil: "networkidle2",
      timeout: input.timeoutMs ?? 30_000,
    });
    const evaluate = (script: string): Promise<unknown> =>
      (page as unknown as { evaluate(source: string): Promise<unknown> }).evaluate(script);
    const hasForm = Boolean(
      await evaluate(`(() => {
        const visible = (element) => {
          const style = getComputedStyle(element);
          return style.display !== "none" && style.visibility !== "hidden" && element.getClientRects().length > 0;
        };
        return [...document.querySelectorAll("input")].some(
          (field) => visible(field) && (field.type === "email" || field.type === "password")
        );
      })()`)
    );
    if (!hasForm) {
      // A welcome screen can hide the form behind its own "Sign in" control.
      // Click that control first; the form is rendered by the site's JavaScript.
      const revealed = Boolean(
        await evaluate(`(() => {
          const visible = (element) => {
            const style = getComputedStyle(element);
            return style.display !== "none" && style.visibility !== "hidden" && element.getClientRects().length > 0;
          };
          const trigger = [...document.querySelectorAll("button, a, [role=button]")].find(
            (candidate) =>
              visible(candidate) &&
              /^(se connecter|s'identifier|sign in|log in|login|connexion)\b/i.test(
                (candidate.textContent || "").trim()
              )
          );
          if (!(trigger instanceof HTMLElement)) return false;
          trigger.click();
          return true;
        })()`)
      );
      if (revealed) await new Promise((resolve) => setTimeout(resolve, 1_000));
    }
    const fillScript = `(() => {
      const email = ${JSON.stringify(input.email)};
      const password = ${JSON.stringify(input.password)};
      const visible = (element) => {
        const style = getComputedStyle(element);
        const box = element.getBoundingClientRect();
        return style.display !== "none" && style.visibility !== "hidden" && box.width > 0;
      };
      const fields = [...document.querySelectorAll("input")].filter(visible);
      const emailEl =
        fields.find((field) => field.type === "email") ??
        fields.find((field) => /email|mail|identifiant|user/i.test(field.getAttribute("name") || field.id || field.getAttribute("placeholder") || ""));
      const passwordEl =
        fields.find((field) => field.type === "password") ??
        fields.find((field) => /pass|mot de passe/i.test(field.getAttribute("name") || field.id || field.getAttribute("placeholder") || ""));
      if (!emailEl || !passwordEl) return false;
      const set = (element, value) => {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
        setter.call(element, value);
        element.dispatchEvent(new Event("input", { bubbles: true }));
        element.dispatchEvent(new Event("change", { bubbles: true }));
      };
      set(emailEl, email);
      set(passwordEl, password);
      const scope = passwordEl.closest("form") ?? document;
      const buttons = [...scope.querySelectorAll("button, input[type=submit], [role=button]")].filter(visible);
      const button = buttons.find((candidate) =>
        /se connecter|sign in|log in|login|connexion|continue/i.test(
          (candidate.textContent || "") + " " + (candidate.getAttribute("value") || "")
        )
      ) || buttons[0];
      if (button instanceof HTMLElement) button.click();
      else if (passwordEl.closest("form")) passwordEl.closest("form").requestSubmit();
      return true;
    })()`;
    const filled = Boolean(await evaluate(fillScript));
    if (!filled) {
      return {
        ok: false,
        landedOn: page.url(),
        cookie: null,
        reason: "the rendered page has no visible email and password fields",
      };
    }
    const readState = async () =>
      (await evaluate(`(() => ({
      hasPassword: (() => {
        const field = document.querySelector('input[type="password"]');
        if (!field) return false;
        const style = getComputedStyle(field);
        return style.display !== "none" && style.visibility !== "hidden" && field.getClientRects().length > 0;
      })(),
      text: (document.body ? document.body.innerText : "").slice(0, 4000),
      path: location.pathname,
      storage: (() => {
        const keys = [];
        try {
          for (let i = 0; i < localStorage.length; i += 1) keys.push(localStorage.key(i) || "");
          for (let i = 0; i < sessionStorage.length; i += 1) keys.push(sessionStorage.key(i) || "");
        } catch {}
        return keys;
      })(),
    }))()`)) as { hasPassword: boolean; text: string; path: string; storage: string[] };
    // The provider may need a real network round-trip after the click. Wait
    // for the password form to disappear instead of sampling once at 3.5s.
    let state = await readState();
    const deadline = Date.now() + 15_000;
    while (state.hasPassword && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 750));
      state = await readState();
    }
    const cookies = await page.cookies().catch(() => []);
    const cookie = cookies
      .filter((item) => !/^_ga|^_gid|^_fbp/i.test(item.name))
      .map((item) => `${item.name}=${item.value}`)
      .join("; ");
    const leftLogin = !/\/login|\/signin|\/connexion/i.test(state.path);
    const dashboard = /dashboard|mon profil|déconnexion|sign out|logout|feed/i.test(state.text);
    const authStorage = state.storage.some((key) => /firebase|auth|token|session|user/i.test(key));
    const ok = !state.hasPassword && (leftLogin || dashboard || authStorage || cookies.length > 0);
    return {
      ok,
      landedOn: page.url(),
      cookie: cookie || null,
      reason: ok
        ? null
        : state.hasPassword
          ? "the page still shows a password form after submitting: credentials refused or JavaScript auth did not complete"
          : "no proof of a session: no cookie, no auth storage and the login page did not change",
    };
  } catch (error) {
    return {
      ok: false,
      landedOn: null,
      cookie: null,
      reason: error instanceof Error ? error.message.slice(0, 300) : "browser sign-in failed",
    };
  } finally {
    await browser?.close().catch(() => undefined);
  }
}

async function renderWithBrowser(
  url: URL,
  credentials: BrowserCredentials,
  doFetch: typeof fetch,
  started: number
): Promise<BrowsedPage | null> {
  try {
    const body = JSON.stringify({ url: url.toString() });
    const headers = {
      authorization: `Bearer ${credentials.token}`,
      "content-type": "application/json",
    };
    const [shot, content] = await Promise.all([
      doFetch(endpoint(credentials, "screenshot"), {
        method: "POST",
        headers,
        body,
        signal: AbortSignal.timeout(RENDER_TIMEOUT_MS),
      }),
      doFetch(endpoint(credentials, "content"), {
        method: "POST",
        headers,
        body,
        signal: AbortSignal.timeout(RENDER_TIMEOUT_MS),
      }),
    ]);

    if (!shot.ok || !content.ok) return null;
    const html = await content.text();
    const image = Buffer.from(await shot.arrayBuffer());
    // Over the cap: keep the text, drop the image rather than blow up the response.
    const screenshot =
      image.byteLength <= MAX_SCREENSHOT_BYTES
        ? `data:image/png;base64,${image.toString("base64")}`
        : undefined;
    const text = toPlainText(html).slice(0, MAX_TEXT_CHARS);
    return {
      basis: "rendered_dom",
      url: url.toString(),
      finalUrl: url.toString(),
      status: 200,
      title: extractTitle(html),
      text,
      ...(screenshot ? { screenshot } : {}),
      bytes: image.byteLength,
      durationMs: Date.now() - started,
      headings: extractHeadings(html),
      links: extractLinks(html, url.toString()),
      forms: extractForms(html, url.toString()),
      ...(screenshot ? {} : { note: "screenshot larger than 300 KB: text returned only" }),
    };
  } catch {
    return null;
  }
}

async function fetchServerHtml(
  url: URL,
  doFetch: typeof fetch,
  started: number
): Promise<BrowsedPage> {
  const response = await doFetch(url.toString(), {
    redirect: "follow",
    headers: { "user-agent": "PROOFCORE-browser/1.0 (+https://proofcore.dev)" },
    signal: AbortSignal.timeout(15_000),
  }).catch((error: unknown) => {
    throw new ProofCoreError({
      message: `Could not reach ${url.hostname}: ${error instanceof Error ? error.message : "network error"}`,
      category: "NETWORK",
      code: "browse_failed",
    });
  });

  const html = await response.text();
  return {
    basis: "server_html",
    url: url.toString(),
    finalUrl: response.url || url.toString(),
    status: response.status,
    title: extractTitle(html),
    text: toPlainText(html).slice(0, MAX_TEXT_CHARS),
    durationMs: Date.now() - started,
    headings: extractHeadings(html),
    links: extractLinks(html, response.url || url.toString()),
    forms: extractForms(html, response.url || url.toString()),
  };
}

/**
 * The tool result as the model receives it.
 *
 * The screenshot is deliberately absent: a model that cannot see an image should not be
 * handed one, and a base64 blob would spend the whole turn's context on pixels.
 */
export function describeBrowsedPage(page: BrowsedPage): string {
  const lines = [
    `basis: ${page.basis}${page.note ? ` (${page.note})` : ""}`,
    `url: ${page.finalUrl}`,
    `status: ${page.status ?? "unknown"}`,
    `title: ${page.title ?? "(none)"}`,
    page.headings?.length
      ? `headings: ${page.headings.slice(0, 10).join(" | ")}`
      : "headings: (none found)",
    page.screenshot
      ? `screenshot: taken (${Math.round((page.bytes ?? 0) / 1024)} KB)`
      : "screenshot: not available",
    "",
    page.text,
  ];
  return lines.join("\n");
}
