/**
 * The visit: what a person does on a page, done by a browser and measured.
 *
 * The page scan reads a document. Nobody uses a document: people scroll, tab through
 * fields, open the menu on a phone, type their name, press the button that should take
 * them somewhere. This module does exactly that on a real page, one gesture at a time,
 * and each module of the product gets the questions that only a gesture can answer.
 *
 * The rules:
 *
 *   - **Nothing is sent.** From the first gesture on, every request that is not a read
 *     (`GET`/`HEAD`) is refused by the browser itself, not by our good intentions. A
 *     control that tries to send something is reported as stopped, never as working.
 *   - **No dangerous control is pressed.** Signing out, deleting, cancelling are refused by
 *     name and by address, whoever asked for them, a model included.
 *   - **A gesture that could not be made is `SKIPPED`**, with the reason. Never `PASS`.
 *   - **A plan is a proposal.** A model may suggest which controls to try; it picks from the
 *     list the browser saw, and the verdict is always the browser's measurement.
 */
import type { ScanFinding, ScanModule, ScanStatus } from "./page-scan.js";

export interface VisitRequest {
  url: string;
  method: string;
  type: string;
  status: number;
  failed?: boolean;
}

/** The gestures a visit needs. Implemented over CDP locally and over Puppeteer on the Worker. */
export interface VisitPage {
  goto(url: string, timeoutMs: number): Promise<{ status: number | null }>;
  evaluate(expression: string): Promise<unknown>;
  click(x: number, y: number): Promise<void>;
  press(key: string): Promise<void>;
  type(text: string): Promise<void>;
  wheel(deltaY: number): Promise<void>;
  viewport(size: { width: number; height: number; mobile: boolean }): Promise<void>;
  /** A small JPEG as a data URL, or null when the engine cannot take one. */
  picture(): Promise<string | null>;
  /** From now on, refuse every request that is not a read. */
  readOnly(): Promise<void>;
  /** What happened since the last navigation (requests) or since the start (the rest). */
  events(): {
    errors: { message: string; source?: string }[];
    requests: VisitRequest[];
    /** Writes the browser refused, in order. */
    refused: { method: string; url: string }[];
  };
}

export interface VisitControl {
  index: number;
  text: string;
  /** Absolute address for a link, null for a button. */
  href: string | null;
  role: "link" | "button";
}

export type JourneyModule = "flow" | "exit" | "world";

export interface VisitJourney {
  /** Index of a control in the list the browser read. */
  control: number;
  module: JourneyModule;
  /** Why a person would press it. */
  goal: { fr: string; en: string };
}

export interface VisitPlan {
  journeys: VisitJourney[];
  /** Who chose: a model, or the built-in reading of the labels. */
  by: "ai" | "rules";
}

export interface VisitStep {
  id: string;
  module: ScanModule | null;
  status: "running" | "done" | "failed";
  label: { fr: string; en: string };
  detail?: { fr: string; en: string };
}

export interface VisitReport {
  ran: boolean;
  /** Why the visit did not run, or stopped early. */
  reason?: string;
  plannedBy: "ai" | "rules" | null;
  steps: VisitStep[];
  durationMs: number;
}

export interface VisitInput {
  url: string;
  modules: ReadonlySet<ScanModule>;
  timeoutMs?: number;
  /** Total time the visit may take. Whatever is left is reported as not done. */
  budgetMs?: number;
  /** Propose journeys from the controls the browser saw. A failure falls back to the rules. */
  plan?: (input: {
    url: string;
    title: string;
    controls: VisitControl[];
    modules: JourneyModule[];
  }) => Promise<VisitJourney[] | null>;
  onStep?: (step: VisitStep) => void | Promise<void>;
  onView?: (view: { picture: string; url: string; device: "desktop" | "phone" }) => void;
}

const JOURNEY_MODULES: readonly JourneyModule[] = ["flow", "exit", "world"];
const MAX_JOURNEYS = 5;

/** Labels and addresses that are never pressed, whoever proposes them. */
const UNSAFE =
  /log.?out|sign.?out|d[ée]connexion|d[ée]connecter|delete|supprimer|remove|retirer|destroy|effacer|unsubscribe|d[ée]sinscri|d[ée]sabonn|r[ée]sili|cancel|annuler|\breset\b|r[ée]initialiser/i;

const RULES: { module: JourneyModule; match: RegExp; goal: { fr: string; en: string } }[] = [
  {
    module: "flow",
    match:
      /acheter|ajouter au panier|panier|commander|buy|add to cart|\bcart\b|checkout|order now|shop|boutique/i,
    goal: { fr: "Commencer un achat", en: "Start a purchase" },
  },
  {
    module: "flow",
    match: /tarif|prix|pricing|price|plans?\b|offres?\b|abonnement/i,
    goal: { fr: "Connaître le prix", en: "Find the price" },
  },
  {
    module: "flow",
    match:
      /essayer|commencer|d[ée]marrer|s.inscrire|inscription|cr[ée]er (un|mon) compte|r[ée]server|sign.?up|get started|start|try|register|book/i,
    goal: { fr: "S'inscrire ou commencer", en: "Sign up or start" },
  },
  {
    module: "exit",
    match: /export|t[ée]l[ée]charger|download/i,
    goal: { fr: "Récupérer ses données", en: "Get one's data back" },
  },
  {
    module: "exit",
    match: /confidentialit|vie priv[ée]e|donn[ée]es personnelles|privacy|rgpd|gdpr/i,
    goal: {
      fr: "Savoir ce que deviennent ses données",
      en: "Find out what happens to one's data",
    },
  },
  {
    module: "exit",
    match: /contact|aide|support|help/i,
    goal: { fr: "Joindre quelqu'un", en: "Reach someone" },
  },
  {
    module: "world",
    match:
      /^(fr|en|es|de|pt|ar|it)$|\b(fran[çc]ais|english|espa[ñn]ol|deutsch|portugu[êe]s|italiano)\b|العربية|中文|日本語/i,
    goal: { fr: "Changer de langue", en: "Change the language" },
  },
];

