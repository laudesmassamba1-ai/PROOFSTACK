import { buildSnapshotExpression } from "@proofcore/adapter-browser/page-script";
import type { VisitPage, VisitRequest } from "@proofcore/core";
import { reachable, type SessionPage, type TabHost } from "./session-renderer.js";

/**
 * The gestures of a visit over Puppeteer, for the Cloudflare Worker.
 *
 * Same contract as the local Chromium adapter in `local-renderer.ts`; the visit itself is the
 * engine's and does not know which of the two it runs on.
 */

/** The part of a Puppeteer page a visit needs. Structural, so it can run on either build. */
export interface PuppeteerPage {
  goto(url: string, options: Record<string, unknown>): Promise<{ status(): number } | null>;
  evaluate(expression: string): Promise<unknown>;
  setViewport(size: Record<string, unknown>): Promise<unknown>;
  setRequestInterception(on: boolean): Promise<void>;
  screenshot(options: Record<string, unknown>): Promise<unknown>;
  mouse: {
    click(x: number, y: number): Promise<void>;
    wheel(options: { deltaY: number }): Promise<void>;
  };
  keyboard: { press(key: string): Promise<void>; type(text: string): Promise<void> };
  // biome-ignore lint/suspicious/noExplicitAny: Puppeteer types each event separately
  on(event: string, handler: (value: any) => void): unknown;
}

interface PuppeteerRequest {
  url(): string;
  method(): string;
  resourceType(): string;
  failure?(): { errorText: string } | null;
  continue(): Promise<void>;
  abort(reason?: string): Promise<void>;
}

/** The part of a Puppeteer browser a session needs. */
export interface PuppeteerBrowser {
  newPage(): Promise<unknown>;
  close(): Promise<void>;
}

interface PuppeteerTab extends PuppeteerPage {
  url(): string;
  click(selector: string): Promise<void>;
  close(): Promise<void>;
  cookies(): Promise<
    {
      name: string;
      value: string;
      domain: string;
      path: string;
      secure: boolean;
      httpOnly: boolean;
    }[]
  >;
  setCookie(...cookies: Record<string, unknown>[]): Promise<void>;
}

type HostedPage = SessionPage & { tab: PuppeteerTab };

/** The tabs of one hosted browser. They share its cookies: that is the session. */
export function puppeteerTabs(browser: () => Promise<PuppeteerBrowser>): TabHost<HostedPage> {
  const open = new Map<string, PuppeteerTab>();
  return {
    async open() {
      const tab = (await (await browser()).newPage()) as PuppeteerTab;
      const id = crypto.randomUUID();
      open.set(id, tab);
      return { id, page: sessionPage(tab) };
    },
    async close(id) {
      const tab = open.get(id);
      open.delete(id);
      await tab?.close();
    },
    visitPage: (page, allowPrivate) => puppeteerVisitPage(page.tab, allowPrivate),
  };
}

function sessionPage(tab: PuppeteerTab): HostedPage {
  let network: { url: string; method: string; status: number; type: string }[] = [];
  const record = (request: PuppeteerRequest, status: number) => {
    if (network.length >= 400) return;
    network.push({
      url: request.url().slice(0, 500),
      method: request.method(),
      type: request.resourceType(),
      status,
    });
  };
  tab.on("response", (response: { status(): number; request(): PuppeteerRequest }) =>
    record(response.request(), response.status())
  );
  tab.on("requestfailed", (request: PuppeteerRequest) => record(request, 0));
  return {
    tab,
    get url() {
      return tab.url();
    },
    get network() {
      return network;
    },
    async navigate(url, options) {
      network = [];
      const timeout = options.timeoutMs ?? 20_000;
      const response = await tab
        .goto(url, { waitUntil: "networkidle2", timeout })
        .catch((error: unknown) => {
          // A page that polls never goes quiet. It is there all the same: read it.
          if (error instanceof Error && /timeout/i.test(error.message)) return null;
          throw error;
        });
      return { status: response?.status() ?? null, url: tab.url() };
    },
    evaluateScript: (expression) => tab.evaluate(expression),
    async screenshot({ quality }) {
      const data = await tab.screenshot({ type: "jpeg", quality, encoding: "base64" });
      return { data: Buffer.from(String(data), "base64"), mimeType: "image/jpeg" };
    },
    snapshot: (options) => tab.evaluate(buildSnapshotExpression(options)),
    click: ({ selector }) => tab.click(selector),
    cookies: () => tab.cookies(),
    setCookies: (cookies) => tab.setCookie(...cookies),
  };
}

export async function puppeteerVisitPage(
  page: PuppeteerPage,
  allowPrivate = false
): Promise<VisitPage> {
  let readOnly = false;
  const errors: { message: string; source?: string }[] = [];
  const refused: { method: string; url: string }[] = [];
  let requests: VisitRequest[] = [];

  await page.setRequestInterception(true);
  page.on("request", (request: PuppeteerRequest) => {
    const read = /^(GET|HEAD)$/i.test(request.method());
    if (reachable(request.url(), allowPrivate) && (!readOnly || read)) {
      void request.continue().catch(() => undefined);
      return;
    }
    if (!read) refused.push({ method: request.method(), url: request.url().slice(0, 500) });
    void request.abort("blockedbyclient").catch(() => undefined);
  });
  const record = (request: PuppeteerRequest, status: number, failed = false) => {
    if (requests.length >= 400) return;
    requests.push({
      url: request.url().slice(0, 500),
      method: request.method(),
      type: request.resourceType(),
      status,
      ...(failed ? { failed: true } : {}),
      ...(failed && /ERR_ABORTED/.test(request.failure?.()?.errorText ?? "")
        ? { canceled: true }
        : {}),
    });
  };
  page.on("response", (response: { status(): number; request(): PuppeteerRequest }) =>
    record(response.request(), response.status())
  );
  page.on("requestfailed", (request: PuppeteerRequest) => record(request, 0, true));
  page.on("pageerror", (error: unknown) => {
    if (errors.length < 50) {
      // The first address in the stack is the script that raised the error.
      const source =
        error instanceof Error
          ? error.stack?.match(/https?:\/\/[^\s):]+(?::\d+)?\/[^\s):]*/)?.[0]
          : undefined;
      errors.push({
        ...(source ? { source } : {}),
        message: (error instanceof Error ? error.message : String(error)).slice(0, 500),
      });
    }
  });

  return {
    async goto(url, timeoutMs) {
      requests = [];
      const response = await page.goto(url, { waitUntil: "load", timeout: timeoutMs });
      await new Promise((resolve) => setTimeout(resolve, 900));
      return { status: response?.status() ?? null };
    },
    evaluate: (expression) => page.evaluate(expression),
    click: (x, y) => page.mouse.click(x, y),
    press: (key) => page.keyboard.press(key),
    type: (text) => page.keyboard.type(text),
    wheel: (deltaY) => page.mouse.wheel({ deltaY }),
    async viewport({ width, height, mobile }) {
      await page.setViewport({ width, height, isMobile: mobile, deviceScaleFactor: 1 });
    },
    async picture() {
      const data = await page.screenshot({ type: "jpeg", quality: 58, encoding: "base64" });
      if (typeof data !== "string" || data.length > 540_000) return null;
      return `data:image/jpeg;base64,${data}`;
    },
    async readOnly() {
      readOnly = true;
    },
    events: () => ({ errors: [...errors], requests: [...requests], refused: [...refused] }),
  };
}
