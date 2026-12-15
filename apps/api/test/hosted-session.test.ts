import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { findChromium, launchBrowser } from "@proofcore/adapter-browser";
import { auditSite } from "@proofcore/core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { browserSession } from "../src/worker-renderer.js";
import type { PuppeteerBrowser } from "../src/worker-visit.js";

/**
 * The hosted deployment signed in, closed its browser, and read every page signed out.
 *
 * This site keeps its session in the browser's storage only, like Firebase or Supabase: no
 * cookie can be copied elsewhere, so the private pages exist only in the browser that signed
 * in. Puppeteer drives it here exactly as it does on Cloudflare.
 */
let hasChromium = true;
try {
  findChromium({});
} catch {
  hasChromium = false;
}

const app = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>App</title></head><body><div id="root"></div><script src="/app.js"></script></body></html>`;
const script = `
const root = document.getElementById("root");
const pages = { "/home": "Home", "/clients": "Clients", "/invoices": "Invoices" };
const show = () => {
  const path = location.pathname;
  if (path === "/") { root.innerHTML = '<main><h1>Welcome</h1><p>A public page that says what the product does for its customers.</p><a href="/login">Sign in</a></main>'; return; }
  if (path === "/login") {
    root.innerHTML = '<main><h1>Sign in</h1><form><label>Email <input type="email" name="email"></label><label>Password <input type="password" name="password"></label><button>Sign in</button></form></main>';
    root.querySelector("form").addEventListener("submit", (event) => {
      event.preventDefault();
      if (event.target.password.value !== "correct horse") { root.insertAdjacentHTML("beforeend", "<p>Wrong password</p>"); return; }
      sessionStorage.setItem("auth-token", "member-" + Date.now());
      location.href = "/home";
    });
    return;
  }
  if (!sessionStorage.getItem("auth-token")) { location.replace("/login"); return; }
  root.innerHTML = "<main><h1>" + pages[path] + "</h1>" + Object.keys(pages).map((to) => '<a href="' + to + '">' + pages[to] + "</a>").join(" ") + '<a href="/out">Sign out</a></main>';
};
if (location.pathname === "/out") { sessionStorage.clear(); location.replace("/login"); } else show();
`;
const server = createServer((request, response) => {
  const path = new URL(request.url ?? "/", "http://127.0.0.1").pathname;
  if (path === "/app.js") {
    response.writeHead(200, { "content-type": "text/javascript" });
    response.end(script);
    return;
  }
  const known = ["/", "/login", "/home", "/clients", "/invoices", "/out"].includes(path);
  response.writeHead(known ? 200 : 404, { "content-type": "text/html" });
  response.end(known ? app : "");
});

describe.skipIf(!hasChromium)("a signed-in scan on the hosted browser", () => {
  let origin = "";
  beforeAll(async () => {
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it("reads the private pages in the browser that signed in", async () => {
    const puppeteer = (await import("@cloudflare/puppeteer")).default as unknown as {
      connect(options: { browserWSEndpoint: string }): Promise<PuppeteerBrowser>;
    };
    const engine = await launchBrowser({ headless: true });
    let launched = 0;
    const renderer = browserSession(async () => {
      launched += 1;
      return puppeteer.connect({ browserWSEndpoint: engine.wsUrl });
    });
    try {
      const result = await auditSite({
        url: `${origin}/`,
        allowPrivate: true,
        renderer,
        publicFirst: true,
        crawl: { maxPages: 10 },
        login: {
          loginPageUrl: `${origin}/login`,
          email: "qa@example.com",
          password: "correct horse",
        },
      });
      expect(result.login).toMatchObject({ ok: true, landedOn: `${origin}/home` });
      const read = result.site.pages.map((page) => [
        new URL(page.url).pathname,
        page.access,
        new URL(page.finalUrl).pathname,
      ]);
      for (const path of ["/home", "/clients", "/invoices"]) {
        expect(read).toContainEqual([path, "member", path]);
      }
      expect(read).toContainEqual(["/", "public", "/"]);
      expect(launched).toBe(1);

      const refused = await renderer.signIn?.({
        url: `${origin}/login`,
        email: "qa@example.com",
        password: "wrong",
        timeoutMs: 8_000,
      });
      expect(refused?.ok).toBe(false);
    } finally {
      await renderer.close();
      await engine.close();
    }
  }, 120_000);
});