/** Built-in choice: one control per intent, the first a person would meet. */
export function rulesPlan(
  controls: readonly VisitControl[],
  modules: readonly JourneyModule[]
): VisitJourney[] {
  const taken = new Set<number>();
  const out: VisitJourney[] = [];
  for (const rule of RULES) {
    if (!modules.includes(rule.module)) continue;
    const found = controls.find(
      (control) =>
        !taken.has(control.index) &&
        pressable(control) &&
        isShortLabel(control.text) &&
        rule.match.test(control.text)
    );
    if (!found) continue;
    taken.add(found.index);
    out.push({ control: found.index, module: rule.module, goal: rule.goal });
  }
  return out.slice(0, MAX_JOURNEYS);
}

/** A button says what it does in a few words; a headline that contains "help" is a headline. */
const isShortLabel = (text: string) => text.length <= 40 && text.split(" ").length <= 5;

/** Whether the visit may press this control at all. */
export function pressable(control: VisitControl): boolean {
  if (control.text.length === 0 || UNSAFE.test(control.text)) return false;
  if (control.href === null) return true;
  try {
    const url = new URL(control.href);
    return /^https?:$/.test(url.protocol) && !UNSAFE.test(`${url.pathname}${url.search}`);
  } catch {
    return false;
  }
}

/**
 * Keep what a plan is allowed to ask for.
 *
 * A model's answer is text from outside: the control must be one the browser saw, the
 * module one the person asked for, the control safe. Everything else is dropped silently,
 * because an invalid proposal is not a finding about the site.
 */
export function acceptPlan(
  proposal: unknown,
  controls: readonly VisitControl[],
  modules: readonly JourneyModule[]
): VisitJourney[] {
  if (!Array.isArray(proposal)) return [];
  const taken = new Set<number>();
  const out: VisitJourney[] = [];
  const line = (value: unknown) =>
    typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, 90) : "";
  for (const raw of proposal) {
    const item = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
    const control = controls.find((entry) => entry.index === item.control);
    const module = modules.find((entry) => entry === item.module);
    const goal = (item.goal && typeof item.goal === "object" ? item.goal : {}) as Record<
      string,
      unknown
    >;
    const fr = line(goal.fr) || line(goal.en);
    const en = line(goal.en) || line(goal.fr);
    if (!control || !module || !fr || taken.has(control.index) || !pressable(control)) continue;
    taken.add(control.index);
    out.push({ control: control.index, module, goal: { fr, en } });
    if (out.length === MAX_JOURNEYS) break;
  }
  return out;
}

// ---------------------------------------------------------------- scripts run in the page

const VISIBLE = `const visible = (el) => {
  const r = el.getBoundingClientRect(); const s = getComputedStyle(el);
  return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && Number(s.opacity) > 0.05;
};
const label = (el) => String(el.getAttribute('aria-label') || el.innerText || el.getAttribute('title') || el.value || (el.querySelector('img') ? el.querySelector('img').alt : '') || '').replace(/\\s+/g, ' ').trim().slice(0, 80);
const CONTROLS = 'a[href],button,[role="button"],input[type=submit],input[type=button]';
const role = (el) => el.tagName === 'A' ? 'link' : 'button';`;

const READ_CONTROLS = `(() => { ${VISIBLE}
  const seen = new Set(); const out = [];
  for (const el of document.querySelectorAll(CONTROLS)) {
    if (!visible(el) || el.disabled) continue;
    const text = label(el); const href = el.tagName === 'A' ? el.href : null;
    const key = text + '|' + href;
    if (!text || seen.has(key)) continue;
    seen.add(key);
    out.push({ index: out.length, text, href, role: role(el) });
    if (out.length === 80) break;
  }
  return { title: document.title.slice(0, 160), controls: out };
})()`;

/** A popup would be a page without our safeguards: keep every journey in this tab. */
const STAY_HERE = `(() => {
  window.open = (url) => { if (url) location.href = url; return null; };
  for (const el of document.querySelectorAll('[target]')) el.removeAttribute('target');
})()`;

const SIGNATURE = `(() => {
  const text = document.body ? document.body.innerText : '';
  return {
    url: location.href, title: document.title, length: text.length, head: text.slice(0, 400), tail: text.slice(-400),
    lang: document.documentElement.lang || '',
    open: document.querySelectorAll('dialog[open],[role="dialog"],[aria-expanded="true"],[aria-selected="true"],details[open]').length,
    y: Math.round(scrollY), ready: document.readyState
  };
})()`;

