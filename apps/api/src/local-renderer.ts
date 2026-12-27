/**
 * The scan's browser on the Node server: this machine's Chromium.
 *
 * Node-only on purpose: it imports the CDP adapter through `node:child_process`. The Worker
 * entry never imports this file; `node.ts` injects it into the services, exactly like the
 * local scenario runner. What happens in the tabs is in `session-renderer.ts`, shared with
 * the hosted deployment.
 */
import { browsers } from "@proofcore/adapter-browser";
import type { PageRenderer, VisitPage } from "@proofcore/core";
import { adaptiveLimit, browserLimits } from "./browser-capacity.js";
import { Places } from "./places.js";
import { createSessionRenderer, reachable } from "./session-renderer.js";

type LocalPage = Awaited<ReturnType<typeof browsers.open>>["page"];

/**
 * The customers' sessions this machine's Chromium serves at once. Each one is a few tabs with
 * their own memory: past what the machine can carry, a scan waits its turn instead of slowing
 * them all.
 */
export const browserPlaces: Places & { limit: () => number } = (() => {
  const limit: () => number = adaptiveLimit(browserLimits(), () => places.taken);
  const places: Places = new Places(limit);
  return Object.assign(places, { limit });
})();

/** The gestures of a visit, on this machine's Chromium. */
async function visitPage(page: LocalPage, allowPrivate: boolean): Promise<VisitPage> {
  let readOnly = false;
  let first = true;
  await page.guardRequests(
    (request) =>
      reachable(request.url, allowPrivate) && (!readOnly || /^(GET|HEAD)$/i.test(request.method))
  );
  return {
    async goto(url, timeoutMs, options) {
      // The scan has just read this page in the same session: without this, the first
      // visit would be timed on files that are already here.
      await page.setCache(!first);
      const state = await page.navigate(url, {
        timeoutMs,
        settle: false,
        readyMs: options?.glance ? 3_500 : 8_000,
      });
      // A page that polls or keeps a connection open never goes quiet: stop waiting early.
      await page.settle(350, options?.glance ? 1_200 : first ? 4_000 : 1_800);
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

const chromium = {
  open: (sessionOf?: string) =>
    browsers.open({
      url: "about:blank",
      headless: true,
      timeoutMs: 25_000,
      ...(sessionOf === undefined ? { isolated: true } : { sessionOf }),
    }),
  close: (id: string) => browsers.close(id),
  visitPage,
};

/**
 * The renderer injected into the scanner by the local Node server.
 *
 * Used directly it shares one anonymous tab. An audit takes a `session()`: its own cookies and
 * storage, so a sign-in made for one customer is never there for the next.
 */
export const localRenderer: PageRenderer = {
  ...createSessionRenderer(chromium),
  async session() {
    let place: Promise<() => void> | null = null;
    let returning = false;
    const free = async () => {
      const held = place;
      place = null;
      (await held?.catch(() => null))?.();
    };
    // The place is taken with the first tab, not with the session: a site that does not
    // answer, or a page that needs no browser, never makes anyone wait for one.
    const own = createSessionRenderer({
      ...chromium,
      async open(sessionOf?: string) {
        place ??= browserPlaces.take({ returning });
        try {
          await place;
        } catch (error) {
          place = null;
          throw error;
        }
        return chromium.open(sessionOf);
      },
    });
    return {
      ...own,
      async pause() {
        await own.close();
        // Whoever was already being served does not start again at the end of the line.
        returning = true;
        await free();
      },
      async resume() {
        place ??= browserPlaces.take({ returning });
        await place;
      },
      async close() {
        try {
          await own.close();
        } finally {
          await free();
        }
      },
    };
  },
};
