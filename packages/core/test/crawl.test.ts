import { createServer, type Server } from "node:http";
import { afterEach, describe, expect, it } from "vitest";
import { crawlSite, normalizeUrl, parseRobots, readLinks, readTitle } from "../src/crawl.js";
import type { PageRenderer } from "../src/page-scan.js";

/**
 * The crawler against a real multi-page server.
 *
 * The behaviours that matter are the ones a one-page scan cannot have: depth, dedupe,
 * robots, the never-follow list, and honest reporting when a limit stopped the crawl.
 */

let server: Server | null = null;

const SITE: Record<string, string> = {
  "/": `<html><head><title>Home</title></head><body>
        <a href="/about">About</a> <a href="/pricing">Pricing</a> <a href="/about#team">Team</a>
        <a href="/broken">Broken</a> <a href="/logout">Log out</a> <a href="/sso">SSO</a>
        <a href="https://elsewhere.example/x">Elsewhere</a>
      </body></html>`,
  "/about": `<html><head><title>About</title></head><body>
        <a href="/">Home</a> <a href="/deep/page">Deep</a></body></html>`,
  "/pricing": `<html><head><title>Pricing</title></head><body>
        <a href="/about">About</a> <img src="/logo.png" /></body></html>`,
  "/deep/page": `<html><head><title>Deep</title></head><body>nothing here</body></html>`,
};

async function serveSite(): Promise<string> {
  let port = 0;
  server = createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    if (url.pathname === "/robots.txt") {
      response.writeHead(200, { "content-type": "text/plain" });
      response.end("User-agent: *\nDisallow: /private\nCrawl-delay: 0\n");
      return;
    }
    if (url.pathname === "/sitemap.xml") {
      response.writeHead(200, { "content-type": "application/xml" });
      response.end(`<?xml version="1.0"?><urlset>
        <url><loc>http://127.0.0.1:${port}/about</loc></url>
      </urlset>`);
      return;
    }
    if (url.pathname === "/sso") {
      // Same machine, other origin: a real external redirect without the network.
      response.writeHead(302, { location: `http://localhost:${port}/external-login` });
      response.end();
      return;
    }
    if (url.pathname === "/external-login") {
      response.writeHead(200, { "content-type": "text/html" });
      response.end("<html><title>Provider login</title></html>");
      return;
    }
    if (url.pathname === "/private") {
      response.writeHead(200, { "content-type": "text/html" });
      response.end("<html><title>Private</title></html>");
      return;
    }
    const html = SITE[url.pathname];
    if (html) {
      response.writeHead(200, {
        "content-type": "text/html; charset=utf-8",
        "set-cookie": "sid=secret-value; Path=/; HttpOnly; Secure; SameSite=Lax",
      });
      response.end(html);
      return;
    }
    response.writeHead(404, { "content-type": "text/html" });
    response.end("<html><title>Not found</title></html>");
  });
  await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("no port");
  port = address.port;
  return `http://127.0.0.1:${port}`;
}

afterEach(async () => {
  await new Promise<void>((resolve) => {
    if (!server) return resolve();
    server.close(() => resolve());
    server = null;
  });
});