interface Signature {
  url: string;
  title: string;
  length: number;
  head: string;
  tail: string;
  lang: string;
  open: number;
  y: number;
  ready: string;
}

const aim = (control: VisitControl) => `(() => { ${VISIBLE}
  const wanted = ${JSON.stringify({ text: control.text, href: control.href })};
  const el = [...document.querySelectorAll(CONTROLS)].find((node) =>
    visible(node) && label(node) === wanted.text && (node.tagName === 'A' ? node.href : null) === wanted.href);
  if (!el) return null;
  el.scrollIntoView({ block: 'center', behavior: 'instant' });
  const r = el.getBoundingClientRect();
  const x = Math.round(r.left + r.width / 2), y = Math.round(r.top + r.height / 2);
  const top = document.elementFromPoint(x, y);
  const covered = !!top && top !== el && !el.contains(top) && !top.contains(el);
  return { x, y, covered, by: covered ? (top.id || String(top.className).slice(0, 40) || top.tagName.toLowerCase()) : '' };
})()`;

const COOKIE_BUTTON = `(() => { ${VISIBLE}
  const buttons = [...document.querySelectorAll('button,[role="button"],a')].filter(visible);
  const find = (re) => buttons.find((el) => re.test(label(el)));
  const el = find(/^(tout )?refuser|^continuer sans accepter|^reject|^decline|^refuse|necessary only|only necessary|essentiels? uniquement/i);
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2), text: label(el) };
})()`;

const IMAGES = `(() => {
  const all = [...document.images].filter((img) => img.currentSrc || img.src);
  const broken = all.filter((img) => img.complete && img.naturalWidth === 0);
  return { total: all.length, broken: broken.length, names: broken.slice(0, 3).map((img) => (img.currentSrc || img.src).split('?')[0].split('/').pop().slice(0, 60)) };
})()`;

const SPEED = `new Promise((resolve) => {
  let lcp = 0, cls = 0;
  try { new PerformanceObserver((list) => { for (const e of list.getEntries()) lcp = Math.max(lcp, e.startTime); }).observe({ type: 'largest-contentful-paint', buffered: true }); } catch {}
  try { new PerformanceObserver((list) => { for (const e of list.getEntries()) if (!e.hadRecentInput) cls += e.value; }).observe({ type: 'layout-shift', buffered: true }); } catch {}
  setTimeout(() => resolve({ lcp: Math.round(lcp), cls: Math.round(cls * 1000) / 1000 }), 300);
})`;

const STORAGE = `(() => {
  const token = /^"?eyJ[\\w-]+\\.[\\w-]+\\./; const names = [];
  for (const [kind, store] of [['localStorage', () => localStorage], ['sessionStorage', () => sessionStorage]]) {
    try { const s = store(); for (let i = 0; i < s.length; i += 1) { const k = s.key(i); if (token.test(s.getItem(k) || '')) names.push(kind + ':' + String(k).slice(0, 40)); } } catch {}
  }
  try { for (const part of document.cookie.split(';')) { const k = part.split('=')[0].trim(); if (/sess|token|auth|(^|[._-])sid($|[._-])|jwt/i.test(k) && !/csrf|xsrf/i.test(k)) names.push('cookie:' + k.slice(0, 40)); } } catch {}
  return names.slice(0, 5);
})()`;

const FOCUSABLE = `(() => { ${VISIBLE}
  document.activeElement && document.activeElement.blur && document.activeElement.blur();
  scrollTo(0, 0);
  return [...document.querySelectorAll('a[href],button,input:not([type=hidden]),select,textarea,[tabindex]')].filter((el) => visible(el) && !el.disabled && el.tabIndex >= 0).length;
})()`;

/** Focused look against resting look: a change the eye can catch, or none. */
const FOCUS = `(() => {
  const el = document.activeElement;
  if (!el || el === document.body || el === document.documentElement) return null;
  const look = (node) => { const s = getComputedStyle(node); return [s.outlineStyle === 'none' || s.outlineWidth === '0px' ? '' : s.outlineStyle + s.outlineWidth + s.outlineColor, s.boxShadow, s.borderColor, s.borderWidth, s.backgroundColor, s.color, s.textDecorationLine].join('|'); };
  const chain = (node) => [node, node.parentElement].filter(Boolean).map(look).join('/');
  const focused = chain(el);
  window.__visitIds = window.__visitIds || new WeakMap();
  window.__visitNext = window.__visitNext || 1;
  if (!window.__visitIds.has(el)) window.__visitIds.set(el, window.__visitNext++);
  const transition = el.style.transition; el.style.transition = 'none';
  el.blur(); const resting = chain(el); el.focus({ preventScroll: true });
  el.style.transition = transition;
  return { id: window.__visitIds.get(el), visible: focused !== resting, name: String(el.getAttribute('aria-label') || el.innerText || el.name || el.tagName).replace(/\\s+/g, ' ').trim().slice(0, 40) };
})()`;

