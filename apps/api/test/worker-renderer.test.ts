import { describe, expect, it } from "vitest";
import { workerRenderer } from "../src/worker-renderer.js";

/**
 * The Worker renderer must not invent a DOM. It rebuilds a minimal document from what
 * `browsePage` actually observed: title, headings, links and visible text. The scanner
 * then reads those links to crawl a single-page application.
 */

const renderedHtml = `<!doctype html><html><head><title>LauriaX World</title></head>
<body><main><h1>Bienvenue</h1><a href="/login">Connexion</a><a href="/signup">Inscription</a>
<form><input id="email" type="email" placeholder="vous@exemple.fr"><input id="pw" type="password"></form>
</main></body></html>`;

function response(body: string, status = 200) {
  return new Response(body, {
    status,
    headers: { "content-type": "text/html" },
  });
}

describe("Worker renderer", () => {
  it("turns an observed browser page into a document the scanner can crawl", async () => {
    const fetchImpl = (async (url: string | URL | Request) => {
      const target = String(url);
      if (target.includes("/browser-rendering/content")) return response(renderedHtml);
      if (target.includes("/browser-rendering/screenshot")) return response("png");
      return response(renderedHtml);
    }) as unknown as typeof fetch;

    const renderer = workerRenderer(undefined, {
      CF_ACCOUNT_ID: "account",
      CF_BROWSER_TOKEN: "token",
    });
    // The renderer uses the module's own fetch; inject it through the global for this test.
    const original = globalThis.fetch;
    globalThis.fetch = fetchImpl;
    try {
      const view = await renderer.render({ url: "https://lauriax.com/" });
      expect(view).not.toBeNull();
      expect(view?.basis).toBe("rendered_dom");
      expect(view?.html).toContain('href="https://lauriax.com/login"');
      expect(view?.html).toContain("Connexion");
      // A JavaScript login form has no action: the rebuilt document must still carry its
      // password field, or login detection concludes the protected site is public.
      expect(view?.html).toContain('<form method="get">');
      expect(view?.html).toContain('type="password"');
      expect(view?.html).toContain('name="pw"');
    } finally {
      globalThis.fetch = original;
    }
  });

  it("returns null when no browser rendered the page", async () => {
    const original = globalThis.fetch;
    globalThis.fetch = (async () => response("shell")) as unknown as typeof fetch;
    try {
      const renderer = workerRenderer(undefined, {});
      expect(await renderer.render({ url: "https://example.com/" })).toBeNull();
    } finally {
      globalThis.fetch = original;
    }
  });

  it("crawls past the thirtieth link of a rendered single-page app", async () => {
    // A real navigation holds more than 30 entries. While the reader capped at 30, a
    // 17-page site looked like a one-page site: the crawl had nothing left to follow.
    const links = Array.from(
      { length: 45 },
      (_, index) => `<li><a href="/section-${index + 1}">Section ${index + 1}</a></li>`
    ).join("");
    const page = `<!doctype html><html><head><title>Large</title></head><body><main><ul>${links}</ul></main></body></html>`;
    const original = globalThis.fetch;
    globalThis.fetch = (async (url: string | URL | Request) =>
      String(url).includes("/screenshot")
        ? response("png")
        : response(page)) as unknown as typeof fetch;
    try {
      const renderer = workerRenderer(undefined, {
        CF_ACCOUNT_ID: "account",
        CF_BROWSER_TOKEN: "token",
      });
      const view = await renderer.render({ url: "https://large.example/" });
      const found = [
        ...(view?.html ?? "").matchAll(/href="(https:\/\/large\.example\/section-\d+)"/g),
      ];
      expect(found).toHaveLength(45);
    } finally {
      globalThis.fetch = original;
    }
  });
});
