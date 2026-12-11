/**
 * Live DOM audit of the running dev stack.
 *
 * Measures, it does not judge by eye: horizontal overflow, text clipped by its
 * own box, text pushed outside the viewport, invisible text (colour == its
 * background), tiny type and low contrast (WCAG AA). Every number below comes
 * from the live page at the viewport named next to it.
 */
import { chromium } from "@playwright/test";

const BASE = process.env.AUDIT_BASE ?? "http://localhost:5173";
const EMAIL = process.env.AUDIT_EMAIL ?? `audit-${Date.now()}@example.test`;
const PASSWORD = process.env.AUDIT_PASSWORD ?? "correct-horse-battery-42";

const PUBLIC_ROUTES = [
  "/",
  "/product",
  "/platform",
  "/pricing",
  "/docs",
  "/world",
  "/flow",
  "/exit",
  "/fail",
  "/clean",
  "/download",
  "/changelog",
  "/security",
  "/legal",
  "/signin",
  "/signup",
];

const APP_ROUTES = [
  "/app",
  "/app/projects",
  "/app/start",
  "/app/guide",
  "/app/modules",
  "/app/modules/world",
  "/app/modules/flow",
  "/app/modules/exit",
  "/app/modules/fail",
  "/app/modules/clean",
  "/app/cli",
  "/app/interact",
  "/app/notifications",
  "/app/billing",
  "/app/settings",
  "/app/workspace",
  "/app/ai",
  "/app/analyses",
  "/app/remediations",
];

const VIEWPORTS = [
  { name: "desktop", width: 1440, height: 900 },
  { name: "tablet", width: 768, height: 1024 },
  { name: "phone", width: 390, height: 844 },
];

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: VIEWPORTS[0] });
const page = await context.newPage();

// A real account, created through the public route the browser uses.
const signup = await context.request.post(`${BASE}/api/auth/sign-up/email`, {
  data: { email: EMAIL, password: PASSWORD, name: "Audit" },
  headers: { Origin: BASE },
});
console.log("signup", signup.status(), EMAIL);

const defects = [];
const consoleErrors = new Map();

