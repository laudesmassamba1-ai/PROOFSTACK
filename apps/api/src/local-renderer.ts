/**
 * A browser renderer for the scanner, on the Node server only.
 *
 * The Worker has Cloudflare's Browser Rendering binding; this server has the machine's
 * Chromium. A page scan that only reads the HTTP response sees an empty shell for every
 * single-page application, finds no link, and reports a "site" of one page. This renderer
 * drives the same Chromium the interactive browser uses, waits for the application to draw
 * itself, and returns the real DOM — same-origin iframes included, because that is where
 * some sites put their entire interface.
 *
 * Node-only on purpose: it imports the CDP adapter through `node:child_process`. The Worker
 * entry never imports this file; `node.ts` injects it into the services, exactly like the
 * local scenario runner. A deployment without a renderer keeps measuring server HTML and
 * says so — nothing is faked.
 */
import { browsers, buildSetValueExpression } from "@proofcore/adapter-browser";
import { assertScannableUrl, type PageRenderer, runVisit, type VisitPage } from "@proofcore/core";
import { RENDERED_DOM_SCRIPT } from "./rendered-dom.js";

const SETTLE_MS = 1_200;
/**
 * A page that mounts an iframe can take seconds to fill it, and a single-page app can
 * take longer still to render its first screen: never wait without a bound.
 *
 * 6 s was the ceiling for iframes alone. A SPA that boots in 8 s (a Netlify-hosted
 * React app, a Vite build behind a cold CDN) handed back an empty shell, so the login
 * detection found no field on a page that does have one. The ceiling is now 12 s, and
 * the loop below also waits for real content, not only for iframes.
 */
const MAX_SETTLE_MS = 12_000;
const POLL_MS = 250;

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Wait until the document has real content, including same-origin iframes.
 *
 * A fixed 1.2 s wait is not enough for a page whose interface is an iframe: the element
 * exists before its document is parsed, and reading it early yields an empty shell. We poll
 * for the iframe's body instead, with a hard ceiling so a slow site cannot stall a crawl.
 */
async function settle(page: {
  evaluateScript(expression: string): Promise<unknown>;
}): Promise<void> {
  await delay(SETTLE_MS);
  const deadline = Date.now() + MAX_SETTLE_MS;
  while (Date.now() < deadline) {
    const state = (await page
      .evaluateScript(
        `(() => {
          const frames = Array.from(document.querySelectorAll('iframe'));
          const filled = frames.filter((f) => {
            try { const d = f.contentDocument; return !!d && !!d.body && d.body.children.length > 0; }
            catch { return false; }
          });
          return { frames: frames.length, filled: filled.length };
        })()`
      )
      .catch(() => null)) as { frames?: number; filled?: number } | null;
    if (!state || state.frames === 0 || state.filled === state.frames) return;
    await delay(POLL_MS);
  }
}

/**
 * Wait until the page shows something a person could act on.
 *
 * `settle` above answers "are the iframes filled?". That is the wrong question for a
 * single-page app: the iframe count is zero from the first frame, so it returned
 * immediately on a screen that still read "Chargement…". This waits for the two things
 * a login flow actually needs — a form field, or text that is no longer a loading
 * notice — and gives up at the same ceiling.
 */
async function settleForContent(
  page: {
    evaluateScript(expression: string): Promise<unknown>;
  },
  /**
   * How long to wait. A login page needs the long ceiling (a SPA can boot in
   * eight seconds). A page during a crawl needs a short one: the content is
   * usually already there, and twelve seconds per page turns a ten-page crawl
   * into two minutes.
   */
  ceilingMs: number = MAX_SETTLE_MS
): Promise<void> {
  const deadline = Date.now() + ceilingMs;
  while (Date.now() < deadline) {
    const state = (await page
      .evaluateScript(
        `(() => {
          const fields = document.querySelectorAll(
            'input:not([type=hidden]), textarea, select, [contenteditable="true"]'
          ).length;
          const text = (document.body ? document.body.innerText : '').trim();
          const loading = /^(chargement|loading|please wait|patientez|initialisation)\b/i.test(text);
          return { fields, textLength: text.length, loading };
        })()`
      )
      .catch(() => null)) as { fields?: number; textLength?: number; loading?: boolean } | null;
    if (!state) return;
    // A field is the strongest signal: the form is there, whatever the copy says.
    if ((state.fields ?? 0) > 0) return;
    // Otherwise: real text that is not a loading notice.
    if ((state.textLength ?? 0) > 40 && !state.loading) return;
    await delay(POLL_MS);
  }
}

