import { mkdir, writeFile } from "node:fs/promises";
import { expect, type Page, test } from "@playwright/test";

/**
 * Nothing in the workspace leaves the window, or the frame it sits in.
 *
 * `viewports.spec.ts` asks one question, "is the page wider than the window?", and a page
 * can answer no while a button hangs out of its card or a long e-mail is cut in half. This
 * file measures every visible text and control against the window, against each bordered or
 * filled frame around it, and against any ancestor that clips. Each screen is read empty,
 * then filled with a real scan and deliberately long names, in both languages and themes.
 *
 * Accepted on purpose: a text that ends with an ellipsis, and what sits inside a region
 * that scrolls sideways.
 */
const WIDTHS = [1440, 1280, 1024, 768, 390, 360];
const API_ORIGIN = `http://localhost:${process.env.E2E_API_PORT ?? 8788}`;
const PASSWORD = "correct-horse-battery-staple";
const REPORT = "test-results/overflow";

const SCREENS = [
  "/app",
  "/app/start",
  "/app/scan",
  "/app/analyses",
  "/app/remediations",
  "/app/projects",
  "/app/projects/:project",
  "/app/projects/:project/config",
  "/app/modules",
  "/app/modules/world",
  "/app/modules/flow",
  "/app/modules/exit",
  "/app/modules/fail",
  "/app/modules/clean",
  "/app/modules/offense",
  "/app/files",
  "/app/flow",
  "/app/cli",
  "/app/cli/docs",
  "/app/guide",
  "/app/notifications",
  "/app/workspace",
  "/app/billing",
  "/app/settings",
  "/app/interact",
  "/app/funnel",
  "/app/terminal",
  "/app/onboarding",
  "/app/ai",
  "/app/ai/local",
];

const LONG = {
  name: "Maximilienne-Alexandrine Vandenbroucke-Lacoste de la Rochefoucauld",
  workspace: "Agence-de-transformation-numérique-et-d'accompagnement-des-territoires",
  site: "Boutique officielle internationale des Éditions-Vandenbroucke-Lacoste et associés",
  url: "https://boutique-internationale-des-editions-vandenbroucke.preproduction.example/fr-FR/catalogue/collections/automne?campagne=lancement",
};

interface Defect {
  kind: "window" | "frame" | "cut";
  by: number;
  what: string;
  where: string;
}