const PHONE = `(() => { ${VISIBLE}
  // innerWidth grows with the overflow on a phone; the layout width does not.
  const width = document.documentElement.scrollWidth; const view = document.documentElement.clientWidth;
  const wide = [];
  if (width > view + 2) for (const el of document.querySelectorAll('body *')) {
    const r = el.getBoundingClientRect();
    if (r.right > view + 2 && r.width > 0) { let p = el.parentElement, scrolls = false; while (p && p !== document.body) { if (/auto|scroll|hidden/.test(getComputedStyle(p).overflowX)) { scrolls = true; break; } p = p.parentElement; }
      if (!scrolls) wide.push(el.tagName.toLowerCase() + (el.id ? '#' + el.id : el.classList[0] ? '.' + el.classList[0] : '')); }
    if (wide.length === 3) break;
  }
  const small = [...document.querySelectorAll('button,[role="button"],input:not([type=hidden]),select,nav a')].filter((el) => { if (!visible(el)) return false; const r = el.getBoundingClientRect(); return r.width < 24 || r.height < 24; });
  return { width, view, wide: [...new Set(wide)], small: small.length };
})()`;

const MENU = `(() => { ${VISIBLE}
  const links = () => [...document.querySelectorAll('a[href]')].filter((el) => { if (!visible(el)) return false; const r = el.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth; }).length;
  const el = [...document.querySelectorAll('button,[role="button"],summary,a[href="#"]')].filter(visible).find((node) => {
    const r = node.getBoundingClientRect(); if (r.top > 160) return false;
    const name = (node.getAttribute('aria-label') || '') + ' ' + (node.innerText || '') + ' ' + (node.getAttribute('aria-controls') || '') + ' ' + node.className + ' ' + node.id;
    return /menu|navigation|hamburger|burger|navbar-toggle/i.test(name);
  });
  if (!el) return { found: false, links: links() };
  const r = el.getBoundingClientRect();
  return { found: true, x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2), links: links() };
})()`;

const TEXT_FIELD = `(() => { ${VISIBLE}
  const el = [...document.querySelectorAll('input,textarea')].find((node) => visible(node) && !node.disabled && !node.readOnly
    && (node.tagName === 'TEXTAREA' || /^(text|search|)$/.test(node.getAttribute('type') || ''))
    && !/card|cvc|cvv|iban|zip|postal|phone|tel|code|otp|url|captcha|user/i.test((node.name || '') + (node.id || '') + (node.autocomplete || '')));
  if (!el) return null;
  el.scrollIntoView({ block: 'center', behavior: 'instant' });
  window.__visitField = el; el.value = '';
  const r = el.getBoundingClientRect();
  return { x: Math.round(r.left + Math.min(r.width / 2, 60)), y: Math.round(r.top + r.height / 2), name: String(el.getAttribute('aria-label') || (el.labels && el.labels[0] ? el.labels[0].innerText : '') || el.placeholder || el.name || 'texte').replace(/\\s+/g, ' ').trim().slice(0, 40) };
})()`;
const FIELD_VALUE = "window.__visitField ? String(window.__visitField.value) : null";
const CLEAR_FIELD =
  "(() => { if (window.__visitField) { window.__visitField.value = ''; window.__visitField.blur(); } })()";

const SELECTION = `(() => {
  const text = document.body ? document.body.innerText.trim().length : 0;
  const root = document.querySelector('main') || document.body;
  const selection = getSelection(); selection.removeAllRanges(); selection.selectAllChildren(root);
  const event = new ClipboardEvent('copy', { bubbles: true, cancelable: true, clipboardData: new DataTransfer() });
  const refused = !root.dispatchEvent(event) && !(event.clipboardData && event.clipboardData.getData('text/plain'));
  const selected = selection.toString().trim().length; selection.removeAllRanges();
  const s = getComputedStyle(root);
  return { text: Math.min(text, (root.innerText || '').trim().length), selected: (s.userSelect || s.webkitUserSelect) === 'none' ? 0 : selected, refused };
})()`;

/** Four writing systems, accents and a right-to-left name: what real customers type. */
const WORLD_NAME = "Zoë Nguyễn 王小明 محمد";

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const clip = (text: string, max = 60) => (text.length <= max ? text : `${text.slice(0, max - 1)}…`);

type Outcome =
  | { kind: "moved" | "opened" | "broken"; where: string; status?: number }
  | { kind: "dead" | "stopped" | "missing" }
  | { kind: "covered"; by: string };