/**
 * One tab kept open for the length of an audit.
 *
 * A JavaScript auth provider (Firebase, Supabase) keeps its session in the page's own
 * storage, not in a cookie. Opening a fresh tab per page therefore loses the session and
 * every private page silently falls back to the login screen — which is exactly how 23
 * pages ended up measured as 23 copies of `/login`. Reusing one tab keeps the session and
 * makes each page the page it claims to be.
 */
interface SharedTab {
  id: string;
  page: Awaited<ReturnType<typeof browsers.open>>["page"];
  lastUsed: number;
}

const SHARED_IDLE_MS = 5 * 60_000;

/**
 * How many customers' sessions this machine's Chromium serves at once. Each one is a tab
 * with its own memory; past this number a scan waits its turn instead of slowing them all.
 */
const MAX_SESSIONS = 3;
let openSessions = 0;
const waiting: (() => void)[] = [];

async function takeSlot(): Promise<() => void> {
  if (openSessions >= MAX_SESSIONS) await new Promise<void>((resolve) => waiting.push(resolve));
  openSessions += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    openSessions -= 1;
    waiting.shift()?.();
  };
}

/** Addresses a page may make our browser reach: public ones, unless this run allows more. */
function reachable(raw: string, allowPrivate: boolean): boolean {
  if (/^(data|blob|about):/i.test(raw)) return true;
  if (!/^https?:/i.test(raw)) return false;
  try {
    assertScannableUrl(raw, { allowPrivate });
    return true;
  } catch {
    return false;
  }
}

/**
 * A picture of the sign-in tab, for the live view, or nothing.
 *
 * The sign-in tab is the session tab, not a guarded one: a page there may have loaded
 * something from an internal address. The picture is therefore refused unless the page
 * and every request the tab has made so far are addresses this run may reach. Every
 * credential field is masked for the time of the shot — the password never leaves the
 * browser, not even as pixels.
 */
async function signInPicture(
  page: SharedTab["page"],
  allowPrivate: boolean,
  masked: string[] = []
): Promise<string | undefined> {
  if (!reachable(page.url, allowPrivate)) return undefined;
  if (!page.network.every((entry) => reachable(entry.url, allowPrivate))) return undefined;
  const mask = `(() => {
    const style = document.createElement('style');
    style.id = '__proofcore_mask';
    style.textContent = 'input[type=password],[data-proofcore-mask]{color:transparent!important;-webkit-text-fill-color:transparent!important;text-shadow:none!important;caret-color:transparent!important;background:repeating-linear-gradient(135deg,#8d918d 0 6px,#bfc3bf 6px 12px)!important;}';
    (document.head || document.documentElement).appendChild(style);
    for (const selector of ${JSON.stringify(masked)}) {
      try { const field = document.querySelector(selector); if (field) field.setAttribute('data-proofcore-mask', ''); } catch {}
    }
    return true;
  })()`;
  const unmask = `(() => {
    document.getElementById('__proofcore_mask')?.remove();
    for (const field of document.querySelectorAll('[data-proofcore-mask]')) field.removeAttribute('data-proofcore-mask');
    return true;
  })()`;
  // Without the mask in place, no picture: an unmasked form is never photographed.
  const ready = await page.evaluateScript(mask).catch(() => false);
  if (ready !== true) return undefined;
  try {
    const shot = await page.screenshot({ format: "jpeg", quality: 58 });
    if (shot.data.length > 400_000) return undefined;
    return `data:${shot.mimeType};base64,${shot.data.toString("base64")}`;
  } catch {
    return undefined;
  } finally {
    await page.evaluateScript(unmask).catch(() => undefined);
  }
}