const probe = () =>
  // biome-ignore lint: runs in the page
  (async () => {
    const out = {
      overflow: 0,
      clipped: [],
      offscreen: [],
      invisible: [],
      lowContrast: [],
      tiny: [],
      brokenImages: [],
      emptyLinks: [],
    };
    const doc = document.documentElement;
    out.overflow = doc.scrollWidth - doc.clientWidth;

    const parse = (value) => {
      const m = /rgba?\(([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+))?/.exec(value ?? "");
      return m
        ? [Number(m[1]), Number(m[2]), Number(m[3]), m[4] === undefined ? 1 : Number(m[4])]
        : null;
    };
    const over = (fg, bg) => {
      const a = fg[3];
      return [
        fg[0] * a + bg[0] * (1 - a),
        fg[1] * a + bg[1] * (1 - a),
        fg[2] * a + bg[2] * (1 - a),
        1,
      ];
    };
    const lum = (rgb) => {
      const [r, g, b] = rgb.slice(0, 3).map((v) => {
        const c = v / 255;
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const ratio = (a, b) => {
      const x = lum(a);
      const y = lum(b);
      return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
    };

    const describe = (el) => {
      const id = el.id ? `#${el.id}` : "";
      const cls = [...el.classList].slice(0, 3).join(".");
      return `${el.tagName.toLowerCase()}${id}${cls ? `.${cls}` : ""}`;
    };

    /** The colour actually painted behind an element, alpha composited. */
    const backdrop = (el) => {
      const layers = [];
      let node = el;
      while (node) {
        const style = getComputedStyle(node);
        if (style.backgroundImage !== "none") return { unknown: true };
        const c = parse(style.backgroundColor);
        if (c && c[3] > 0) {
          layers.push(c);
          if (c[3] >= 1) break;
        }
        node = node.parentElement;
      }
      let acc = [255, 255, 255, 1];
      for (let i = layers.length - 1; i >= 0; i -= 1) acc = over(layers[i], acc);
      return { rgb: acc };
    };

    const nodes = [...document.querySelectorAll("body *")];
    for (const el of nodes) {
      const style = getComputedStyle(el);
      if (style.display === "none" || style.visibility === "hidden") continue;
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;
      if (el.closest("svg")) continue;

      if (el instanceof HTMLImageElement && el.complete && el.naturalWidth === 0 && el.src) {
        out.brokenImages.push({ src: el.getAttribute("src")?.slice(0, 80) });
      }
      if (
        el instanceof HTMLAnchorElement &&
        !el.textContent?.trim() &&
        !el.getAttribute("aria-label")
      ) {
        const svgOnly = el.querySelector("svg,img");
        if (!svgOnly) out.emptyLinks.push({ href: el.getAttribute("href")?.slice(0, 60) });
      }

      const ownText = [...el.childNodes]
        .filter((n) => n.nodeType === 3)
        .map((n) => n.textContent)
        .join("")
        .replace(/\s+/g, " ")
        .trim();
      if (!ownText) continue;
      const text = ownText.slice(0, 60);
      const size = parseFloat(style.fontSize);

      if (
        el.scrollWidth > el.clientWidth + 3 &&
        !["auto", "scroll", "hidden", "clip"].includes(style.overflowX) === false
      ) {
        // overflow hidden/clip means the text is genuinely cut; auto/scroll is fine.
      }
      if (el.scrollWidth > el.clientWidth + 3) {
        out.clipped.push({
          what: describe(el),
          text,
          scroll: el.scrollWidth,
          client: el.clientWidth,
        });
      }

      if (rect.right > innerWidth + 2 || rect.left < -2) {
        out.offscreen.push({
          what: describe(el),
          text,
          left: Math.round(rect.left),
          right: Math.round(rect.right),
        });
      }

      if (size < 11) out.tiny.push({ what: describe(el), text, size });

      if (style.webkitTextFillColor === "rgba(0, 0, 0, 0)" || style.color === "rgba(0, 0, 0, 0)") {
        out.invisible.push({ what: describe(el), text, color: style.color });
        continue;
      }

      const fg = parse(style.color);
      if (!fg) continue;
      const back = backdrop(el);
      if (back.unknown) continue;
      const composed = over(fg, back.rgb);
      const r = ratio(composed, back.rgb);
      const bold = Number(style.fontWeight) >= 700;
      const large = size >= 24 || (size >= 18.66 && bold);
      const min = large ? 3 : 4.5;
      if (r < min)
        out.lowContrast.push({
          what: describe(el),
          text,
          ratio: Number(r.toFixed(2)),
          size: Math.round(size),
        });
    }
    return out;
  })();

async function signIn() {
  await page.goto(`${BASE}/signin`, { waitUntil: "networkidle" });
  await page.locator("#auth-email").fill(EMAIL);
  await page.locator("#auth-password").fill(PASSWORD);
  await page.locator('form button[type="submit"]').click();
  await page.waitForURL(/\/app/, { timeout: 20_000 });
}

page.on("console", (m) => {
  if (m.type() !== "error") return;
  const text = m.text().slice(0, 200);
  consoleErrors.set(text, (consoleErrors.get(text) ?? 0) + 1);
});
page.on("pageerror", (e) => {
  const text = `PAGEERROR ${e.message.slice(0, 200)}`;
  consoleErrors.set(text, (consoleErrors.get(text) ?? 0) + 1);
});

async function walk(routes, viewport) {
  for (const route of routes) {
    try {
      await page.goto(`${BASE}${route}`, { waitUntil: "domcontentloaded", timeout: 20_000 });
    } catch (error) {
      defects.push({
        viewport: viewport.name,
        route,
        type: "navigation",
        value: error.message.slice(0, 120),
      });
      continue;
    }
    // Pages that stream or poll never reach networkidle: settle by time, not by events.
    await page.waitForTimeout(1200);
    const result = await page.evaluate(probe);
    const tag = { viewport: viewport.name, route };
    if (result.overflow > 1) defects.push({ ...tag, type: "overflow", value: result.overflow });
    for (const c of result.clipped) defects.push({ ...tag, type: "clipped", ...c });
    for (const c of result.offscreen) defects.push({ ...tag, type: "offscreen", ...c });
    for (const c of result.invisible) defects.push({ ...tag, type: "invisible", ...c });
    for (const c of result.lowContrast) defects.push({ ...tag, type: "lowContrast", ...c });
    for (const c of result.tiny) defects.push({ ...tag, type: "tiny", ...c });
    for (const c of result.brokenImages) defects.push({ ...tag, type: "brokenImage", ...c });
    for (const c of result.emptyLinks) defects.push({ ...tag, type: "emptyLink", ...c });
    console.error("walked", viewport.name, route);
  }
}

for (const viewport of VIEWPORTS) {
  await page.setViewportSize({ width: viewport.width, height: viewport.height });
  await walk(PUBLIC_ROUTES, viewport);
}

await page.setViewportSize({ width: VIEWPORTS[0].width, height: VIEWPORTS[0].height });
await signIn();
for (const viewport of VIEWPORTS) {
  await page.setViewportSize({ width: viewport.width, height: viewport.height });
  await walk(APP_ROUTES, viewport);
}

await browser.close();

const byType = {};
for (const d of defects) byType[d.type] = (byType[d.type] ?? 0) + 1;
console.log("DEFECT COUNTS", JSON.stringify(byType));
const seen = new Set();
for (const d of defects) {
  const key = `${d.type}|${d.viewport}|${d.route}|${d.what ?? ""}|${d.text ?? ""}|${d.value ?? ""}`;
  if (seen.has(key)) continue;
  seen.add(key);
  console.log(JSON.stringify(d));
}
console.log("TOTAL", defects.length, "UNIQUE", seen.size);
console.log("CONSOLE", JSON.stringify([...consoleErrors.entries()], null, 1));