/** Walk the page like a person. Never throws: a failure is part of the report. */
export async function runVisit(
  page: VisitPage,
  input: VisitInput
): Promise<{ report: VisitReport; findings: ScanFinding[] }> {
  const started = Date.now();
  const deadline = started + (input.budgetMs ?? 75_000);
  const timeoutMs = input.timeoutMs ?? 20_000;
  const findings: ScanFinding[] = [];
  const steps: VisitStep[] = [];
  let plannedBy: VisitReport["plannedBy"] = null;
  let reason: string | undefined;

  const wants = (module: ScanModule) => input.modules.has(module);
  const add = (module: ScanModule, id: string, status: ScanStatus, observed: string, why: string) =>
    findings.push({ module, id, status, observed, why });
  const tell = async (step: VisitStep) => {
    const at = steps.findIndex((entry) => entry.id === step.id);
    if (at === -1) steps.push(step);
    else steps[at] = step;
    await input.onStep?.(step);
  };
  const show = async (device: "desktop" | "phone", url: string) => {
    if (!input.onView) return;
    const picture = await page.picture().catch(() => null);
    if (picture) input.onView({ picture, url, device });
  };
  const run = async <T>(expression: string) => (await page.evaluate(expression)) as T;

  /** One gesture: announced, made, concluded. Its failure never stops the others. */
  const gesture = async (
    id: string,
    module: ScanModule | null,
    label: VisitStep["label"],
    work: () => Promise<VisitStep["detail"] | undefined>
  ): Promise<boolean> => {
    if (Date.now() > deadline) {
      reason ??= "time budget reached";
      return false;
    }
    await tell({ id, module, label, status: "running" });
    try {
      const detail = await work();
      await tell({ id, module, label, status: "done", ...(detail ? { detail } : {}) });
      return true;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      await tell({
        id,
        module,
        label,
        status: "failed",
        detail: {
          fr: `geste impossible : ${clip(message, 120)}`,
          en: `could not be done: ${clip(message, 120)}`,
        },
      });
      return false;
    }
  };

  const reopen = async () => {
    await page.goto(input.url, timeoutMs);
    await page.evaluate(STAY_HERE);
  };

  // ------------------------------------------------------------------ arriving
  const opened = await gesture(
    "visit:open",
    null,
    { fr: "Ouvre la page comme un visiteur", en: "Opens the page like a visitor" },
    async () => {
      await page.viewport({ width: 1280, height: 800, mobile: false });
      const { status } = await page.goto(input.url, timeoutMs);
      await show("desktop", input.url);
      return status === null ? undefined : { fr: `HTTP ${status}`, en: `HTTP ${status}` };
    }
  );
  if (!opened) {
    const why = steps[0]?.detail?.en ?? "the browser could not open the page";
    return {
      report: {
        ran: false,
        reason: reason ?? why,
        plannedBy,
        steps,
        durationMs: Date.now() - started,
      },
      findings,
    };
  }

  // Speed is read before any gesture: scrolling would change what "largest" means.
  const speed = wants("clean")
    ? await run<{ lcp: number; cls: number }>(SPEED).catch(() => null)
    : null;

  await gesture(
    "visit:scroll",
    "clean",
    {
      fr: "Fait défiler la page jusqu'en bas",
      en: "Scrolls the page to the bottom",
    },
    async () => {
      for (let turn = 0; turn < 8; turn += 1) {
        await page.wheel(720);
        await wait(180);
        const end = await run<boolean>(
          "innerHeight + scrollY >= document.documentElement.scrollHeight - 4"
        );
        if (end) break;
      }
      await wait(500);
      if (!wants("clean")) return undefined;
      const images = await run<{ total: number; broken: number; names: string[] }>(IMAGES);
      add(
        "clean",
        "visit_images",
        images.total === 0 ? "SKIPPED" : images.broken > 0 ? "FAIL" : "PASS",
        images.total === 0
          ? "no image on the page"
          : images.broken > 0
            ? `${images.broken} of ${images.total} images do not display: ${images.names.join(", ")}`
            : `${images.total} images displayed after a full scroll`,
        "An image that fails to load leaves a hole exactly where the page wanted to convince."
      );
      return {
        fr: `${images.total} image(s) vues, ${images.broken} absente(s)`,
        en: `${images.total} image(s) seen, ${images.broken} missing`,
      };
    }
  );

  // What the page did on its own, before any safeguard could be mistaken for its failure.
  const arrival = page.events();
  const origin = new URL(input.url).origin;
  if (wants("clean")) {
    const own = arrival.requests.filter(
      (entry) =>
        entry.url.startsWith(origin) &&
        (entry.status >= 400 || (entry.failed && entry.status === 0))
    );
    add(
      "clean",
      "visit_errors",
      arrival.errors.length > 0 ? "FAIL" : own.length > 0 ? "WARN" : "PASS",
      arrival.errors.length > 0
        ? `${arrival.errors.length} JavaScript errors: ${clip(arrival.errors[0]?.message ?? "", 110)}`
        : own.length > 0
          ? `${own.length} of the page's own files do not load: ${clip(new URL(own[0]?.url ?? origin).pathname, 80)}`
          : "no JavaScript error during the visit",
      "An uncaught error stops the script that raised it: the button it was wiring stays dead."
    );
    if (speed && speed.lcp > 0) {
      const status: ScanStatus =
        speed.lcp > 4_000 || speed.cls > 0.25
          ? "FAIL"
          : speed.lcp > 2_500 || speed.cls > 0.1
            ? "WARN"
            : "PASS";
      add(
        "clean",
        "visit_speed",
        status,
        `main content shown after ${speed.lcp} ms, layout shift ${speed.cls}`,
        "Measured once, from PROOFCORE's server: a phone on a slow network waits longer."
      );
    }
  }
  if (wants("fail")) {
    const secure = input.url.startsWith("https:");
    const hosts = new Set<string>();
    let clear = 0;
    for (const entry of arrival.requests) {
      try {
        const url = new URL(entry.url);
        if (!/^https?:$/.test(url.protocol)) continue;
        if (url.origin !== origin) hosts.add(url.hostname);
        if (secure && url.protocol === "http:") clear += 1;
      } catch {
        // Not an address the report could name.
      }
    }
    add(
      "fail",
      "visit_requests",
      clear > 0 ? "FAIL" : "PASS",
      clear > 0
        ? `${clear} requests left without encryption`
        : `${hosts.size} other hosts contacted, none without encryption`,
      "Only a browser sees every request a page makes: scripts load scripts that the HTML never names."
    );
    const kept = await run<string[]>(STORAGE).catch(() => null);
    if (kept !== null) {
      add(
        "fail",
        "visit_storage",
        kept.length > 0 ? "WARN" : "PASS",
        kept.length > 0
          ? `session secrets readable by any script: ${kept.join(", ")}`
          : "no session secret readable by scripts for an anonymous visitor",
        "A token that scripts can read is a token that one injected script can steal."
      );
    }
  }

  // From here on the browser refuses every write, whatever the page tries.
  await page.readOnly();

  await gesture(
    "visit:cookies",
    null,
    {
      fr: "Cherche un bandeau de cookies et le refuse",
      en: "Looks for a cookie banner and refuses",
    },
    async () => {
      const banner = await run<{ x: number; y: number; text: string } | null>(COOKIE_BUTTON);
      if (!banner) return { fr: "aucun bandeau à refuser", en: "no banner to refuse" };
      await page.click(banner.x, banner.y);
      await wait(500);
      return { fr: `«\u00a0${clip(banner.text, 40)}\u00a0»`, en: `"${clip(banner.text, 40)}"` };
    }
  );

  const scene = await run<{ title: string; controls: VisitControl[] }>(READ_CONTROLS).catch(() => ({
    title: "",
    controls: [] as VisitControl[],
  }));

  if (wants("clean")) {
    const done = await gesture(
      "visit:keyboard",
      "clean",
      { fr: "Avance au clavier, sans souris", en: "Moves with the keyboard, without a mouse" },
      async () => {
        const total = await run<number>(FOCUSABLE);
        const goal = Math.min(total, 12);
        const reached = new Set<number>();
        const unseen: string[] = [];
        for (let turn = 0; turn < goal; turn += 1) {
          await page.press("Tab");
          const at = await run<{ id: number; visible: boolean; name: string } | null>(FOCUS);
          if (!at || reached.has(at.id)) continue;
          reached.add(at.id);
          if (!at.visible) unseen.push(at.name);
        }
        add(
          "clean",
          "visit_keyboard",
          goal === 0
            ? "SKIPPED"
            : reached.size < Math.ceil(goal / 2)
              ? "FAIL"
              : unseen.length > 0
                ? "WARN"
                : "PASS",
          goal === 0
            ? "no control to reach with the keyboard"
            : reached.size < Math.ceil(goal / 2)
              ? `only ${reached.size} of ${goal} controls reached with Tab`
              : unseen.length > 0
                ? `${unseen.length} of ${reached.size} controls give no visible sign when focused: ${unseen.slice(0, 3).join(", ")}`
                : `${reached.size} controls reached with Tab, each one visible`,
          "Someone who cannot use a mouse must reach each control and see where they are."
        );
        return {
          fr: `${reached.size} élément(s) atteints avec Tab`,
          en: `${reached.size} control(s) reached with Tab`,
        };
      }
    );
    if (!done) {
      add("clean", "visit_keyboard", "SKIPPED", "the gesture could not be made", "Not measured.");
    }
  }

  if (wants("world")) {
    await gesture(
      "visit:name",
      "world",
      {
        fr: "Écrit un nom en quatre alphabets",
        en: "Types a name in four scripts",
      },
      async () => {
        const field = await run<{ x: number; y: number; name: string } | null>(TEXT_FIELD);
        if (!field) {
          add(
            "world",
            "visit_input",
            "SKIPPED",
            "no free text field on this page",
            "Nothing to type into: the page was not judged on it."
          );
          return { fr: "aucun champ de texte ici", en: "no text field here" };
        }
        await page.click(field.x, field.y);
        await page.type(WORLD_NAME);
        await wait(200);
        const kept = await run<string | null>(FIELD_VALUE);
        await run(CLEAR_FIELD);
        const same = kept === WORLD_NAME;
        add(
          "world",
          "visit_input",
          same ? "PASS" : "FAIL",
          same
            ? `the field "${field.name}" keeps accents, Chinese and Arabic`
            : `the field "${field.name}" turned the name into "${clip(kept ?? "", 40)}"`,
          "A form that mangles a name tells that customer the product was not made for them."
        );
        return {
          fr: `dans «\u00a0${field.name}\u00a0», rien n'est envoyé`,
          en: `in "${field.name}", nothing sent`,
        };
      }
    );
  }

  if (wants("exit")) {
    await gesture(
      "visit:copy",
      "exit",
      { fr: "Sélectionne et copie le texte", en: "Selects and copies the text" },
      async () => {
        const result = await run<{ text: number; selected: number; refused: boolean }>(SELECTION);
        const share = result.text === 0 ? 0 : result.selected / result.text;
        add(
          "exit",
          "visit_copy",
          result.text < 40 ? "SKIPPED" : result.refused || share < 0.3 ? "WARN" : "PASS",
          result.text < 40
            ? "not enough text to copy"
            : result.refused || share < 0.3
              ? "the page prevents copying its own text"
              : "the text can be selected and copied",
          "Copying is the simplest way to take one's content elsewhere."
        );
        return {
          fr: `${result.selected} caractères sélectionnés`,
          en: `${result.selected} characters selected`,
        };
      }
    );
  }

  // ------------------------------------------------------------------ journeys
  const journeyModules = JOURNEY_MODULES.filter(wants);
  if (journeyModules.length > 0) {
    let plan: VisitPlan = { journeys: [], by: "rules" };
    await gesture(
      "visit:plan",
      null,
      {
        fr: "Choisit où un visiteur voudrait aller",
        en: "Chooses where a visitor would want to go",
      },
      async () => {
        const usable = scene.controls.filter(pressable);
        if (input.plan && usable.length > 0) {
          const proposal = await input
            .plan({
              url: input.url,
              title: scene.title,
              controls: usable,
              modules: [...journeyModules],
            })
            .catch(() => null);
          const accepted = acceptPlan(proposal, usable, journeyModules);
          if (accepted.length > 0) plan = { journeys: accepted, by: "ai" };
        }
        if (plan.journeys.length === 0) {
          plan = { journeys: rulesPlan(usable, journeyModules), by: "rules" };
        }
        plannedBy = plan.by;
        const count = plan.journeys.length;
        return plan.by === "ai"
          ? {
              fr: `${count} parcours proposé(s) par l'IA`,
              en: `${count} journey(s) proposed by the AI`,
            }
          : {
              fr: `${count} parcours choisi(s) d'après les libellés`,
              en: `${count} journey(s) chosen from the labels`,
            };
      }
    );

    const outcomes: { journey: VisitJourney; control: VisitControl; outcome: Outcome }[] = [];
    for (const [order, journey] of plan.journeys.entries()) {
      const control = scene.controls.find((entry) => entry.index === journey.control);
      if (!control) continue;
      const name = clip(control.text, 40);
      await gesture(
        `visit:journey-${order + 1}`,
        journey.module,
        {
          fr: `${journey.goal.fr} : appuie sur «\u00a0${name}\u00a0»`,
          en: `${journey.goal.en}: presses "${name}"`,
        },
        async () => {
          if (order > 0) await reopen();
          else await page.evaluate(STAY_HERE);
          const outcome = await press(page, control);
          outcomes.push({ journey, control, outcome });
          await show("desktop", outcome.kind === "moved" ? outcome.where : input.url);
          return describe(outcome);
        }
      );
    }
    judgeJourneys(journeyModules, outcomes, add);
  }

  // ------------------------------------------------------------------ on a phone
  if (wants("clean") || wants("flow")) {
    await gesture(
      "visit:phone",
      "clean",
      { fr: "Reprend la visite sur un téléphone", en: "Starts again on a phone" },
      async () => {
        await page.viewport({ width: 390, height: 844, mobile: true });
        await reopen();
        await wait(400);
        await show("phone", input.url);
        const phone = await run<{ width: number; view: number; wide: string[]; small: number }>(
          PHONE
        );
        if (wants("clean")) {
          const desktopLayout = phone.view > 420;
          const overflow = phone.width > phone.view + 2;
          add(
            "clean",
            "visit_phone",
            desktopLayout || overflow ? "FAIL" : phone.small > 0 ? "WARN" : "PASS",
            desktopLayout
              ? `drawn ${phone.view} px wide on a 390 px phone: the text is too small to read`
              : overflow
                ? `the page is ${phone.width} px wide on a ${phone.view} px phone: ${phone.wide.join(", ") || "element not identified"}`
                : phone.small > 0
                  ? `fits the screen, but ${phone.small} controls are smaller than a fingertip`
                  : "fits the screen, every control can be tapped",
            "Most visits happen on a phone; a page that slides sideways is closed."
          );
        }
        return {
          fr: `largeur ${phone.width} px sur ${phone.view} px`,
          en: `${phone.width} px wide on ${phone.view} px`,
        };
      }
    );
  }
  if (wants("flow")) {
    await gesture(
      "visit:menu",
      "flow",
      { fr: "Ouvre le menu du téléphone", en: "Opens the phone menu" },
      async () => {
        const before = await run<{ found: boolean; x?: number; y?: number; links: number }>(MENU);
        if (!before.found || before.x === undefined || before.y === undefined) {
          add(
            "flow",
            "visit_menu",
            "SKIPPED",
            "no menu button on the phone layout",
            "A page without a folded menu has nothing to open."
          );
          return { fr: "aucun bouton de menu", en: "no menu button" };
        }
        await page.click(before.x, before.y);
        await wait(700);
        await show("phone", input.url);
        const after = await run<{ links: number }>(MENU);
        const shown = after.links - before.links;
        add(
          "flow",
          "visit_menu",
          shown > 0 ? "PASS" : "FAIL",
          shown > 0
            ? `the menu opens and shows ${shown} more links`
            : "the menu button was pressed and no link appeared",
          "On a phone the menu is the only door to the rest of the site."
        );
        return {
          fr: `${Math.max(0, shown)} lien(s) de plus à l'écran`,
          en: `${Math.max(0, shown)} more link(s) on screen`,
        };
      }
    );
  }

  return {
    report: {
      ran: true,
      ...(reason ? { reason } : {}),
      plannedBy,
      steps,
      durationMs: Date.now() - started,
    },
    findings,
  };
}