/** Runs in the page: every visible text and control, against what should contain it. */
function measure(): Defect[] {
  const defects: Defect[] = [];
  const width = document.documentElement.clientWidth;
  const name = (node: Element) => {
    const cls = typeof node.className === "string" ? node.className : "";
    return `${node.tagName.toLowerCase()}${node.id ? `#${node.id}` : ""}${cls ? `.${cls.trim().split(/\s+/).slice(0, 3).join(".")}` : ""}`;
  };
  const solid = (color: string) => color !== "transparent" && !/(, 0\)|\/ 0\))$/.test(color);
  const styles = new Map<Element, CSSStyleDeclaration>();
  const styleOf = (node: Element) => {
    const known = styles.get(node);
    if (known) return known;
    const style = getComputedStyle(node);
    styles.set(node, style);
    return style;
  };

  const check = (box: DOMRect, from: Element, text: string, self: boolean) => {
    if (box.width < 2 || box.height < 2) return;
    let node: Element | null = self ? from.parentElement : from;
    let fixed = self && styleOf(from).position === "fixed";
    let floats = self && styleOf(from).position === "absolute";
    while (node && node !== document.documentElement) {
      const style = styleOf(node);
      if (style.visibility === "hidden" || style.opacity === "0") return;
      if (/auto|scroll/.test(style.overflowX) && node.scrollWidth > node.clientWidth + 1) return;
      const frame = node.getBoundingClientRect();
      // A one-pixel box is a text for screen readers.
      if (frame.width <= 2 || frame.height <= 2) return;
      const over = Math.max(box.right - frame.right, frame.left - box.left);
      const clips = /hidden|clip/.test(style.overflowX);
      const framed =
        solid(style.backgroundColor) ||
        (Number.parseFloat(style.borderRightWidth) > 0 && solid(style.borderRightColor));
      if (over > 1 && clips && !fixed) {
        if (style.textOverflow !== "ellipsis" && style.webkitLineClamp === "none") {
          defects.push({ kind: "cut", by: Math.round(over), what: text, where: name(node) });
        }
        return;
      }
      if (over > 1 && framed && !fixed && !floats && style.display !== "inline") {
        defects.push({ kind: "frame", by: Math.round(over), what: text, where: name(node) });
        return;
      }
      const high = Math.max(box.bottom - frame.bottom, frame.top - box.top);
      const clipsY = /hidden|clip/.test(style.overflowY) && style.webkitLineClamp === "none";
      if (high > 3 && !fixed && !floats && frame.height < innerHeight * 0.8 && (clipsY || framed)) {
        const scrolls = /auto|scroll/.test(style.overflowY);
        if (!scrolls && style.display !== "inline") {
          defects.push({
            kind: clipsY ? "cut" : "frame",
            by: Math.round(high),
            what: `${text} (vertical)`,
            where: name(node),
          });
          return;
        }
      }
      if (/auto|scroll/.test(style.overflowY) && high > 3) return;
      if (style.position === "fixed") fixed = true;
      if (style.position === "absolute") floats = true;
      node = node.parentElement;
    }
    const out = Math.max(box.right - width, -box.left);
    if (out > 1)
      defects.push({ kind: "window", by: Math.round(out), what: text, where: name(from) });
  };

  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  while (walker.nextNode()) {
    const text = walker.currentNode.textContent?.trim();
    const parent = walker.currentNode.parentElement;
    if (!text || !parent || parent.closest("script, style, select, option, svg, .sr-only"))
      continue;
    if (!parent.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    range.selectNodeContents(walker.currentNode);
    for (const box of range.getClientRects()) check(box, parent, `“${text.slice(0, 48)}”`, false);
  }
  const controls = "button, a, input, select, textarea, img, canvas, table, pre, svg, video";
  for (const node of document.body.querySelectorAll(controls)) {
    if (!node.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    if (node.parentElement?.closest("svg") || node.closest(".sr-only")) continue;
    check(
      node.getBoundingClientRect(),
      node,
      `<${name(node)}> ${(node.textContent ?? "").trim().slice(0, 32)}`,
      true
    );
  }
  // The value of a list is drawn by the browser: it has no text node to measure.
  const pen = document.createElement("canvas").getContext("2d");
  for (const list of document.querySelectorAll("select")) {
    if (!pen || !list.checkVisibility({ visibilityProperty: true })) continue;
    const style = getComputedStyle(list);
    if (style.textOverflow === "ellipsis") continue;
    pen.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    const value = list.selectedOptions[0]?.textContent?.trim() ?? "";
    const room =
      list.clientWidth -
      Number.parseFloat(style.paddingLeft) -
      Number.parseFloat(style.paddingRight);
    const over = pen.measureText(value).width - room;
    if (over > 2)
      defects.push({ kind: "cut", by: Math.round(over), what: `“${value}”`, where: name(list) });
  }
  const seen = new Set<string>();
  return defects.filter((item) => {
    const key = `${item.kind}${item.what}${item.where}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

async function open(page: Page, locale: "fr" | "en", filled: boolean): Promise<string> {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.addInitScript(
    ([lang, expert]) => {
      localStorage.setItem("proofcore.locale", lang ?? "fr");
      localStorage.setItem("proofcore.ui-mode.v1", expert ?? "simple");
    },
    [locale, filled ? "studio" : "simple"]
  );
  await page.goto("/signup");
  const stamp = `${Date.now()}${Math.round(Math.random() * 1e6)}`;
  return await page.evaluate(
    async ({ long, stamp, password, filled, fixture }) => {
      const send = async (path: string, body: unknown) => {
        const answer = await fetch(path, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        });
        if (!answer.ok) throw new Error(`${path}: ${answer.status} ${await answer.text()}`);
        return await answer.json();
      };
      await send("/api/auth/sign-up/email", {
        name: filled ? long.name : "Ada Lovelace",
        email: filled
          ? `maximilienne.alexandrine.vandenbroucke.${stamp}@transformation-numerique.example`
          : `ada.${stamp}@example.test`,
        password,
        ...(filled ? { workspace: long.workspace } : {}),
      });
      const session = await (await fetch("/api/auth/session")).json();
      const workspaceId = session.workspaceId ?? session.workspaces?.[0]?.id;
      if (!filled) return "";
      const made = await send("/api/v1/projects", {
        workspaceId,
        name: long.site,
        baseUrl: long.url,
        environment: "staging",
      });
      await send("/api/v1/flow/scenarios", {
        workspaceId,
        // The longest name the API takes. A refusal must stop the test: it used to be a
        // warning, and the screen was then measured without any scenario on it.
        name: long.site.slice(0, 80),
        target: long.url,
        steps: [{ id: "open", kind: "navigate", label: long.site.slice(0, 80), value: long.url }],
      });
      await send("/api/v1/audits", { workspaceId, url: fixture });
      return made.project.id as string;
    },
    { long: LONG, stamp, password: PASSWORD, filled, fixture: `${API_ORIGIN}/__fixture/` }
  );
}

async function settle(page: Page): Promise<void> {
  await page.waitForLoadState("networkidle", { timeout: 6_000 }).catch(() => undefined);
  await page.evaluate(() => document.fonts.ready);
  await page
    .getByRole("dialog", { name: /cookies/i })
    .getByRole("button", { name: /^(refuser|decline|reject)/i })
    .click({ timeout: 300 })
    .catch(() => undefined);
}

for (const filled of [false, true]) {
  for (const locale of ["fr", "en"] as const) {
    test(`${filled ? "filled, long names" : "empty"}, ${locale}: every text and control stays in its frame`, async ({
      page,
    }) => {
      test.setTimeout(900_000);
      const project = await open(page, locale, filled);
      const lines: string[] = [];
      const file = `${REPORT}/${filled ? "filled" : "empty"}-${locale}.txt`;
      await mkdir(REPORT, { recursive: true });
      const read = async (label: string, width: number) => {
        for (const theme of ["dark", "light"]) {
          await page.evaluate((value) => {
            document.documentElement.dataset.theme = value;
          }, theme);
          for (const item of await page.evaluate(measure)) {
            lines.push(
              `${label} @${width} ${theme}: ${item.kind} +${item.by}px ${item.what} in ${item.where}`
            );
          }
        }
        // Written as it goes: a run that stops half-way still says what it saw.
        await writeFile(file, lines.join("\n"));
      };

      for (const screen of SCREENS) {
        if (screen.includes(":project") && !project) continue;
        await page.setViewportSize({ width: 1440, height: 900 });
        await page.goto(screen.replace(":project", project), { waitUntil: "load" });
        await settle(page);
        // An empty page, or the sign-in screen, has no defect to show: it must be the screen.
        await expect(page.locator(".app-shell #main"), screen).not.toBeEmpty();
        for (const width of WIDTHS) {
          await page.setViewportSize({ width, height: 900 });
          await page.waitForTimeout(120);
          await read(screen, width);
        }
      }

      // What opens over a screen carries the longest names of the account.
      await page.goto("/app/settings", { waitUntil: "load" });
      await settle(page);
      for (const width of WIDTHS) {
        await page.setViewportSize({ width, height: 900 });
        const menu = page.locator(
          width > 1023 ? ".app-account-wrap > button" : ".app-menu-trigger"
        );
        if (!(await menu.isVisible())) continue;
        await menu.click();
        await page.waitForTimeout(350);
        await read("menu", width);
        if (width > 1023) await menu.click();
        else await page.keyboard.press("Escape");
      }

      expect(lines, lines.slice(0, 40).join("\n")).toEqual([]);
    });
  }
}