const USER_FIELD = '[data-proofcore-field="user"]';
const PASSWORD_FIELD = '[data-proofcore-field="password"]';
const LOGIN_PATH = /\/(log-?in|sign-?in|connexion|auth|account|compte|session)/i;
const PROVIDER = /google|github|gitlab|facebook|apple|microsoft|linkedin|twitter|\bsso\b/i;
const ANALYTICS_COOKIE = /^_ga|^_gid|^_fbp/i;

/**
 * Mark the two credential fields a person would see, and say which exist.
 *
 * The password is the visible password input (or a text field called so); the username is
 * the field just before it in the same form, whatever its name: "Email", "Username",
 * "Identifiant", "Customer number". Alone on its screen, it must look like an account name,
 * or a search box would be taken for one.
 */
function findFieldsScript(userName?: string, passwordName?: string): string {
  return `(() => {
    const shown = (el) => {
      const style = getComputedStyle(el);
      return style.visibility !== 'hidden' && style.display !== 'none' && el.getClientRects().length > 0 && !el.disabled && !el.readOnly;
    };
    const words = (el) => [el.name, el.id, el.placeholder, el.autocomplete, el.getAttribute('aria-label'), ...[...(el.labels || [])].map((label) => label.textContent)].join(' ');
    const named = (name) => name ? inputs.find((el) => el.name === name || el.id === name) : undefined;
    for (const el of document.querySelectorAll('[data-proofcore-field]')) el.removeAttribute('data-proofcore-field');
    const inputs = [...document.querySelectorAll('input')].filter(shown);
    const password = named(${JSON.stringify(passwordName ?? "")})
      || inputs.find((el) => el.type === 'password')
      || inputs.find((el) => /text/.test(el.type) && /mot de passe|password|passwort|contrase/i.test(words(el)));
    const text = inputs.filter((el) => el !== password && /^(text|email|tel|)$/.test(el.type));
    const account = (el) => el.type === 'email' || /e-?mail|courriel|identifiant|user|login|account|compte|usuario|benutzer/i.test(words(el));
    let user = named(${JSON.stringify(userName ?? "")});
    if (!user && password) {
      const near = text.filter((el) => el.form === password.form && (el.compareDocumentPosition(password) & Node.DOCUMENT_POSITION_FOLLOWING));
      user = near.filter(account).at(-1) || near.at(-1);
    }
    // Alone: an address to type before the password, never a newsletter.
    if (!user && !password) {
      const near = (el) => ((el.closest('form, main, section, dialog') || document.body).innerText || '').slice(0, 600);
      user = text.find((el) => account(el) && (/username/.test(el.autocomplete) || /sign in|log in|connect|identifi|anmelden|iniciar|next|suivant|continue/i.test(near(el))) && !/newsletter|subscribe|abonne/i.test(near(el)));
    }
    if (user) user.setAttribute('data-proofcore-field', 'user');
    if (password) password.setAttribute('data-proofcore-field', 'password');
    return { user: Boolean(user), password: Boolean(password) };
  })()`;
}

/**
 * Press the button of the form that owns this field.
 *
 * A welcome screen can keep its own "Sign in" button in the DOM, and "Continue with Google"
 * often sits beside the form: neither submits what was typed.
 */