describe("parsing", () => {
  it("reads robots for our agent and ignores rules aimed at others", () => {
    const robots = parseRobots(
      [
        "User-agent: Googlebot",
        "Disallow: /google",
        "",
        "User-agent: *",
        "Disallow: /admin",
        "Crawl-delay: 2",
      ].join("\n")
    );
    expect(robots.disallow).toEqual(["/admin"]);
    expect(robots.crawlDelayMs).toBe(2000);
  });

  it("normalises fragments, query order and trailing slashes", () => {
    expect(normalizeUrl("https://x.example/a/?b=2&a=1#frag")).toBe("https://x.example/a?a=1&b=2");
    expect(normalizeUrl("https://x.example/")).toBe("https://x.example/");
  });

  it("keeps a route fragment but folds an ordinary anchor", () => {
    expect(normalizeUrl("https://x.example/#/messages")).toBe("https://x.example/#/messages");
    expect(normalizeUrl("https://x.example/#!/messages")).toBe("https://x.example/#!/messages");
    expect(normalizeUrl("https://x.example/page#team")).toBe("https://x.example/page");
  });

  it("follows #/ links as screens and never follows a #section anchor", () => {
    const { internal } = readLinks(
      '<a href="#/messages">m</a><a href="#/profil">p</a><a href="#team">t</a>',
      "https://spa.example/",
      "https://spa.example"
    );
    expect(internal).toEqual(["https://spa.example/#/messages", "https://spa.example/#/profil"]);
    const off = readLinks(
      '<a href="#/messages">m</a>',
      "https://spa.example/",
      "https://spa.example",
      false
    );
    expect(off.internal).toEqual([]);
  });

  it("splits internal and external links and drops non-http schemes", () => {
    const { internal, external } = readLinks(
      `<a href="/a">a</a><a href="#x">x</a><a href="mailto:a@b.c">m</a><a href="https://other.example/z">z</a>`,
      "https://site.example/page",
      "https://site.example"
    );
    expect(internal).toEqual(["https://site.example/a"]);
    expect(external).toEqual(["https://other.example/z"]);
  });

  it("follows a same-origin iframe, where a shell hides its real navigation", () => {
    const { internal, external } = readLinks(
      '<iframe src="/app"></iframe><iframe src="https://video.example/embed"></iframe>',
      "https://site.example/",
      "https://site.example"
    );
    expect(internal).toEqual(["https://site.example/app"]);
    expect(external).toEqual(["https://video.example/embed"]);
  });

  it("collapses whitespace in titles", () => {
    expect(readTitle("<title>\n  A   page \n</title>")).toBe("A page");
    expect(readTitle("<html></html>")).toBeNull();
  });
});

/**
 * A hash-routed application: the server answers one document for every screen, and the
 * member pages exist only once the fragment has been rendered.
 */
const APP_SHELL = (extra = "") =>
  `<!doctype html><html><head><title>App</title></head><body>
    <nav><a href="#/messages">Messages</a><a href="#/profil">Profil</a>
    <a href="#team">Team</a><a href="#!/reglages">Réglages</a></nav>
    <main>${extra}</main></body></html>`;

