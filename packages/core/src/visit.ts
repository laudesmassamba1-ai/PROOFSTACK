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
  /** The page or the browser gave up on it: a dropped preload is not a missing file. */
  canceled?: boolean;
}

/** The gestures a visit needs. Implemented over CDP locally and over Puppeteer on the Worker. */
export interface VisitPage {
  /** `glance`: only a picture is wanted, so what loads late is not waited for. */
  goto(
    url: string,
    timeoutMs: number,
    options?: { glance?: boolean }
  ): Promise<{ status: number | null }>;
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
  /**
   * A picture, as soon as it is taken. `key` is set by the site audit when the picture
   * belongs to one entry of its live trail (a sign-in step, a crawled page); a visit's own
   * pictures leave it out.
   */
  onView?: (view: {
    picture: string;
    url: string;
    device: "desktop" | "phone";
    key?: string;
  }) => void;
}

/**
 * Total time a visit may take, and what a gesture already started may add to it. Together
 * they keep a visit under 45 seconds, whatever the page does.
 */
const BUDGET_MS = 40_000;
const GRACE_MS = 4_000;
/** Kept for the phone: five slow journeys must not cost the visit its second half. */
const PHONE_RESERVE_MS = 9_000;
/** A model that is slow to choose loses its turn to the built-in reading of the labels. */
const PLAN_MS = 10_000;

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
  for (const el of document.querySelectorAll('[target]')) {
    if (/_blank/i.test(el.getAttribute('target') || '')) el.setAttribute('data-visit-tab', '');
    el.removeAttribute('target');
  }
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
  return { x, y, tab: el.hasAttribute('data-visit-tab'), covered, by: covered ? (top.id || String(top.className).slice(0, 40) || top.tagName.toLowerCase()) : '' };
})()`;

const COOKIE_BUTTON = `(() => { ${VISIBLE}
  const buttons = [...document.querySelectorAll('button,[role="button"],a')].filter(visible);
  const find = (re) => buttons.find((el) => re.test(label(el)));
  const el = find(/^(tout )?refuser|^continuer sans accepter|^reject|^decline|^refuse|necessary only|only necessary|essentiels? uniquement/i);
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2), text: label(el) };
})()`;

/** A picture that is hidden leaves no hole, and an SVG without a size is not a broken one. */
const IMAGES = `(async () => {
  const all = [...document.images].filter((img) => (img.currentSrc || img.src) && img.getClientRects().length > 0);
  const doubtful = all.filter((img) => img.complete && img.naturalWidth === 0);
  const checks = await Promise.all(doubtful.map((img) => Promise.race([img.decode().then(() => false, () => true), new Promise((r) => setTimeout(() => r(true), 1500))])));
  const broken = doubtful.filter((img, i) => checks[i]);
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
  // After a click, Tab resumes from the clicked place. Start from the top, like a newcomer.
  const start = document.createElement('span'); start.tabIndex = -1;
  document.body.prepend(start); start.focus({ preventScroll: true }); start.remove();
  return [...document.querySelectorAll('a[href],button,input:not([type=hidden]),select,textarea,[tabindex]')].filter((el) => visible(el) && !el.disabled && el.tabIndex >= 0).length;
})()`;

/** Focused look against resting look: a change the eye can catch, or none. */
const FOCUS = `(() => {
  const el = document.activeElement;
  if (!el || el === document.body || el === document.documentElement) return null;
  // A transition would still show the resting colours at the instant we look: stop it first.
  const parts = [el, el.parentElement].filter(Boolean);
  const kept = parts.map((node) => node.style.transition);
  for (const node of parts) node.style.transition = 'none';
  const paint = (s) => [s.outlineStyle === 'none' || s.outlineWidth === '0px' ? '' : s.outlineStyle + s.outlineWidth + s.outlineColor, s.boxShadow, s.borderColor, s.borderWidth, s.backgroundColor, s.backgroundImage, s.color, s.textDecorationLine, s.opacity, s.transform, s.clipPath].join('|');
  const look = (node) => { const r = node.getBoundingClientRect(); return [paint(getComputedStyle(node)), paint(getComputedStyle(node, '::before')), paint(getComputedStyle(node, '::after')), Math.round(r.width), Math.round(r.height), Math.round(r.top + scrollY)].join('~'); };
  const chain = () => parts.map(look).join('/');
  const focused = chain();
  window.__visitIds = window.__visitIds || new WeakMap();
  window.__visitNext = window.__visitNext || 1;
  if (!window.__visitIds.has(el)) window.__visitIds.set(el, window.__visitNext++);
  el.blur(); const resting = chain(); el.focus({ preventScroll: true });
  parts.forEach((node, i) => { node.style.transition = kept[i]; });
  return { id: window.__visitIds.get(el), visible: focused !== resting, name: String(el.getAttribute('aria-label') || el.innerText || el.name || el.tagName).replace(/\\s+/g, ' ').trim().slice(0, 40) };
})()`;

/** Where the page is wider than its window, and what sticks out, on either side. */
const WIDE = `const overflow = () => {
  // innerWidth grows with the overflow on a phone; the layout width does not.
  const width = document.documentElement.scrollWidth; const view = document.documentElement.clientWidth;
  const wide = [];
  if (width > view + 2) for (const el of document.querySelectorAll('body *')) {
    const r = el.getBoundingClientRect();
    if ((r.right > view + 2 || r.left < -2) && r.width > 0) { let p = el.parentElement, scrolls = false; while (p && p !== document.body) { if (/auto|scroll|hidden|clip/.test(getComputedStyle(p).overflowX)) { scrolls = true; break; } p = p.parentElement; }
      if (!scrolls) wide.push(el.tagName.toLowerCase() + (el.id ? '#' + el.id : el.classList[0] ? '.' + el.classList[0] : '')); }
    if (wide.length === 3) break;
  }
  return { width, view, wide: [...new Set(wide)] };
};`;

interface Overflow {
  width: number;
  view: number;
  wide: string[];
}
const slides = (seen: Overflow) => seen.width > seen.view + 2;
const named = (seen: Overflow) => seen.wide.join(", ") || "element not identified";

/**
 * A small target is a problem when the finger can hit its neighbour instead. A checkbox is
 * as large as its label, and a short link alone on its line is reached without trouble:
 * this is the spacing exception of WCAG 2.5.8.
 */
const PHONE = `(() => { ${VISIBLE} ${WIDE}
  const targets = [...document.querySelectorAll('a[href],button,[role="button"],input:not([type=hidden]),select')].filter(visible).map((el) => {
    const boxes = [el, ...(el.labels || [])].map((node) => node.getBoundingClientRect()).filter((r) => r.width > 0);
    const left = Math.min(...boxes.map((r) => r.left)), right = Math.max(...boxes.map((r) => r.right));
    const top = Math.min(...boxes.map((r) => r.top)), bottom = Math.max(...boxes.map((r) => r.bottom));
    return { el, left, right, top, bottom, x: (left + right) / 2, y: (top + bottom) / 2, tiny: right - left < 24 || bottom - top < 24 };
  });
  const gap = (a, b) => Math.hypot(Math.max(b.left - a.x, 0, a.x - b.right), Math.max(b.top - a.y, 0, a.y - b.bottom));
  const small = targets.filter((a) => a.tiny && !a.el.closest('p,li p') && targets.some((b) => b !== a && !a.el.contains(b.el) && !b.el.contains(a.el) && (gap(a, b) < 12 || (b.tiny && Math.hypot(a.x - b.x, a.y - b.y) < 24))));
  return { ...overflow(), small: small.length };
})()`;

const MENU = `(() => { ${VISIBLE}
  const onScreen = (el) => { if (!visible(el)) return false; const r = el.getBoundingClientRect(); if (!(r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth)) return false;
    // A full-screen menu hides the links of the page behind it: count what can be touched.
    const x = Math.min(innerWidth - 1, Math.max(0, r.left + r.width / 2)), y = Math.min(innerHeight - 1, Math.max(0, r.top + r.height / 2));
    const top = document.elementFromPoint(x, y); return !!top && (el.contains(top) || top.contains(el)); };
  const counted = (selector) => [...document.querySelectorAll(selector)].filter(onScreen);
  const links = counted('a[href]').length;
  const items = new Set(counted('a[href],button,[role="button"],[role="menuitem"],summary')); window.__visitSeen = window.__visitSeen || items;
  const fresh = [...items].filter((el) => !window.__visitSeen.has(el)).length;
  const freshLinks = [...items].filter((el) => el.tagName === 'A' && !window.__visitSeen.has(el)).length;
  const el = [...document.querySelectorAll('button,[role="button"],summary,a[href="#"]')].filter(visible).find((node) => {
    const r = node.getBoundingClientRect(); if (r.top > 160) return false;
    const name = (node.getAttribute('aria-label') || '') + ' ' + (node.innerText || '') + ' ' + (node.getAttribute('aria-controls') || '') + ' ' + (node.getAttribute('class') || '') + ' ' + node.id;
    return /menu|navigation|hamburger|burger|navbar-toggle/i.test(name);
  });
  if (!el) return { found: false, links, fresh, freshLinks };
  const r = el.getBoundingClientRect();
  return { found: true, x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2), links, fresh, freshLinks };
})()`;

/**
 * The contrast a reader gets, from the colours the browser painted.
 *
 * A text over a picture, a gradient or a translucent layer has no single background: it is
 * counted as not read, never as wrong. Each suspect is checked again on screen, in case
 * something that is not its parent sits between it and the colour we found.
 */
const CONTRAST = `(() => { ${VISIBLE}
  const canvas = document.createElement('canvas'); canvas.width = 1; canvas.height = 1;
  const ink = canvas.getContext('2d', { willReadFrequently: true }); const known = new Map();
  const rgba = (color) => { if (!known.has(color)) { ink.clearRect(0, 0, 1, 1); ink.fillStyle = '#000'; ink.fillStyle = color; ink.fillRect(0, 0, 1, 1); const d = ink.getImageData(0, 0, 1, 1).data; known.set(color, [d[0], d[1], d[2], d[3] / 255]); } return known.get(color); };
  const over = (top, under) => [0, 1, 2].map((i) => top[i] * top[3] + under[i] * (1 - top[3]));
  const light = (c) => { const f = c.map((v) => { const x = v / 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }); return 0.2126 * f[0] + 0.7152 * f[1] + 0.0722 * f[2]; };
  const backdrop = (el) => { const layers = [];
    for (let node = el; node; node = node.parentElement) { const s = getComputedStyle(node);
      if (Number(s.opacity) < 1 || s.filter !== 'none' || s.mixBlendMode !== 'normal') return null;
      const c = rgba(s.backgroundColor); if (s.backgroundImage !== 'none' && c[3] < 1) return null;
      if (s.backgroundImage !== 'none') return null;
      if (c[3] > 0) layers.push(c); if (c[3] === 1) return { owner: node, color: layers.reverse().reduce((under, layer) => over(layer, under), [255, 255, 255]) }; }
    if (/dark/.test(getComputedStyle(document.documentElement).colorScheme)) return null;
    return { owner: null, color: layers.reverse().reduce((under, layer) => over(layer, under), [255, 255, 255]) }; };
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); const done = new Set(); const suspects = []; let read = 0, unread = 0;
  while (walker.nextNode() && done.size < 600) { const el = walker.currentNode.parentElement; const text = walker.currentNode.nodeValue.replace(/\\s+/g, ' ').trim();
    if (!el || done.has(el) || !/[\\p{L}\\p{N}]{2}/u.test(text)) continue; done.add(el);
    if (!visible(el) || el.closest('[disabled],[aria-disabled="true"],[inert],[aria-hidden="true"],svg,select,script,style,noscript')) continue;
    const r = el.getBoundingClientRect(), s = getComputedStyle(el); if (r.width < 3 || r.height < 3) continue;
    const under = backdrop(el); const color = rgba(s.webkitTextFillColor || s.color); if (!under || color[3] < 0.05) { unread += 1; continue; }
    const a = light(over(color, under.color)), b = light(under.color); const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    const size = parseFloat(s.fontSize); const need = size >= 24 || (size >= 18.66 && Number(s.fontWeight) >= 700) ? 3 : 4.5;
    read += 1; if (ratio < need - 0.05) suspects.push({ el, owner: under.owner, text: text.slice(0, 30), ratio }); }
  const y = scrollY; const pale = [];
  for (const one of suspects.slice(0, 80)) { one.el.scrollIntoView({ block: 'center', behavior: 'instant' }); const r = one.el.getBoundingClientRect();
    const stack = document.elementsFromPoint(Math.max(1, Math.min(innerWidth - 1, r.left + Math.min(r.width / 2, 40))), r.top + r.height / 2);
    const at = stack.findIndex((node) => node === one.el || one.el.contains(node)); const end = one.owner ? stack.indexOf(one.owner) : stack.length;
    const between = at === -1 ? null : stack.slice(at + 1, end === -1 ? undefined : end).filter((node) => !node.contains(one.el) && !one.el.contains(node));
    const clear = between !== null && !between.some((node) => /^(IMG|VIDEO|CANVAS|PICTURE|IFRAME|svg)$/.test(node.tagName) || getComputedStyle(node).backgroundImage !== 'none' || rgba(getComputedStyle(node).backgroundColor)[3] > 0);
    if (clear) pale.push({ text: one.text, ratio: Math.round(one.ratio * 10) / 10 }); else { read -= 1; unread += 1; } }
  scrollTo({ top: y, behavior: 'instant' });
  pale.sort((a, b) => a.ratio - b.ratio);
  return { read, unread, pale: pale.length, names: pale.slice(0, 3) };
})()`;

/** Texts cut by the box that holds them. Boxes already cut at normal size are left out. */
const CUT = `const cut = () => [...document.querySelectorAll('body *')].filter((box) => {
  const s = getComputedStyle(box); if (!/hidden|clip/.test(s.overflowY) || s.webkitLineClamp !== 'none' || s.textOverflow === 'ellipsis') return false;
  if (box.clientHeight < 8 || box.clientWidth < 8 || box.scrollHeight <= box.clientHeight + 4) return false;
  const b = box.getBoundingClientRect(); const range = document.createRange(); const walker = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) { const node = walker.currentNode; if (node.nodeValue.trim().length < 3 || !node.parentElement || !visible(node.parentElement)) continue;
    let inner = node.parentElement, other = false; while (inner && inner !== box) { if (/hidden|clip|auto|scroll/.test(getComputedStyle(inner).overflowY) || /absolute|fixed/.test(getComputedStyle(inner).position)) { other = true; break; } inner = inner.parentElement; }
    if (other) continue; range.selectNodeContents(node); const r = range.getBoundingClientRect(); if (r.height > 0 && r.top < b.bottom && r.bottom > b.bottom + 4) return true; }
  return false; });`;
const MARK_CUT = `(() => { ${VISIBLE} ${CUT} window.__visitCut = new Set(cut()); })()`;
const ENLARGED = `(() => { ${VISIBLE} ${WIDE} ${CUT}
  const before = window.__visitCut || new Set(); const boxes = cut().filter((box) => !before.has(box));
  return { ...overflow(), cut: boxes.length, names: boxes.slice(0, 3).map((box) => box.innerText.replace(/\\s+/g, ' ').trim().slice(0, 30)) };
})()`;

/**
 * Ask the browser itself whether an empty mandatory field stops the form.
 *
 * `reportValidity` runs the check a submit button triggers, message included, and stops
 * there: no submit event, so no script of the page can send anything.
 */
const MANDATORY = `(() => { ${VISIBLE}
  const nameOf = (el) => String((el.labels && el.labels[0] ? el.labels[0].innerText : '') || el.getAttribute('aria-label') || el.placeholder || el.name || el.id || el.type).replace(/[*\\s]+/g, ' ').trim().slice(0, 40);
  let own = 0;
  for (const form of [...document.forms].slice(0, 10)) {
    const send = [...form.elements].find((el) => /^(submit|image)$/.test(el.type) && visible(el));
    const fields = [...form.elements].filter((el) => /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) && !/^(hidden|submit|button|reset|image)$/.test(el.type) && !el.disabled);
    if (!send || !fields.some(visible)) continue;
    const marked = fields.filter((el) => visible(el) && !el.value && (el.required || el.getAttribute('aria-required') === 'true' || /\\*\\s*$|obligatoire|\\brequired\\b|\\bmandatory\\b/i.test(el.labels && el.labels[0] ? el.labels[0].innerText.trim() : '')));
    const stuck = fields.find((el) => el.required && !el.checkValidity() && el.getClientRects().length === 0);
    if (form.noValidate || send.formNoValidate) { if (marked.length > 0) own += 1; continue; }
    if (stuck) return { kind: 'stuck', name: nameOf(stuck) };
    if (marked.length === 0) continue;
    const silent = marked.find((el) => el.checkValidity());
    if (silent) return { kind: 'silent', name: nameOf(silent) };
    send.scrollIntoView({ block: 'center', behavior: 'instant' });
    const passed = form.reportValidity(); const at = document.activeElement;
    return { kind: passed ? 'silent' : 'stopped', name: nameOf(at && form.contains(at) && at.matches(':invalid') ? at : marked[0]) };
  }
  return own > 0 ? { kind: 'own', name: '' } : { kind: 'none', name: '' };
})()`;
const LEAVE_FORM =
  "(() => { if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); scrollTo(0, 0); })()";

/** Read the page in its own direction, then mirrored. */
const DIRECTION = `(() => { ${VISIBLE} ${WIDE}
  const root = document.documentElement; const rtl = /^(ar|he|fa|ur)\\b/i;
  const offered = rtl.test(root.lang) || [...document.querySelectorAll('link[hreflang],a[hreflang],a[lang]')].some((el) => rtl.test(el.getAttribute('hreflang') || el.getAttribute('lang') || ''));
  const own = getComputedStyle(document.body).direction; const before = overflow();
  if (own === 'rtl') return { own, offered: true, before, after: before };
  const kept = [root, document.body].map((el) => el.getAttribute('dir')); root.dir = 'rtl'; document.body.dir = 'rtl';
  const after = overflow();
  [root, document.body].forEach((el, i) => { if (kept[i] === null) el.removeAttribute('dir'); else el.setAttribute('dir', kept[i]); });
  return { own, offered, before, after };
})()`;

const TEXT_FIELD = `(() => { ${VISIBLE}
  const el = [...document.querySelectorAll('input,textarea')].find((node) => visible(node) && !node.disabled && !node.readOnly
    && !(node.maxLength > 0 && node.maxLength < 24) && !node.pattern && !/numeric|decimal|tel|url/.test(node.inputMode || '')
    && (node.tagName === 'TEXTAREA' || /^(text|search|)$/.test(node.getAttribute('type') || ''))
    && !/card|cvc|cvv|iban|zip|postal|phone|tel|code|otp|url|captcha|user|date|price|prix|amount|montant|quantit/i.test((node.name || '') + (node.id || '') + (node.autocomplete || '')));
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

/** Three writing systems, accents and a right-to-left name: what real customers type. */
const WORLD_NAME = "Zoë Nguyễn 王小明 محمد";

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
/** "1 image", "3 images": the word follows its number, in both languages. */
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const nombre = (n: number, one: string, many = `${one}s`) => `${n} ${n < 2 ? one : many}`;

/** Give up on a page that never answers, instead of waiting for it. */
async function within<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      work,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("the page did not answer in time")), ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

/** Statuses that mean "not you", not "broken": a sign-in, or a door closed to robots. */
const CLOSED = new Set([401, 403, 407, 429, 999]);

const sameOrigin = (raw: string, origin: string) => {
  try {
    return new URL(raw).origin === origin;
  } catch {
    return false;
  }
};

/**
 * The name of a file, and nothing else of its address.
 *
 * `app.3f2c.js` tells the owner which file is missing. A path or a query may carry an
 * identifier or a token, so an address that does not end in a file name is not quoted.
 */
function fileName(raw: string): string | null {
  try {
    const last = decodeURIComponent(new URL(raw).pathname.split("/").at(-1) ?? "");
    return /^[\w .()+~-]{1,80}\.[a-z][a-z0-9]{1,9}$/i.test(last) ? clip(last, 50) : null;
  } catch {
    return null;
  }
}

/** Notices browsers raise as errors although nothing stops working. */
const HARMLESS = /ResizeObserver loop|^Script error\.?$|AbortError|The play\(\) request was/i;

const clip = (text: string, max = 60) => (text.length <= max ? text : `${text.slice(0, max - 1)}…`);

type Outcome =
  | { kind: "moved" | "opened" | "broken"; where: string; status?: number }
  | { kind: "dead" | "stopped" | "missing" | "file" | "guarded" }
  | { kind: "covered"; by: string };

/** The page a journey left, as it was: what the back button has to bring back. */
interface Departure {
  url: string;
  length: number;
}

const BACK_WHY =
  "People go back constantly; a page that traps them, or forgets everything, loses them.";

/** Every control a visit answers, by module. One that gets no answer is reported as such. */
export const VISIT_CONTROLS: Partial<Record<ScanModule, readonly string[]>> = {
  clean: [
    "visit_images",
    "visit_errors",
    "visit_speed",
    "visit_keyboard",
    "visit_contrast",
    "visit_zoom",
    "visit_phone",
  ],
  fail: ["visit_requests", "visit_storage"],
  flow: ["visit_required", "visit_journeys", "visit_back", "visit_menu"],
  world: ["visit_input", "visit_rtl", "visit_language"],
  exit: ["visit_copy", "visit_exit_path"],
};

/** Walk the page like a person. Never throws: a failure is part of the report. */
export async function runVisit(
  page: VisitPage,
  input: VisitInput
): Promise<{ report: VisitReport; findings: ScanFinding[] }> {
  const started = Date.now();
  const deadline = started + (input.budgetMs ?? BUDGET_MS);
  const left = () => deadline - Date.now();
  const timeoutMs = () => Math.max(3_000, Math.min(input.timeoutMs ?? 20_000, left()));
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
  const run = async <T>(expression: string) =>
    (await within(page.evaluate(expression), 8_000)) as T;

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
      const detail = await within(work(), Math.max(0, left()) + GRACE_MS);
      await tell({ id, module, label, status: "done", ...(detail ? { detail } : {}) });
      return true;
    } catch (error) {
      if (left() < 0) reason ??= "time budget reached";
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
    await page.goto(input.url, timeoutMs());
    await page.evaluate(STAY_HERE);
  };

  // ------------------------------------------------------------------ arriving
  const opened = await gesture(
    "visit:open",
    null,
    { fr: "Ouvre la page comme un visiteur", en: "Opens the page like a visitor" },
    async () => {
      await page.viewport({ width: 1280, height: 800, mobile: false });
      const { status } = await page.goto(input.url, timeoutMs());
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
        fr: `${nombre(images.total, "image vue", "images vues")}, ${nombre(images.broken, "absente")}`,
        en: `${count(images.total, "image")} seen, ${images.broken} missing`,
      };
    }
  );

  // What the page did on its own, before any safeguard could be mistaken for its failure.
  const arrival = page.events();
  const origin = new URL(input.url).origin;
  if (wants("clean")) {
    const own = arrival.requests.filter(
      (entry) =>
        sameOrigin(entry.url, origin) &&
        // Canceled by the page itself, unless the server had already refused.
        (!entry.canceled || entry.status >= 400) &&
        !/\/favicon\.ico(?:\?|$)/.test(entry.url) &&
        // "Who am I?" answered by 401 is how an application greets an anonymous visitor.
        !CLOSED.has(entry.status) &&
        (entry.status >= 400 || (entry.failed && entry.status === 0))
    );
    const names = [...new Set(own.map((entry) => fileName(entry.url)).filter((n) => n !== null))];
    const errors = arrival.errors.filter((entry) => !HARMLESS.test(entry.message));
    const mine = errors.filter((entry) => !entry.source || sameOrigin(entry.source, origin));
    const firstLine = (message: string) =>
      clip((message.split("\n")[0] ?? "").replace(/\s*\(?https?:\/\/\S+/g, "").trim(), 110);
    add(
      "clean",
      "visit_errors",
      mine.length > 0 ? "FAIL" : errors.length > 0 || own.length > 0 ? "WARN" : "PASS",
      mine.length > 0
        ? `${mine.length} JavaScript errors: ${firstLine(mine[0]?.message ?? "")}`
        : errors.length > 0
          ? `${errors.length} JavaScript errors in scripts from other sites: ${firstLine(errors[0]?.message ?? "")}`
          : own.length > 0
            ? names.length > 0
              ? `${own.length} of the page's own files do not load: ${names.slice(0, 3).join(", ")}`
              : `${own.length} of the page's own requests get no valid answer`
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
    await gesture(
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
          fr: `${nombre(reached.size, "élément atteint", "éléments atteints")} avec Tab`,
          en: `${count(reached.size, "control")} reached with Tab`,
        };
      }
    );
    await gesture(
      "visit:contrast",
      "clean",
      { fr: "Lit chaque texte sur son fond", en: "Reads each text against its background" },
      async () => {
        const seen = await run<{
          read: number;
          unread: number;
          pale: number;
          names: { text: string; ratio: number }[];
        }>(CONTRAST);
        const quotes = seen.names.map((one) => `"${one.text}" ${one.ratio}:1`).join(", ");
        add(
          "clean",
          "visit_contrast",
          seen.read === 0
            ? "SKIPPED"
            : seen.pale === 0
              ? "PASS"
              : seen.pale / seen.read > 0.1
                ? "FAIL"
                : "WARN",
          seen.read === 0
            ? "no text on a plain background to measure"
            : seen.pale === 0
              ? `${seen.read} texts measured, all readable on their background`
              : `${seen.pale} of ${seen.read} texts are too pale: ${quotes}`,
          "Pale text disappears in sunlight, on an old screen and for tired eyes."
        );
        return {
          fr: `${nombre(seen.read, "texte mesuré", "textes mesurés")}, ${nombre(seen.pale, "trop pâle", "trop pâles")}`,
          en: `${count(seen.read, "text")} measured, ${seen.pale} too pale`,
        };
      }
    );
    await gesture(
      "visit:zoom",
      "clean",
      { fr: "Agrandit la page à 200 %", en: "Enlarges the page to 200%" },
      async () => {
        await run(MARK_CUT);
        try {
          // Enlarging twice is, for the page, a window half as wide and half as high.
          await page.viewport({ width: 640, height: 400, mobile: false });
          await wait(450);
          await show("desktop", input.url);
          const seen = await run<Overflow & { cut: number; names: string[] }>(ENLARGED);
          add(
            "clean",
            "visit_zoom",
            slides(seen) ? "FAIL" : seen.cut > 0 ? "WARN" : "PASS",
            slides(seen)
              ? `at 200% the page is ${seen.width} px wide on ${seen.view} px: ${named(seen)}`
              : seen.cut > 0
                ? `at 200% some text is cut in ${seen.cut} places: ${seen.names.map((n) => `"${n}"`).join(", ")}`
                : "enlarged to 200%, the page still fits and no text is cut",
            "Many people read with the page enlarged; what slides away or is cut is lost to them."
          );
          return slides(seen)
            ? { fr: "la page glisse sur le côté", en: "the page slides sideways" }
            : {
                fr: `${nombre(seen.cut, "texte coupé", "textes coupés")}`,
                en: `${count(seen.cut, "text")} cut`,
              };
        } finally {
          await page.viewport({ width: 1280, height: 800, mobile: false });
          await wait(200);
        }
      }
    );
  }

  if (wants("world")) {
    await gesture(
      "visit:name",
      "world",
      {
        fr: "Écrit un nom en trois écritures",
        en: "Types a name in three scripts",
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

  if (wants("world")) {
    await gesture(
      "visit:rtl",
      "world",
      {
        fr: "Retourne la page pour une lecture de droite à gauche",
        en: "Mirrors the page for right-to-left reading",
      },
      async () => {
        const seen = await run<{
          own: string;
          offered: boolean;
          before: Overflow;
          after: Overflow;
        }>(DIRECTION);
        const broken = slides(seen.after);
        const already = seen.own !== "rtl" && slides(seen.before);
        add(
          "world",
          "visit_rtl",
          already ? "SKIPPED" : !broken ? "PASS" : seen.offered ? "FAIL" : "WARN",
          already
            ? "the page already slides sideways in its own direction"
            : broken
              ? `right to left, the page is ${seen.after.width} px wide on ${seen.after.view} px: ${named(seen.after)}`
              : "read from right to left, the page still fits",
          "Arabic and Hebrew mirror the whole page: a position fixed on the left pushes it off screen."
        );
        return already
          ? { fr: "non jugé : elle déborde déjà", en: "not judged: it already overflows" }
          : broken
            ? { fr: "la page déborde", en: "the page overflows" }
            : { fr: "la page tient", en: "the page fits" };
      }
    );
  }

  if (wants("flow")) {
    await gesture(
      "visit:required",
      "flow",
      {
        fr: "Laisse un champ obligatoire vide, sans rien envoyer",
        en: "Leaves a mandatory field empty, sending nothing",
      },
      async () => {
        const seen = await run<{
          kind: "stopped" | "silent" | "stuck" | "own" | "none";
          name: string;
        }>(MANDATORY);
        await run(LEAVE_FORM);
        const said: Record<typeof seen.kind, [ScanStatus, string]> = {
          stopped: ["PASS", `the browser stops at the empty field "${seen.name}"`],
          silent: ["WARN", `the field "${seen.name}" is marked mandatory but accepted empty`],
          stuck: [
            "FAIL",
            `a hidden mandatory field blocks the form without a word: "${seen.name}"`,
          ],
          own: ["SKIPPED", "the form checks its fields with its own script: it was not submitted"],
          none: ["SKIPPED", "no form with a mandatory field on this page"],
        };
        const [status, observed] = said[seen.kind];
        add(
          "flow",
          "visit_required",
          status,
          observed,
          "A forgotten field must be pointed at once, not after the page has reloaded."
        );
        const details: Record<typeof seen.kind, { fr: string; en: string }> = {
          stopped: {
            fr: `le navigateur s'arrête sur «\u00a0${seen.name}\u00a0»`,
            en: `the browser stops at "${seen.name}"`,
          },
          silent: {
            fr: `«\u00a0${seen.name}\u00a0» passe vide`,
            en: `"${seen.name}" is accepted empty`,
          },
          stuck: {
            fr: "un champ caché bloque le formulaire",
            en: "a hidden field blocks the form",
          },
          own: {
            fr: "vérification propre au site, non essayée",
            en: "the site's own check, not tried",
          },
          none: { fr: "aucun champ obligatoire ici", en: "no mandatory field here" },
        };
        return details[seen.kind];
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
          fr: nombre(result.selected, "caractère sélectionné", "caractères sélectionnés"),
          en: `${count(result.selected, "character")} selected`,
        };
      }
    );
  }

  const goBack = (from: Departure, name: string) =>
    gesture(
      "visit:back",
      "flow",
      { fr: "Revient avec le bouton retour", en: "Comes back with the back button" },
      async () => {
        await page.evaluate("history.back()").catch(() => undefined);
        const home = (address: string) => address.split(/[?#]/)[0];
        let now: Signature | null = null;
        for (let turn = 0; turn < 16; turn += 1) {
          await wait(300);
          now = (await page.evaluate(SIGNATURE).catch(() => null)) as Signature | null;
          if (!now || now.ready === "loading" || home(now.url) !== home(from.url)) continue;
          if (now.length >= from.length / 2) break;
        }
        const returned = now !== null && home(now.url) === home(from.url);
        const whole = returned && (now?.length ?? 0) >= from.length / 2;
        add(
          "flow",
          "visit_back",
          whole ? "PASS" : "FAIL",
          whole
            ? `after "${name}", the back button returns to the page`
            : returned
              ? `after "${name}", the back button shows the page without its content`
              : `after "${name}", the back button does not return to the page`,
          BACK_WHY
        );
        return whole
          ? { fr: "la page est là, avec son contenu", en: "the page is there, with its content" }
          : returned
            ? { fr: "la page revient vide", en: "the page comes back empty" }
            : { fr: "impossible de revenir", en: "no way back" };
      }
    );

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
          const proposal = await within(
            input.plan({
              url: input.url,
              title: scene.title,
              controls: usable,
              modules: [...journeyModules],
            }),
            PLAN_MS
          ).catch(() => null);
          const accepted = acceptPlan(proposal, usable, journeyModules);
          if (accepted.length > 0) plan = { journeys: accepted, by: "ai" };
        }
        if (plan.journeys.length === 0) {
          plan = { journeys: rulesPlan(usable, journeyModules), by: "rules" };
        }
        plannedBy = plan.by;
        const chosen = plan.journeys.length;
        return plan.by === "ai"
          ? {
              fr: `${nombre(chosen, "parcours proposé", "parcours proposés")} par l'IA`,
              en: `${count(chosen, "journey")} proposed by the AI`,
            }
          : {
              fr: `${nombre(chosen, "parcours choisi", "parcours choisis")} d'après les libellés`,
              en: `${count(chosen, "journey")} chosen from the labels`,
            };
      }
    );

    const outcomes: { journey: VisitJourney; control: VisitControl; outcome: Outcome }[] = [];
    for (const [order, journey] of plan.journeys.entries()) {
      const control = scene.controls.find((entry) => entry.index === journey.control);
      if (!control) continue;
      if (left() < PHONE_RESERVE_MS) {
        reason ??= "time budget reached";
        break;
      }
      const name = clip(control.text, 40);
      let gone: Departure | null = null;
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
          const { outcome, departure } = await press(page, control);
          gone = departure;
          outcomes.push({ journey, control, outcome });
          await show("desktop", outcome.kind === "moved" ? outcome.where : input.url);
          return describe(outcome);
        }
      );
      // Once is enough: the question is whether this page survives being left.
      if (gone && wants("flow") && !findings.some((item) => item.id === "visit_back")) {
        await goBack(gone, name);
      }
    }
    // Out of time, "no button to press" would be a claim about a page nobody looked at.
    const tried = journeyModules.filter(
      (module) => !reason || outcomes.some(({ journey }) => journey.module === module)
    );
    if (wants("flow") && !reason && !outcomes.some(({ outcome }) => outcome.kind === "moved")) {
      add(
        "flow",
        "visit_back",
        "SKIPPED",
        "no journey left the page: nothing to come back from",
        BACK_WHY
      );
    }
    judgeJourneys(tried, outcomes, add);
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
        const phone = await run<Overflow & { small: number }>(PHONE);
        if (wants("clean")) {
          const desktopLayout = phone.view > 420;
          const overflow = slides(phone);
          add(
            "clean",
            "visit_phone",
            desktopLayout || overflow ? "FAIL" : phone.small > 0 ? "WARN" : "PASS",
            desktopLayout
              ? `drawn ${phone.view} px wide on a 390 px phone: the text is too small to read`
              : overflow
                ? `the page is ${phone.width} px wide on a ${phone.view} px phone: ${named(phone)}`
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
        const after = await run<{ fresh: number; freshLinks: number }>(MENU);
        add(
          "flow",
          "visit_menu",
          after.fresh > 0 ? "PASS" : "FAIL",
          after.freshLinks > 0
            ? `the menu opens and shows ${after.freshLinks} more links`
            : after.fresh > 0
              ? `the menu opens and shows ${after.fresh} more buttons`
              : "the menu button was pressed and no link appeared",
          "On a phone the menu is the only door to the rest of the site."
        );
        return {
          fr: `${nombre(after.fresh, "choix", "choix")} de plus à l'écran`,
          en: `${count(after.fresh, "more choice")} on screen`,
        };
      }
    );
  }

  // What was planned and did not happen is part of the report: absence would look like a pass.
  for (const module of input.modules) {
    for (const id of VISIT_CONTROLS[module] ?? []) {
      if (findings.some((item) => item.id === id)) continue;
      add(
        module,
        id,
        "SKIPPED",
        reason
          ? "not done: the time planned for the visit had run out"
          : "the gesture could not be made",
        "Not measured."
      );
    }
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
async function press(
  page: VisitPage,
  control: VisitControl
): Promise<{ outcome: Outcome; departure: Departure | null }> {
  const ended = (outcome: Outcome) => ({ outcome, departure: null });
  const target = (await page.evaluate(aim(control))) as {
    x: number;
    y: number;
    tab: boolean;
    covered: boolean;
    by: string;
  } | null;
  if (!target) return ended({ kind: "missing" });
  await wait(150);
  const before = (await page.evaluate(SIGNATURE)) as Signature;
  const refusedBefore = page.events().refused.length;
  const documents = () =>
    page
      .events()
      .requests.filter(
        (entry) =>
          entry.type.toLowerCase() === "document" &&
          control.href !== null &&
          sameDocument(entry.url, control.href)
      ).length;
  const documentsBefore = documents();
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
    // The browser asked for a document and stayed here: it received a file, not a page.
    if (!changed && after.ready === "complete" && documents() > documentsBefore) {
      return ended({ kind: "file" });
    }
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
    if (page.events().refused.length > refusedBefore) return ended({ kind: "stopped" });
    if (target.covered) return ended({ kind: "covered", by: clip(target.by, 40) });
    // A link to the page one is already on answers by staying there.
    if (control.href && sameDocument(control.href, before.url)) {
      return ended({ kind: "opened", where: before.title });
    }
    return ended({ kind: "dead" });
  }
  if (!sameDocument(after.url, before.url)) {
    const document = page
      .events()
      .requests.filter((entry) => entry.type.toLowerCase() === "document")
      .at(-1);
    const status = document?.status ?? 0;
    const where = clip(after.title || new URL(after.url).pathname, 60);
    if (CLOSED.has(status)) return ended({ kind: "guarded" });
    if (status >= 400 || after.url.startsWith("chrome-error:")) {
      return ended({ kind: "broken", where, status });
    }
    // A link meant for a new tab, or a button that may have opened one, leaves the page
    // where it was: "back" is only asked of a plain link.
    const plain = control.role === "link" && !target.tab;
    return {
      outcome: { kind: "moved", where },
      departure: plain ? { url: before.url, length: before.length } : null,
    };
  }
  return ended({ kind: "opened", where: clip(after.title, 60) });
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
    case "file":
      return { fr: "un fichier est proposé", en: "a file is offered" };
    case "guarded":
      return {
        fr: "la page demande une connexion ou refuse les robots",
        en: "the page asks for a sign-in or refuses robots",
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
    const good = of("moved", "opened", "file");
    const closed = of("guarded");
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
    } else if (closed.length > 0) {
      add(
        module,
        id,
        "SKIPPED",
        `the destination asks for a sign-in or refuses robots: ${names(closed)}`,
        why
      );
    } else if (mine.length > 0) {
      add(module, id, "SKIPPED", `stopped before sending: ${names(mine)}`, why);
    } else {
      add(module, id, "SKIPPED", none, why);
    }
  }
}