function pressSubmitScript(selector: string): string {
  return `(() => {
    const field = document.querySelector(${JSON.stringify(selector)});
    if (!field) return false;
    const form = field.closest('form');
    const name = (el) => (el.textContent || '') + ' ' + (el.getAttribute('value') || '') + ' ' + (el.getAttribute('aria-label') || '');
    const buttons = [...(form ?? document).querySelectorAll('button, input[type=submit], [role=button]')]
      .filter((el) => el.getClientRects().length > 0 && !${PROVIDER}.test(name(el)));
    const button =
      buttons.find((el) => /se connecter|s'identifier|sign in|log in|login|connexion|continue|suivant|next|valider|anmelden|entrar|iniciar/i.test(name(el))) ??
      buttons.find((el) => el.type === 'submit') ?? (form ? buttons[0] : undefined);
    if (button instanceof HTMLElement) { button.click(); return true; }
    if (form) { form.requestSubmit(); return true; }
    return false;
  })()`;
}

interface Traces {
  url: string;
  hasPassword: boolean;
  asksCode: boolean;
  text: string;
  /** Storage entries that could hold a session, with their size: names alone prove nothing. */
  storage: Record<string, number>;
  cookies: Record<string, string>;
  /** Requests that sent something, oldest first: the answer to the form is among them. */
  sent: { status: number }[];
}

async function traces(page: SharedTab["page"]): Promise<Traces | null> {
  const seen = (await page
    .evaluateScript(
      `(() => {
        const shown = (el) => { const style = getComputedStyle(el); return style.display !== 'none' && style.visibility !== 'hidden' && el.getClientRects().length > 0; };
        const storage = {};
        for (const area of ['localStorage', 'sessionStorage']) {
          try { const store = window[area]; for (let i = 0; i < store.length; i += 1) { const key = store.key(i) || ''; storage[key] = (store.getItem(key) || '').length; } } catch {}
        }
        return {
          url: location.href,
          hasPassword: [...document.querySelectorAll('input[type=password], ${PASSWORD_FIELD}')].some(shown),
          asksCode: [...document.querySelectorAll('input')].some((el) => shown(el) && (el.autocomplete === 'one-time-code' || /otp|one-?time|totp|2fa|mfa|verification.?code|code.de.(v|s)/i.test([el.name, el.id, el.placeholder, ...[...(el.labels || [])].map((label) => label.textContent)].join(' ')))),
          text: (document.body ? document.body.innerText : '').slice(0, 4000),
          storage,
        };
      })()`
    )
    // Between two pages there is no document to read.
    .catch(() => null)) as Omit<Traces, "cookies" | "sent"> | null;
  if (!seen) return null;
  const jar = await page.cookies().catch(() => []);
  return {
    ...seen,
    sent: page.network
      .filter((entry) => !/^(GET|HEAD|OPTIONS)$/i.test(entry.method))
      .map((entry) => ({ status: entry.status ?? 0 })),
    cookies: Object.fromEntries(
      jar.filter((item) => !ANALYTICS_COOKIE.test(item.name)).map((item) => [item.name, item.value])
    ),
  };
}

/**
 * Is the visitor signed in? Only what CHANGED since the form was sent is a proof.
 *
 * The form must be gone, and something must have appeared: another page, a signed-in
 * interface, a session cookie or a token. A refusal written on the page outweighs a new
 * cookie: servers set those for failed attempts too.
 */