const spaFetch = (async (input: RequestInfo | URL) => {
  const url = String(input);
  if (url.endsWith("/robots.txt") || url.endsWith("/sitemap.xml")) {
    return new Response("", { status: 404 });
  }
  return new Response(APP_SHELL(), {
    status: 200,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}) as typeof fetch;

const routeRenderer: PageRenderer = {
  async render(input) {
    const hash = new URL(input.url).hash || "#/";
    return {
      html: APP_SHELL(`<h1>${hash}</h1>`),
      finalUrl: input.url,
      status: 200,
      basis: "rendered_dom",
    };
  },
};

describe("in-document routes", () => {
  it("crawls the screens a hash-routed site only shows through the fragment", async () => {
    const result = await crawlSite("https://spa.example/", {
      fetchImpl: spaFetch,
      renderer: routeRenderer,
      maxPages: 10,
    });
    const hashes = result.pages.map((page) => new URL(page.url).hash);
    expect(hashes).toContain("#/messages");
    expect(hashes).toContain("#/profil");
    expect(hashes).toContain("#!/reglages");
    // A plain anchor is a position in the same document, not a screen to measure.
    expect(hashes).not.toContain("#team");
    // Each screen is measured from its own rendered document, not the shared shell.
    expect(result.pages.find((page) => page.url.endsWith("#/messages"))?.html).toContain(
      "<h1>#/messages</h1>"
    );
    expect(result.pages.find((page) => page.url.endsWith("#/profil"))?.html).toContain(
      "<h1>#/profil</h1>"
    );
  });

  it("reads one page when the caller says fragments are not screens", async () => {
    const result = await crawlSite("https://spa.example/", {
      fetchImpl: spaFetch,
      renderer: routeRenderer,
      hashRoutes: false,
      maxPages: 10,
    });
    expect(result.pages.map((page) => new URL(page.url).hash)).toEqual([""]);
  });
});

describe("crawling a real site", () => {
  it("follows internal links, dedupes fragments, and stops at the depth limit", async () => {
    const base = await serveSite();
    const result = await crawlSite(base, { maxDepth: 1, maxPages: 10 });
    const paths = result.pages.map((page) => new URL(page.url).pathname).sort();
    expect(paths).toContain("/");
    expect(paths).toContain("/about");
    expect(paths).toContain("/pricing");
    expect(paths).toContain("/broken");
    // Depth 1 means the homepage's children are read but not their children.
    expect(paths).not.toContain("/deep/page");
    // The fragment link is the same page.
    expect(paths.filter((path) => path === "/about")).toHaveLength(1);
  });

  it("has no depth budget by default, so a deep page is still read", async () => {
    const base = await serveSite();
    const result = await crawlSite(base, { maxPages: 200 });
    const paths = result.pages.map((page) => new URL(page.url).pathname);
    expect(paths).toContain("/deep/page");
    // The fixture's robots.txt excludes /private, so the crawl is not the whole site;
    // what matters here is that no *depth* budget stopped it.
    expect(result.truncatedBy).toBeNull();
  });

  it("never follows a logout link and honours robots.txt", async () => {
    const base = await serveSite();
    const result = await crawlSite(base, { maxDepth: 2, maxPages: 20 });
    const paths = result.pages.map((page) => new URL(page.url).pathname);
    expect(paths).not.toContain("/logout");
    expect(paths).not.toContain("/private");
  });

  it("does not measure an internal link that redirects to another origin", async () => {
    const base = await serveSite();
    const result = await crawlSite(base, { maxDepth: 2, maxPages: 20 });
    expect(result.pages.map((page) => new URL(page.url).pathname)).not.toContain("/sso");
    expect(result.skipped).toContainEqual(
      expect.objectContaining({
        url: expect.stringContaining("/sso"),
        reason: expect.stringContaining("redirected outside"),
      })
    );
  });

  it("survives a network error without inventing an HTTP response", async () => {
    const base = await serveSite();
    const result = await crawlSite(base, {
      maxDepth: 0,
      maxPages: 2,
      fetchImpl: (async () => {
        throw new Error("getaddrinfo ENOTFOUND");
      }) as typeof fetch,
    });
    // robots.txt and sitemap.xml fail too; the start page must still be reported as
    // status 0 with the network reason rather than crashing on an illegal Response.
    expect(result.pages).toHaveLength(1);
    expect(result.pages[0]?.status).toBe(0);
    expect(result.pages[0]?.error).toContain("getaddrinfo");
  });

  it("records a broken page as an error instead of dropping it", async () => {
    const base = await serveSite();
    const result = await crawlSite(base, { maxDepth: 1, maxPages: 10 });
    const broken = result.pages.find((page) => new URL(page.url).pathname === "/broken");
    expect(broken?.status).toBe(404);
    expect(broken?.error).toBe("HTTP 404");
  });

  it("reports the page limit instead of pretending the crawl was complete", async () => {
    const base = await serveSite();
    const result = await crawlSite(base, { maxDepth: 5, maxPages: 2 });
    expect(result.pages).toHaveLength(2);
    // Reaching the limit is what must be visible: a caller that sees `truncated` knows the
    // report covers part of the site, and the UI can say so instead of implying otherwise.
    expect(result.truncated).toBe(true);
    expect(result.truncatedBy).toBe("pages");
  });

  it("uses the sitemap as seeds and reports it", async () => {
    const base = await serveSite();
    const result = await crawlSite(base, { maxDepth: 0, maxPages: 5 });
    expect(result.sitemap?.found).toBe(true);
    expect(result.robots?.found).toBe(true);
    expect(result.robots?.disallowed).toContain("/private");
  });

  it("does not fetch sitemap seeds outside the origin or path prefix", async () => {
    const base = await serveSite();
    const requested: string[] = [];
    const result = await crawlSite(base, {
      maxDepth: 0,
      maxPages: 10,
      pathPrefix: "/",
      fetchImpl: (async (input: RequestInfo | URL, init?: RequestInit) => {
        requested.push(String(input));
        if (String(input) === `${base}/sitemap.xml`) {
          return new Response(
            `<urlset><url><loc>${base}/guide</loc></url><url><loc>${base}/about</loc></url><url><loc>https://external.example/steal</loc></url></urlset>`,
            { status: 200, headers: { "content-type": "application/xml" } }
          );
        }
        return fetch(input, init);
      }) as typeof fetch,
    });

    expect(result.pages.map((page) => page.url)).toContain(`${base}/`);
    expect(result.pages.some((page) => page.url.endsWith("/about"))).toBe(false);
    expect(requested).not.toContain(`${base}/about`);
    expect(requested).not.toContain("https://external.example/steal");
    expect(result.skipped).toEqual(
      expect.arrayContaining([
        { url: `${base}/about`, reason: "outside path prefix" },
        { url: "https://external.example/steal", reason: "outside crawl origin" },
      ])
    );
    // maxDepth: 0 really is a depth budget: the sitemap seeds are not read.
    expect(result.truncated).toBe(true);
    expect(result.truncatedBy).toBe("depth");
  });

  it("applies origin and path-prefix boundaries to explicit seeds", async () => {
    const base = await serveSite();
    const requested: string[] = [];
    const result = await crawlSite(base, {
      maxDepth: 0,
      maxPages: 10,
      pathPrefix: "/docs",
      seedUrls: [`${base}/about`, "https://external.example/page"],
      fetchImpl: (async (input: RequestInfo | URL, init?: RequestInit) => {
        requested.push(String(input));
        return fetch(input, init);
      }) as typeof fetch,
    });

    // The start URL is outside /docs, so it is skipped too: a prefix is a boundary,
    // not a hint. Nothing outside it may be fetched.
    expect(result.pages).toHaveLength(0);
    expect(requested).not.toContain(`${base}/about`);
    expect(requested).not.toContain("https://external.example/page");
    expect(result.skipped).toEqual(
      expect.arrayContaining([
        { url: `${base}/about`, reason: "outside path prefix" },
        { url: "https://external.example/page", reason: "outside crawl origin" },
      ])
    );
    expect(result.truncated).toBe(false);
    expect(result.truncatedBy).toBeNull();
  });

  it("sends the session cookie of a signed-in crawl", async () => {
    const base = await serveSite();
    const seen: string[] = [];
    await crawlSite(base, {
      maxDepth: 0,
      maxPages: 1,
      cookieHeader: () => "sid=abc; theme=dark",
      fetchImpl: (async (input: RequestInfo | URL, init?: RequestInit) => {
        seen.push(new Headers(init?.headers).get("cookie") ?? "");
        return fetch(input as string, init);
      }) as typeof fetch,
    });
    // robots.txt and the sitemap are public; every page request carries the session.
    expect(seen.some((header) => header.includes("sid=abc"))).toBe(true);
  });

  it("keeps response headers but reduces a session cookie to its flags", async () => {
    const base = await serveSite();
    const result = await crawlSite(base, { maxDepth: 0, maxPages: 1 });
    const page = result.pages[0];
    expect(page?.headers?.["content-type"]).toContain("text/html");
    // The session value is never copied into a report-visible document.
    expect(page?.headers?.["set-cookie"]).toBe("cookie issued; httponly; secure; samesite=lax");
    expect(JSON.stringify(page?.headers)).not.toContain("secret-value");
  });

  it("counts every request it makes, so the cost is visible", async () => {
    const base = await serveSite();
    const result = await crawlSite(base, { maxDepth: 1, maxPages: 5 });
    // robots + sitemap + pages
    expect(result.requests).toBeGreaterThan(result.pages.length);
  });
});

describe("a page that never finishes", () => {
  it("is reported as such, and the rest of the site is read", async () => {
    const html = (body: string) =>
      new Response(`<!doctype html><title>Page</title>${body}`, {
        headers: { "content-type": "text/html" },
      });
    const fetchImpl: typeof fetch = async (input, init) => {
      const { pathname } = new URL(String(input));
      if (pathname === "/") return html('<a href="/stuck">Stuck</a> <a href="/after">After</a>');
      if (pathname === "/after") return html("Done");
      if (pathname !== "/stuck") return new Response(null, { status: 404 });
      return new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(new TextEncoder().encode("<!doctype html><title>Half"));
            init?.signal?.addEventListener("abort", () => controller.error(init.signal?.reason));
          },
        }),
        { headers: { "content-type": "text/html" } }
      );
    };
    const result = await crawlSite("https://example.com/", { fetchImpl, timeoutMs: 200 });
    const page = (path: string) => result.pages.find((entry) => entry.url.endsWith(path));
    expect(page("/after")).toMatchObject({ status: 200, error: null });
    expect(page("/stuck")).toMatchObject({ html: "" });
    expect(page("/stuck")?.error).toMatch(/never finished loading/);
  });
});
