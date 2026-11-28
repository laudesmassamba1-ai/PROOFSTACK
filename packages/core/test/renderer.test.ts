import { createServer, type Server } from "node:http";
import { afterEach, describe, expect, it } from "vitest";
import { detectLoginWall, isClientShell, type PageRenderer, scanPage } from "../src/page-scan.js";
import { auditSite } from "../src/site-audit.js";

/**
 * A single-page application serves one empty HTML shell for every route. Its links and
 * login form exist only after JavaScript runs. A scan that reads only the response finds
 * one page and no login; a scan with a renderer reads the DOM a visitor actually sees.
 *
 * These tests use a fake renderer so the contract is deterministic: the real Chromium is
 * injected by the Node server, exactly like the interactive browser.
 */

let server: Server | null = null;

const SHELL = `<!doctype html><html lang="en"><head><title>App</title>
<script type="module" src="/app.js"></script></head>
<body><div id="root"></div></body></html>`;

const RENDERED = `<!doctype html><html lang="en"><head><title>App</title></head>
<body><main><h1>Dashboard</h1>
<a href="/settings">Settings</a><a href="/login">Sign in</a>
<form action="/login" method="post"><input name="email" type="email">
<input name="password" type="password"><button>Sign in</button></form>
</main></body></html>`;

async function serve(html: string = SHELL): Promise<string> {
  server = createServer((_request, response) => {
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    response.end(html);
  });
  await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("no port");
  return `http://127.0.0.1:${address.port}`;
}

afterEach(async () => {
  await new Promise<void>((resolve) => {
    if (!server) return resolve();
    server.close(() => resolve());
    server = null;
  });
});

const renderer = (
  html: string,
  calls: string[],
  finalUrl?: (inputUrl: string) => string
): PageRenderer => ({
  async render(input) {
    calls.push(input.url);
    return {
      html,
      finalUrl: finalUrl ? finalUrl(input.url) : input.url,
      status: 200,
      basis: "rendered_dom",
    };
  },
});

describe("browser rendering for client-side sites", () => {
  it("recognises a shell that needs a browser", () => {
    expect(isClientShell(SHELL)).toBe(true);
    expect(isClientShell(RENDERED)).toBe(false);
    // A short login screen with a real form is content, not an empty shell.
    expect(
      isClientShell(
        `<html><head><title>Sign in</title><script src="/app.js"></script></head><body><form><input type="email"><input type="password"><button>Sign in</button></form></body></html>`
      )
    ).toBe(false);
  });

  it("measures the rendered DOM instead of the empty shell", async () => {
    const base = await serve();
    const calls: string[] = [];
    const result = await scanPage(`${base}/`, {
      allowPrivate: true,
      renderer: renderer(RENDERED, calls),
    });
    expect(calls).toHaveLength(1);
    expect(result.clientRendered).toBe(false);
    const dom = result.findings.find((item) => item.id === "rendered_dom");
    expect(dom?.status).toBe("PASS");
    expect(dom?.observed).toContain("JavaScript-rendered");
    // The rendered form is a real journey entry point, not an empty page.
    expect(result.findings.some((item) => item.module === "flow")).toBe(true);
  });

  it("keeps a rendered DOM that is shorter than a heavy inline shell but has real content", async () => {
    // React hydration can replace a large inline shell with a smaller DOM: markup length is
    // not a measure of content, and ignoring the render would leave the page unmeasured.
    const heavyShell = `<!doctype html><html lang="en"><head><title>App</title><style>${".x{color:#123456}".repeat(400)}</style><script src="/app.js"></script></head><body><div id="root">Loading the application</div></body></html>`;
    expect(heavyShell.length).toBeGreaterThan(RENDERED.length);
    const base = await serve(heavyShell);
    const calls: string[] = [];
    const result = await scanPage(`${base}/`, {
      allowPrivate: true,
      renderer: renderer(RENDERED, calls),
    });
    expect(calls).toHaveLength(1);
    const dom = result.findings.find((item) => item.id === "rendered_dom");
    expect(dom?.status).toBe("PASS");
    expect(result.findings.find((item) => item.id === "headings")?.status).toBe("PASS");
  });

  it("crawls the links that only exist in the rendered DOM", async () => {
    const base = await serve();
    const calls: string[] = [];
    const result = await auditSite({
      url: `${base}/`,
      allowPrivate: true,
      crawl: { maxPages: 10, maxDepth: 2 },
      renderer: renderer(RENDERED, calls),
    });
    const paths = result.site.pages.map((page) => new URL(page.url).pathname);
    expect(paths).toContain("/settings");
    expect(paths).toContain("/login");
    expect(calls.length).toBeGreaterThan(1);
  });

  it("detects a login wall whose link only exists in the rendered DOM", async () => {
    const base = await serve();
    const calls: string[] = [];
    const wall = await detectLoginWall(`${base}/`, {
      allowPrivate: true,
      timeoutMs: 10_000,
      renderer: renderer(RENDERED, calls, (url) => `${url.replace(/\/$/, "")}/login`),
    });
    expect(calls.length).toBeGreaterThan(0);
    expect(wall.detected).toBe(true);
    expect(wall.loginUrl).toContain("/login");
  });

  it("renders the login link target when a SPA serves a shell for /login", async () => {
    const base = await serve();
    const calls: string[] = [];
    // Every server route is the same shell; only the renderer knows which URL shows a form.
    const wall = await detectLoginWall(`${base}/`, {
      allowPrivate: true,
      timeoutMs: 10_000,
      renderer: {
        async render(input) {
          calls.push(input.url);
          if (input.url.endsWith("/login")) {
            return {
              html: RENDERED,
              finalUrl: input.url,
              status: 200,
              basis: "rendered_dom",
            };
          }
          return {
            html: `<!doctype html><html><body><iframe src="/home.html"></iframe><script src="/app.js"></script></body></html>`,
            finalUrl: input.url,
            status: 200,
            basis: "rendered_dom",
          };
        },
      },
    });
    expect(calls.some((url) => url.endsWith("/login"))).toBe(true);
    expect(wall.detected).toBe(true);
    expect(wall.loginUrl).toContain("/login");
  });

  it("uses the browser sign-in path when the renderer provides one", async () => {
    const base = await serve();
    let signed = false;
    const result = await scanPage(`${base}/`, {
      allowPrivate: true,
      renderer: {
        ...renderer(SHELL, []),
        async signIn(input) {
          signed = true;
          expect(input.email).toBe("user@example.com");
          return { ok: true, landedOn: `${base}/dashboard`, cookie: "sid=ok", reason: null };
        },
      },
      login: { url: `${base}/login`, email: "user@example.com", password: "secret" },
    });
    expect(signed).toBe(true);
    expect(result.login?.ok).toBe(true);
  });

  it("keeps the server response when no renderer is available", async () => {
    const base = await serve();
    const result = await scanPage(`${base}/`, { allowPrivate: true });
    expect(result.clientRendered).toBe(true);
    const dom = result.findings.find((item) => item.id === "rendered_dom");
    expect(dom?.status).toBe("WARN");
  });
});