/** Press one control and watch what a person would see happen. */
async function press(page: VisitPage, control: VisitControl): Promise<Outcome> {
  const target = (await page.evaluate(aim(control))) as {
    x: number;
    y: number;
    covered: boolean;
    by: string;
  } | null;
  if (!target) return { kind: "missing" };
  await wait(150);
  const before = (await page.evaluate(SIGNATURE)) as Signature;
  const refusedBefore = page.events().refused.length;
  await page.click(target.x, target.y);
  const until = Date.now() + 6_000;
  let after: Signature | null = null;
  let changed = false;
  while (Date.now() < until) {
    await wait(250);
    // The page may be between two documents: that is a change in progress, not an error.
    after = (await page.evaluate(SIGNATURE).catch(() => null)) as Signature | null;
    if (!after) continue;
    changed =
      after.url !== before.url ||
      after.title !== before.title ||
      after.lang !== before.lang ||
      after.open !== before.open ||
      Math.abs(after.y - before.y) > 40 ||
      Math.abs(after.length - before.length) > 12 ||
      after.head !== before.head ||
      after.tail !== before.tail;
    if (changed && after.ready !== "loading") break;
  }
  // The address changes before the next screen is drawn. Wait until two readings agree, or
  // the picture and the title would still be those of the page one is leaving.
  for (let turn = 0; changed && after && turn < 6; turn += 1) {
    await wait(300);
    const next = (await page.evaluate(SIGNATURE).catch(() => null)) as Signature | null;
    if (!next) continue;
    const still = next.length === after.length && next.title === after.title && next.length > 0;
    after = next;
    if (still) break;
  }
  if (!changed || !after) {
    if (page.events().refused.length > refusedBefore) return { kind: "stopped" };
    if (target.covered) return { kind: "covered", by: clip(target.by, 40) };
    // A link to the page one is already on answers by staying there.
    if (control.href && sameDocument(control.href, before.url)) {
      return { kind: "opened", where: before.title };
    }
    return { kind: "dead" };
  }
  if (!sameDocument(after.url, before.url)) {
    const document = page
      .events()
      .requests.filter((entry) => entry.type.toLowerCase() === "document")
      .at(-1);
    const status = document?.status ?? 0;
    const where = clip(after.title || new URL(after.url).pathname, 60);
    if (status >= 400 || after.url.startsWith("chrome-error:")) {
      return { kind: "broken", where, status };
    }
    return { kind: "moved", where };
  }
  return { kind: "opened", where: clip(after.title, 60) };
}