function judge(
  before: Traces | null,
  after: Traces | null,
  formUrl: string
): "signed_in" | "waiting" | "second_factor" {
  if (!after) return "waiting";
  if (after.asksCode) return "second_factor";
  if (after.hasPassword) return "waiting";
  const form = new URL(formUrl);
  const now = new URL(after.url);
  const moved = now.origin !== form.origin || now.pathname !== form.pathname;
  const signedInUi =
    /d\u00e9connexion|se d\u00e9connecter|sign out|log ?out|mon profil|my profile|cerrar sesi|abmelden/i.test(
      after.text
    );
  if (signedInUi) return "signed_in";
  const refused =
    /incorrect|invalid|wrong|not correct|erron\u00e9|refus\u00e9|inconnu|introuvable|n'existe pas|does ?n[o']t (exist|match)|too many|trop de tentatives/i.test(
      after.text
    );
  if (moved && !LOGIN_PATH.test(now.pathname)) return "signed_in";
  if (refused) return "waiting";
  const newToken = Object.entries(after.storage).some(
    ([key, size]) =>
      size > 0 &&
      /firebase|supabase|auth|token|session|user/i.test(key) &&
      !/cache/i.test(key) &&
      before?.storage[key] !== size
  );
  const newCookie = Object.entries(after.cookies).some(
    ([name, value]) =>
      before?.cookies[name] !== value && !/csrf|xsrf|consent|locale|lang/i.test(name)
  );
  // The same session renewed leaves the same cookie and token: then the site's own answer to
  // what was sent is the proof. Any refusal among the answers cancels it.
  const answers = after.sent.slice(before?.sent.length ?? 0).map((entry) => entry.status);
  const accepted =
    answers.some((status) => status >= 200 && status < 400) &&
    !answers.some((status) => status >= 400);
  return newToken || newCookie || (accepted && after.text.trim().length > 0)
    ? "signed_in"
    : "waiting";
}

