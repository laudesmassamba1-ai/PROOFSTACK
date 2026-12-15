import { expect, type Page, test } from "@playwright/test";

/**
 * Nothing on a public page leaves the window or the frame it was put in.
 *
 * Three defects are looked for, at six widths and in both languages:
 *
 *  1. the page itself slides sideways;
 *  2. a visible element crosses the edge of the window;
 *  3. a line of text leaves the framed box that holds it (a button, a card, a field), or is
 *     cut by a box that hides what is too long.
 *
 * A region meant to scroll sideways is not a defect, nor is a drawing hidden from readers.
 */
const WIDTHS = [1440, 1280, 1024, 768, 390, 360] as const;
const PATHS = [
  "/",
  "/product",
  "/pricing",
  "/world",
  "/flow",
  "/exit",
  "/fail",
  "/clean",
  "/offense",
  "/docs",
  "/security",
  "/download",
  "/changelog",
  "/support",
  "/legal/terms",
  "/legal/notice",
  "/legal/sales",
  "/legal/privacy",
  "/legal/cookies",
  "/forgot-password",
  "/reset-password",
  "/nowhere",
  "/signup?plan=team",
  "/signin",
] as const;

test.skip(({ isMobile }) => isMobile, "the widths are set here, once per language");

/** Runs in the page: one line per element that does not stay where it was put. */
function spills(): string[] {
  const EDGE = 1.5;
  const view = document.documentElement.clientWidth;
  const found = new Set<string>();
  const name = (element: Element) =>
    `${element.tagName.toLowerCase()}.${(element.getAttribute("class") ?? "").split(" ").slice(0, 2).join(".")}`;

  const slide = document.documentElement.scrollWidth - view;
  if (slide > 0) found.add(`page: ${slide} px too wide`);

  const shown = (element: Element) =>
    element.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  /** Drawings, texts for screen readers only, and regions one is meant to push sideways. */
  const exempt = (element: Element): boolean => {
    for (let at: Element | null = element; at && at !== document.body; at = at.parentElement) {
      if (at.getAttribute("aria-hidden") === "true" || at.matches(".sr-only")) return true;
      const style = getComputedStyle(at);
      if (style.overflowX === "auto" || style.overflowX === "scroll") return true;
      if (style.clipPath === "inset(50%)" || style.clip === "rect(0px, 0px, 0px, 0px)") return true;
    }
    return false;
  };
  const framed = (style: CSSStyleDeclaration) =>
    (style.backgroundColor !== "rgba(0, 0, 0, 0)" && style.backgroundColor !== "transparent") ||
    (style.borderLeftWidth !== "0px" && style.borderRightWidth !== "0px");

  for (const element of document.body.querySelectorAll("*")) {
    if (!shown(element) || exempt(element)) continue;
    const box = element.getBoundingClientRect();
    if (box.width < 2 || box.height < 2) continue;
    if (box.right > view + EDGE || box.left < -EDGE)
      found.add(`${name(element)}: ${Math.round(box.left)}..${Math.round(box.right)} in ${view}`);
  }

  const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = texts.nextNode(); node; node = texts.nextNode()) {
    const parent = node.parentElement;
    const words = node.textContent?.trim() ?? "";
    if (!parent || !words || !shown(parent) || exempt(parent)) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    const lines = [...range.getClientRects()].filter((line) => line.width > 1);
    for (let at: Element | null = parent; at && at !== document.body; at = at.parentElement) {
      const style = getComputedStyle(at);
      const cuts = style.overflowX !== "visible" || style.overflowY !== "visible";
      const frame = framed(style);
      if ((!cuts && !frame) || style.display === "inline") continue;
      const box = at.getBoundingClientRect();
      for (const line of lines) {
        const side = Math.max(line.right - box.right, box.left - line.left);
        // A line box is taller than its letters: half of the leading is not a defect.
        const slack = line.height * 0.25;
        const down = Math.max(line.bottom - box.bottom, box.top - line.top) - slack;
        if (side > EDGE || down > EDGE)
          found.add(
            `"${words.slice(0, 40)}" leaves ${name(at)} by ${Math.round(Math.max(side, down))} px`
          );
      }
      if (frame) break;
    }
  }
  return [...found];
}

async function open(page: Page, path: string): Promise<void> {
  await page.goto(path, { waitUntil: "load" });
  await page.locator("h1").first().waitFor();
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(() => {
    for (const details of document.querySelectorAll("details")) details.open = true;
  });
  await page.waitForTimeout(250);
}

for (const locale of ["fr", "en"] as const) {
  test(`public pages keep everything inside its frame, in ${locale}`, async ({ page }) => {
    test.setTimeout(600_000);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.addInitScript((value) => {
      window.localStorage.setItem("proofcore.locale", value);
      window.localStorage.setItem("proofcore.cookies", "declined");
    }, locale);

    const defects: string[] = [];
    for (const path of PATHS) {
      await page.setViewportSize({ width: WIDTHS[0], height: 900 });
      await open(page, path);
      for (const width of WIDTHS) {
        // Resized, not reloaded: a layout must also recover from a change of window.
        await page.setViewportSize({ width, height: width < 700 ? 780 : 900 });
        await page.waitForTimeout(200);
        for (const defect of await page.evaluate(spills))
          defects.push(`${path} ${width}: ${defect}`);
      }
    }

    // The menus float over the page: they have their own way of leaving the window.
    await open(page, "/product");
    await page.setViewportSize({ width: 1024, height: 900 });
    await page.locator('[aria-controls="nav-modules"]').click();
    await page.waitForTimeout(250);
    for (const defect of await page.evaluate(spills)) defects.push(`modules menu: ${defect}`);
    await page.keyboard.press("Escape");
    await page.setViewportSize({ width: 360, height: 780 });
    await page.locator('[aria-controls="mobile-nav"]').click();
    await page.waitForTimeout(300);
    for (const defect of await page.evaluate(spills)) defects.push(`phone menu: ${defect}`);

    expect(defects, defects.join("\n")).toEqual([]);
  });
}