function sameDocument(a: string, b: string): boolean {
  return a.split("#")[0] === b.split("#")[0];
}

function describe(outcome: Outcome): { fr: string; en: string } {
  switch (outcome.kind) {
    case "moved":
      return { fr: `arrive sur «\u00a0${outcome.where}\u00a0»`, en: `lands on "${outcome.where}"` };
    case "opened":
      return { fr: "la page répond sur place", en: "the page answers in place" };
    case "broken":
      return {
        fr: `arrive sur une erreur${outcome.status ? ` ${outcome.status}` : ""}`,
        en: `lands on an error${outcome.status ? ` ${outcome.status}` : ""}`,
      };
    case "dead":
      return { fr: "rien ne se passe", en: "nothing happens" };
    case "covered":
      return {
        fr: "un autre élément recouvre le bouton",
        en: "another element covers the control",
      };
    case "stopped":
      return {
        fr: "voulait envoyer quelque chose : arrêté avant l'envoi",
        en: "tried to send something: stopped before sending",
      };
    case "missing":
      return { fr: "le bouton n'est plus là", en: "the control is no longer there" };
  }
}

const JOURNEY_CONTROL: Record<JourneyModule, { id: string; none: string; why: string }> = {
  flow: {
    id: "visit_journeys",
    none: "no purchase, price or sign-up control to press",
    why: "A button that leads nowhere loses the person who had already decided.",
  },
  exit: {
    id: "visit_exit_path",
    none: "no export, privacy or contact control to press",
    why: "Someone who wants their data, or a human, must find the way without writing to you first.",
  },
  world: {
    id: "visit_language",
    none: "no language switch to press",
    why: "A language switch that changes nothing is worse than none.",
  },
};