function createRenderer(isolated: boolean): PageRenderer & { close(): Promise<void> } {
  let shared: SharedTab | null = null;
  /** Where this session has proved a sign-in, and the cookie it got there. */
  let provedOrigin: string | null = null;
  let provedCookie: string | null = null;

  async function tab(): Promise<SharedTab> {
    if (shared && Date.now() - shared.lastUsed < SHARED_IDLE_MS) {
      shared.lastUsed = Date.now();
      return shared;
    }
    if (shared) await browsers.close(shared.id).catch(() => undefined);
    const opened = await browsers.open({
      url: "about:blank",
      headless: true,
      timeoutMs: 25_000,
      isolated,
    });
    shared = { id: opened.id, page: opened.page, lastUsed: Date.now() };
    return shared;
  }

  /**
   * One tab means one navigation at a time. The crawl measures five pages in parallel; on a
   * shared tab those navigations used to overwrite each other, and four pages out of five
   * were measured as the shell of whichever navigation won. Serialising browser work costs
   * wall-clock time but makes every page the page it claims to be.
   */
  let browserWork: Promise<unknown> = Promise.resolve();
  function serialize<T>(work: () => Promise<T>): Promise<T> {
    const next = browserWork.then(work, work);
    browserWork = next.then(
      () => undefined,
      () => undefined
    );
    return next;
  }

  return {
    async close() {
      await browserWork;
      if (!shared) return;
      const { id } = shared;
      shared = null;
      await browsers.close(id).catch(() => undefined);
    },

    visit(input) {
      return serialize(async () => {
        const owner = await tab();
        // A page of its own, in the same session: the visit ends with every write refused,
        // and the tab the crawl reads from must keep working normally.
        const opened = await browsers.open({
          url: "about:blank",
          headless: true,
          timeoutMs: 25_000,
          sessionOf: owner.id,
        });
        try {
          return await runVisit(await visitPage(opened.page, input.allowPrivate === true), input);
        } finally {
          await browsers.close(opened.id).catch(() => undefined);
        }
      });
    },
    look(input) {
      return serialize(async () => {
        const owner = await tab();
        // The picture goes back to whoever asked: a tab of its own, behind the same network
        // rule as the visit, so a page cannot have an internal address photographed.
        const opened = await browsers.open({
          url: "about:blank",
          headless: true,
          timeoutMs: 25_000,
          sessionOf: owner.id,
        });
        try {
          const page = await visitPage(opened.page, input.allowPrivate === true);
          await page.goto(input.url, input.timeoutMs ?? 12_000);
          const picture = await page.picture();
          return picture === null ? null : { picture, url: opened.page.url || input.url };
        } finally {
          await browsers.close(opened.id).catch(() => undefined);
        }
      });
    },

    render(input) {
      return serialize(async () => {
        const current = await tab();
        const state = await current.page.navigate(input.url, {
          timeoutMs: input.timeoutMs ?? 20_000,
          settle: true,
        });
        await settle(current.page);
        // A single-page app answers before its first screen exists. Without this wait the
        // rendered HTML is the empty shell, and the login detection sees no field on a
        // page that has one.
        // A short ceiling here: this runs once per crawled page, and the content is
        // usually already rendered by the time `settle` returns.
        await settleForContent(current.page, 3_000);
        const raw = (await current.page.evaluateScript(RENDERED_DOM_SCRIPT)) as {
          html?: string;
          url?: string;
        };
        const html = typeof raw.html === "string" ? raw.html : "";
        if (!html) return null;
        return {
          html,
          finalUrl: typeof raw.url === "string" && raw.url ? raw.url : (state.url ?? input.url),
          status: state.status ?? 200,
          basis: "rendered_dom" as const,
        };
      });
    },

    signIn(input) {
      return serialize(async () => {
        const current = await tab();
        await current.page.navigate(input.url, {
          timeoutMs: input.timeoutMs ?? 20_000,
          settle: true,
        });
        // A single-page app answers before its first screen exists. Waiting for the
        // iframes alone returned an empty shell on a site that boots in eight seconds,
        // so the login detection reported "no field" on a page that has one.
        await settle(current.page);
        await settleForContent(current.page);
        const allowPrivate = input.allowPrivate === true;
        /** Each step of the sign-in, for the live view. Never given a credential. */
        const tell = async (stage: "open" | "fill" | "submit" | "landed", masked?: string[]) => {
          if (!input.onStage) return;
          const picture =
            stage === "submit"
              ? undefined
              : await signInPicture(current.page, allowPrivate, masked);
          input.onStage({
            stage,
            url: current.page.url,
            ...(picture === undefined ? {} : { picture }),
          });
        };
        await tell("open");
        const readFields = async () => {
          const found = (await current.page
            .evaluateScript(findFieldsScript(input.emailField, input.passwordField))
            .catch(() => null)) as { user?: boolean; password?: boolean } | null;
          return {
            user: found?.user ? { selector: USER_FIELD } : undefined,
            password: found?.password ? { selector: PASSWORD_FIELD } : undefined,
          };
        };
        /** Read again until there is a field, or the time is up: forms are often drawn late. */
        const waitForFields = async (ceilingMs: number, needed: "any" | "password" = "any") => {
          const limit = Date.now() + ceilingMs;
          let fields = await readFields();
          while (!fields.password && !(needed === "any" && fields.user) && Date.now() < limit) {
            await delay(POLL_MS);
            fields = await readFields();
          }
          return fields;
        };
        const looksLikeLogin = LOGIN_PATH.test(new URL(current.page.url).pathname);
        let { user, password } = await waitForFields(looksLikeLogin ? MAX_SETTLE_MS : 1_500);
        // An audit can sign in more than once (a site audit then a page scan). Only a sign-in
        // this very session has proved counts: a storage key called "session" does not, plenty
        // of sites write one for every anonymous visitor.
        if (!password && !user && provedOrigin === new URL(current.page.url).origin) {
          return { ok: true, landedOn: current.page.url, cookie: provedCookie, reason: null };
        }
        if (!password && !user) {
          // Many sites open on a welcome screen and only render the form after a
          // "Sign in" control. Click it before declaring that the page has no form.
          // The control that opens the form is not always called "Se connecter": a site
          // can say "Mon compte", "Espace membre", "Accéder", or show only an icon with an
          // accessible name. The match is anchored so "Se connecter avec Google" is not
          // preferred over the plain one.
          const snapshot = (await current.page.snapshot({ maxElements: 200 })) as {
            elements?: { selector: string; name: string; role: string }[];
          };
          const controls = (snapshot.elements ?? []).filter(
            (element) =>
              (element.role === "button" || element.role === "link") &&
              !PROVIDER.test(element.name) &&
              /^(se connecter|s'identifier|s identifier|sign in|signin|log in|login|connexion|connecter|mon compte|my account|espace membre|espace client|acc[e\u00e9]der|iniciar sesi[o\u00f3]n|entrar|anmelden|accedi|continuer)(?![a-z\u00e0-\u00ff])/i.test(
                element.name.trim()
              )
          );
          const trigger = controls[0];
          if (trigger) {
            await current.page.click({ selector: trigger.selector });
            await delay(800);
            await settle(current.page);
            ({ user, password } = await waitForFields(MAX_SETTLE_MS));
          }
        }
        const typeInto = (selector: string, value: string) =>
          current.page.evaluateScript(buildSetValueExpression({ selector, value }));
        // Address first, password on the next screen: what most large providers do.
        if (user && !password) {
          await typeInto(user.selector, input.email);
          await tell("fill", [user.selector]);
          if (await current.page.evaluateScript(pressSubmitScript(user.selector))) {
            ({ password } = await waitForFields(MAX_SETTLE_MS, "password"));
            user = undefined;
          }
        }
        if (!password) {
          return {
            ok: false,
            landedOn: current.page.url,
            cookie: null,
            reason: "no email/password field in the rendered form",
          };
        }
        const formUrl = current.page.url;
        const before = await traces(current.page);
        if (user) await typeInto(user.selector, input.email);
        await typeInto(password.selector, input.password);
        await tell("fill", [...(user ? [user.selector] : []), password.selector]);
        const submitted = await current.page.evaluateScript(pressSubmitScript(password.selector));
        if (!submitted) {
          return {
            ok: false,
            landedOn: current.page.url,
            cookie: null,
            reason: "no submit button in the rendered form",
          };
        }
        await tell("submit");
        // Supabase and similar providers exchange the password over the network before they
        // write the session: wait for the form to go, then for what proves the session.
        const deadline = Date.now() + 15_000;
        let verdict = judge(before, await traces(current.page), formUrl);
        while (verdict === "waiting" && Date.now() < deadline) {
          await delay(500);
          verdict = judge(before, await traces(current.page), formUrl);
        }
        // A form can disappear for an instant between two screens: ask once more.
        if (verdict === "signed_in") {
          await settle(current.page);
          await settleForContent(current.page, 3_000);
          const again = judge(before, await traces(current.page), formUrl);
          if (again !== "waiting") verdict = again;
        }
        const landedOn = current.page.url;
        const cookies = await current.page.cookies().catch(() => []);
        const cookie = cookies
          .filter((item) => !ANALYTICS_COOKIE.test(item.name))
          .map((item) => `${item.name}=${item.value}`)
          .join("; ");
        const ok = verdict === "signed_in";
        const after = { hasPassword: (await traces(current.page))?.hasPassword === true };
        if (ok) {
          provedOrigin = new URL(landedOn).origin;
          provedCookie = cookie || null;
        }
        if (ok) await tell("landed");
        return {
          ok,
          landedOn,
          cookie: cookie || null,
          reason: ok
            ? null
            : verdict === "second_factor"
              ? "the site asks for a second factor (a code): sign-in cannot continue without you"
              : after.hasPassword
                ? "the page still shows a password form after submitting: credentials refused or JavaScript auth did not complete"
                : "no proof of a session: no cookie, no auth storage and the login page did not change",
        };
      });
    },

    /**
     * Open every in-app screen and return its rendered document.
     *
     * Only controls that declare their destination (`data-go`, `data-screen`, `data-route`)
     * are followed: guessing from visible text would click "Supprimer". Destructive names
     * are refused, the session controls are left alone, and the list is capped so a page
     * with a thousand buttons cannot turn one audit into a crawl.
     */
    explore(input) {
      return serialize(async () => {
        const current = await tab();
        await current.page.navigate(input.url, {
          timeoutMs: input.timeoutMs ?? 20_000,
          settle: true,
        });
        await settle(current.page);
        const names = (await current.page.evaluateScript(`(() => {
        const seen = new Set();
        const out = [];
        for (const el of document.querySelectorAll('[data-go],[data-screen],[data-route]')) {
          const name = el.getAttribute('data-go') || el.getAttribute('data-screen') || el.getAttribute('data-route');
          if (!name || seen.has(name)) continue;
          if (/logout|log-out|deconnexion|delete|supprimer|remove|destroy/i.test(name)) continue;
          if (el.closest('#auth')) continue;
          seen.add(name);
          out.push(name);
        }
        return out.slice(0, 10);
      })()`)) as string[];
        const screens: { name: string; url: string; html: string; status: number }[] = [];
        for (const name of names ?? []) {
          const opened = await current.page.evaluateScript(`(() => {
          const name = ${JSON.stringify(name)};
          const el = [...document.querySelectorAll('[data-go],[data-screen],[data-route]')]
            .find((node) => (node.getAttribute('data-go') || node.getAttribute('data-screen') || node.getAttribute('data-route')) === name);
          if (!el) return false;
          el.click();
          return true;
        })()`);
          if (!opened) continue;
          await delay(900);
          const raw = (await current.page.evaluateScript(RENDERED_DOM_SCRIPT)) as {
            html?: string;
            url?: string;
          };
          const html = typeof raw.html === "string" ? raw.html : "";
          if (!html) continue;
          const base = typeof raw.url === "string" && raw.url ? raw.url : input.url;
          screens.push({
            name,
            url: `${base.split("#")[0]}#screen=${encodeURIComponent(name)}`,
            html,
            status: 200,
          });
        }
        return screens;
      });
    },
  };
}

