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

/** Collect the top document and every same-origin iframe into one HTML string. */
const RENDERED_DOM_SCRIPT = `(() => {
  // outerHTML never includes the doctype (it sits outside the root element), and a page
  // measured without it would be reported as quirks-mode. Rebuild the real document.
  const doctype = document.doctype
    ? '<!DOCTYPE ' + document.doctype.name + (document.doctype.publicId ? ' PUBLIC "' + document.doctype.publicId + '"' : '') + (document.doctype.systemId ? ' "' + document.doctype.systemId + '"' : '') + '>'
    : '';
  const parts = [doctype + document.documentElement.outerHTML];
  for (const frame of Array.from(document.querySelectorAll('iframe'))) {
    try {
      const doc = frame.contentDocument;
      if (doc && doc.documentElement) parts.push(doc.documentElement.outerHTML);
    } catch {
      // A cross-origin frame is not ours to read; the report must not claim it.
    }
  }
  return {
    html: parts.join('\\n'),
    url: location.href,
    readyState: document.readyState,
  };
})()`;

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

function createRenderer(isolated: boolean): PageRenderer & { close(): Promise<void> } {
  let shared: SharedTab | null = null;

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
        const readFields = async () => {
          const snapshot = (await current.page.snapshot({ maxElements: 200 })) as {
            elements?: { selector: string; type?: string; name: string; role: string }[];
          };
          const elements = snapshot.elements ?? [];
          return {
            elements,
            email:
              elements.find((field) => field.type === "email") ??
              elements.find((field) => /email|identifiant|mail/i.test(field.name)),
            password:
              elements.find((field) => field.type === "password") ??
              elements.find((field) => /mot de passe|password/i.test(field.name)),
          };
        };
        let { elements, email, password } = await readFields();
        // An audit can sign in more than once (a site audit then a page scan). The shared
        // tab is already authenticated: there is no form to fill, and demanding one would
        // report a false refusal on every run after the first.
        if (!email || !password) {
          const signedIn = (await current.page.evaluateScript(
            `(() => {
            const text = (document.body ? document.body.innerText : '').slice(0, 4000);
            const out = [];
            try { for (let i = 0; i < localStorage.length; i += 1) out.push(localStorage.key(i) ?? ''); } catch {}
            try { for (let i = 0; i < sessionStorage.length; i += 1) out.push(sessionStorage.key(i) ?? ''); } catch {}
            return {
              ui: /d\u00e9connexion|sign out|logout|mon profil|my profile|dashboard|param\u00e8tres|settings/i.test(text)
                && !/se connecters*[\u2192\u00bb]?|sign ins*[\u2192\u00bb]?/i.test(text),
              storage: out.some((key) => /firebase|auth|token|session|user/i.test(key)),
            };
          })()`
          )) as { ui: boolean; storage: boolean };
          if (signedIn.ui || signedIn.storage) {
            return { ok: true, landedOn: current.page.url, cookie: null, reason: null };
          }
        }
        if (!email || !password) {
          // Many sites open on a welcome screen and only render the form after a
          // "Sign in" control. Click it before declaring that the page has no form.
          // The control that opens the form is not always called "Se connecter": a site
          // can say "Mon compte", "Espace membre", "Accéder", or show only an icon with an
          // accessible name. The list below is the vocabulary actually seen in the wild,
          // and the match is anchored so "Se connecter avec Google" is not preferred over
          // the plain one.
          const trigger = elements.find(
            (element) =>
              (element.role === "button" || element.role === "link") &&
              /^(se connecter|s'identifier|s identifier|sign in|signin|log in|login|connexion|connecter|mon compte|my account|espace membre|espace client|acc[eé]der|continuer)\b/i.test(
                element.name.trim()
              )
          );
          if (trigger) {
            await current.page.click({ selector: trigger.selector });
            await delay(800);
            await settle(current.page);
            await settleForContent(current.page);
            ({ elements, email, password } = await readFields());
          }
        }
        if (!email || !password) {
          return {
            ok: false,
            landedOn: current.page.url,
            cookie: null,
            reason: "no email/password field in the rendered form",
          };
        }
        await current.page.evaluateScript(
          buildSetValueExpression({ selector: email.selector, value: input.email })
        );
        await current.page.evaluateScript(
          buildSetValueExpression({ selector: password.selector, value: input.password })
        );
        // Submit inside the form that owns the password field. A welcome screen can
        // keep its own "Sign in" button in the DOM; clicking that one again would
        // re-render the form instead of submitting it.
        const submitted = await current.page.evaluateScript(`(() => {
        const password = document.querySelector(${JSON.stringify(password.selector)});
        if (!password) return false;
        const form = password.closest("form");
        const scope = form ?? document;
        const buttons = [...scope.querySelectorAll("button, input[type=submit], [role=button]")];
        const button =
          buttons.find((candidate) =>
            /se connecter|sign in|log in|login|connexion|continue/i.test(
              (candidate.textContent || "") + " " + (candidate.getAttribute("value") || "")
            )
          ) ?? buttons[0];
        if (button instanceof HTMLElement) {
          button.click();
          return true;
        }
        if (form) {
          form.requestSubmit();
          return true;
        }
        return false;
      })()`);
        if (!submitted) {
          return {
            ok: false,
            landedOn: current.page.url,
            cookie: null,
            reason: "no submit button in the rendered form",
          };
        }
        const readAfter = async () =>
          (await current.page.evaluateScript(
            `(() => ({
        hasPassword: (() => {
          const field = document.querySelector('input[type=password]');
          if (!field) return false;
          const style = getComputedStyle(field);
          return style.display !== 'none' && style.visibility !== 'hidden' && field.getClientRects().length > 0;
        })(),
        text: (document.body ? document.body.innerText : '').slice(0, 4000),
        storage: (() => {
          const out = [];
          try { for (let i = 0; i < localStorage.length; i += 1) out.push(localStorage.key(i) ?? ''); } catch {}
          try { for (let i = 0; i < sessionStorage.length; i += 1) out.push(sessionStorage.key(i) ?? ''); } catch {}
          return out;
        })(),
      }))()`
          )) as { hasPassword: boolean; text: string; storage: string[] };
        // Supabase and similar providers exchange the password over the network before
        // they write the session. Three seconds was enough for a local fixture and not
        // for a real CDN round-trip, so wait for the form to actually disappear.
        let after = await readAfter();
        const deadline = Date.now() + 15_000;
        while (after.hasPassword && Date.now() < deadline) {
          await delay(750);
          after = await readAfter();
        }
        const landedOn = current.page.url;
        const cookies = await current.page.cookies().catch(() => []);
        const cookie = cookies
          .filter((item) => !/^_ga|^_gid|^_fbp/i.test(item.name))
          .map((item) => `${item.name}=${item.value}`)
          .join("; ");
        // Firebase and other JavaScript auth providers keep the session in browser storage,
        // not in an HTTP cookie. A cookie is one proof among three, not a requirement: a
        // password form that disappeared, a dashboard that appeared, or an auth token in
        // storage each proves the visitor is signed in.
        const leftLogin = !/\/login|\/signin|\/connexion/i.test(new URL(landedOn).pathname);
        const signedInUi =
          /d\u00e9connexion|sign out|logout|mon profil|my profile|dashboard|param\u00e8tres|settings/i.test(
            after.text
          ) && !/se connecter\s*[\u2192\u00bb]?|sign in\s*[\u2192\u00bb]?/i.test(after.text);
        const authStorage = after.storage.some((key) =>
          /firebase|auth|token|session|user/i.test(key)
        );
        // Staying on the same URL after submitting proves nothing: an SPA can dismiss its
        // modal whether the credentials worked or not. Require a real change: a different
        // page, a signed-in interface, auth storage, or a session cookie.
        const ok =
          !after.hasPassword && (leftLogin || signedInUi || authStorage || cookies.length > 0);
        return {
          ok,
          landedOn,
          cookie: cookie || null,
          reason: ok
            ? null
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