function judgeJourneys(
  modules: readonly JourneyModule[],
  outcomes: { journey: VisitJourney; control: VisitControl; outcome: Outcome }[],
  add: (module: ScanModule, id: string, status: ScanStatus, observed: string, why: string) => void
): void {
  for (const module of modules) {
    const { id, none, why } = JOURNEY_CONTROL[module];
    const mine = outcomes.filter((entry) => entry.journey.module === module);
    const of = (...kinds: Outcome["kind"][]) =>
      mine.filter((entry) => kinds.includes(entry.outcome.kind));
    const good = of("moved", "opened");
    const bad = of("broken", "dead");
    const blocked = of("covered");
    const names = (entries: typeof mine) =>
      entries
        .slice(0, 3)
        .map((entry) => `"${clip(entry.control.text, 30)}"`)
        .join(", ");
    if (bad.length > 0) {
      add(module, id, "FAIL", `${bad.length} of ${mine.length} journeys fail: ${names(bad)}`, why);
    } else if (blocked.length > 0) {
      add(
        module,
        id,
        "WARN",
        `${blocked.length} of ${mine.length} journeys are covered by another element: ${names(blocked)}`,
        why
      );
    } else if (good.length > 0) {
      add(module, id, "PASS", `${good.length} journeys lead somewhere: ${names(good)}`, why);
    } else if (mine.length > 0) {
      add(module, id, "SKIPPED", `stopped before sending: ${names(mine)}`, why);
    } else {
      add(module, id, "SKIPPED", none, why);
    }
  }
}