/** The gestures of a visit, on this machine's Chromium. */
async function visitPage(page: SharedTab["page"], allowPrivate: boolean): Promise<VisitPage> {
  let readOnly = false;
  let first = true;
  await page.guardRequests(
    (request) =>
      reachable(request.url, allowPrivate) && (!readOnly || /^(GET|HEAD)$/i.test(request.method))
  );
  return {
    async goto(url, timeoutMs) {
      // The scan has just read this page in the same session: without this, the first
      // visit would be timed on files that are already here.
      await page.setCache(!first);
      const state = await page.navigate(url, { timeoutMs, settle: false });
      // A page that polls or keeps a connection open never goes quiet: stop waiting early.
      await page.settle(350, first ? 4_000 : 1_800);
      first = false;
      // `status` is the last response of any kind; the document's own is the one that counts.
      const document = page.network.filter((entry) => entry.type === "Document").at(-1);
      return { status: document?.status || state.status };
    },
    evaluate: (expression) => page.evaluateScript(expression),
    async click(x, y) {
      await page.click({ x, y }, { settle: false });
    },
    async press(key) {
      await page.press(key, { settle: false });
    },
    async type(text) {
      await page.type(undefined, text, { settle: false });
    },
    async wheel(dy) {
      await page.scroll({ dy });
    },
    async viewport(size) {
      await page.setViewport(size);
    },
    async picture() {
      const shot = await page.screenshot({ format: "jpeg", quality: 58 });
      // A picture is for the eye, not for the report: past this size it only costs bandwidth.
      if (shot.data.length > 400_000) return null;
      return `data:${shot.mimeType};base64,${shot.data.toString("base64")}`;
    },
    async readOnly() {
      readOnly = true;
    },
    events: () => ({
      errors: page.pageErrors,
      requests: page.network,
      refused: page.refused.filter((entry) => !/^(GET|HEAD)$/i.test(entry.method)),
    }),
  };
}

/**
 * The renderer injected into the scanner by the local Node server.
 *
 * Used directly it shares one anonymous tab. An audit takes a `session()`: its own cookies and
 * storage, so a sign-in made for one customer is never there for the next.
 */
export const localRenderer: PageRenderer = {
  ...createRenderer(true),
  async session() {
    const release = await takeSlot();
    const own = createRenderer(true);
    return {
      ...own,
      async close() {
        try {
          await own.close();
        } finally {
          release();
        }
      },
    };
  },
};
